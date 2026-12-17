-- 로그인한 사람의 저장 데이터 (내 사주, 사람과 기록)
-- Supabase 대시보드 > SQL Editor 에 전체를 붙여 넣고 한 번 실행한다.

create table if not exists public.user_data (
  user_id     uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  profile     jsonb,
  book        jsonb,
  updated_at  timestamptz not null default now(),
  -- 한 사람당 2MB 까지
  constraint user_data_size check (octet_length(coalesce(profile::text, '') || coalesce(book::text, '')) < 2000000)
);

alter table public.user_data enable row level security;

revoke all on public.user_data from anon, authenticated;
grant select, insert, update, delete on public.user_data to authenticated;

-- 자기 데이터만 읽고 쓴다
drop policy if exists user_data_own on public.user_data;
create policy user_data_own on public.user_data for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- 저장할 때마다 시각 갱신
create or replace function public.user_data_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists user_data_touch on public.user_data;
create trigger user_data_touch before insert or update on public.user_data
  for each row execute function public.user_data_touch();

-- 회원 탈퇴 (본인 계정과 저장 데이터를 지운다)
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다';
  end if;
  delete from public.user_data where user_id = auth.uid();
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
