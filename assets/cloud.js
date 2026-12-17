/* 로그인 · 계정 저장 (Supabase) — 내 사주, 사람과 기록 */
(function () {
  'use strict';
  // Supabase 프로젝트 정보 (공개용 키만 넣는다)
  var BASE = 'https://xoihvpaqwfhaxlkykhkp.supabase.co';
  var KEY = 'sb_publishable_ayWqtSGUnA8im1gS0_s1_g_-POHAuJk';
  var AUTH = 'saju.auth', OWNER = 'saju.owner', SYNCED = 'saju.synced', BOOK = 'saju.book', PROFILE = 'saju.profile';

  function noop() {}
  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function lsSet(k, v) {
    try { if (v === null || v === undefined) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
  }
  function same(a, b) { return JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b); }

  /* ---------- 서버 요청 ---------- */
  var ERR = {
    invalid_credentials: '이메일 또는 비밀번호가 맞지 않습니다.',
    email_not_confirmed: '메일 인증을 아직 마치지 않았습니다. 가입할 때 받은 메일의 링크를 눌러 주세요.',
    user_already_exists: '이미 가입한 이메일입니다. 로그인해 주세요.',
    email_exists: '이미 가입한 이메일입니다. 로그인해 주세요.',
    weak_password: '비밀번호가 너무 쉽습니다. 더 길고 복잡하게 정해 주세요.',
    same_password: '지금 쓰는 비밀번호와 다르게 정해 주세요.',
    over_email_send_rate_limit: '메일을 너무 자주 보냈습니다. 잠시 후 다시 시도해 주세요.',
    over_request_rate_limit: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.',
    email_address_invalid: '이메일 주소를 확인해 주세요.',
    validation_failed: '이메일 주소를 확인해 주세요.',
    signup_disabled: '지금은 회원가입을 받지 않습니다.'
  };
  function errText(d, status) {
    var code = d && (d.error_code || d.code || d.error);
    if (code && ERR[code]) return ERR[code];
    var m = d && (d.msg || d.message || d.error_description);
    if (m && /[가-힣]/.test(m)) return m;
    if (status === 401 || status === 403) return '로그인이 풀렸습니다. 다시 로그인해 주세요.';
    return '요청을 처리하지 못했습니다 (' + status + '). 잠시 후 다시 시도해 주세요.';
  }
  function call(path, opt, tk) {
    var h = { apikey: KEY, 'Content-Type': 'application/json' };
    if (tk) h.Authorization = 'Bearer ' + tk;
    if (opt.prefer) h.Prefer = opt.prefer;
    return fetch(BASE + path, { method: opt.method || (opt.body ? 'POST' : 'GET'), headers: h, body: opt.body ? JSON.stringify(opt.body) : undefined })
      .catch(function () { throw new Error('서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 잠시 후 다시 시도해 주세요.'); })
      .then(function (r) {
        return r.text().then(function (t) {
          var d = null;
          try { d = t ? JSON.parse(t) : null; } catch (e) {}
          if (!r.ok) { var e = new Error(errText(d, r.status)); e.status = r.status; throw e; }
          return d;
        });
      });
  }
  // 로그인이 필요한 요청 (만료된 토큰은 먼저 새로 받는다)
  function authed(path, opt) {
    return token().then(function (tk) {
      // 로그인은 남아 있는데 토큰을 못 받았으면 연결 문제
      if (!tk) throw new Error(session() ? '서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 잠시 후 다시 시도해 주세요.' : '로그인이 필요합니다.');
      return call(path, opt || {}, tk);
    });
  }

  /* ---------- 로그인 상태 ---------- */
  function session() { var s = lsGet(AUTH); return s && s.access_token && s.user ? s : null; }
  function keepSession(d, user) {
    var s = {
      access_token: d.access_token, refresh_token: d.refresh_token,
      expires_at: d.expires_at ? d.expires_at * 1000 : Date.now() + (d.expires_in || 3600) * 1000,
      user: { id: user.id, email: user.email }
    };
    lsSet(AUTH, s);
    return s;
  }
  var refreshing = null;
  function token() {
    var s = session();
    if (!s) return Promise.resolve(null);
    if (s.expires_at - 60000 > Date.now()) return Promise.resolve(s.access_token);
    if (!refreshing) {
      refreshing = call('/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: s.refresh_token } })
        .then(function (d) { return keepSession(d, d.user || s.user).access_token; }, function (e) {
          // 로그인 기간이 끝났으면 로그아웃 상태로 (인터넷이 끊긴 경우는 그대로 둔다)
          // 다른 탭이 먼저 새로 받아 두었으면 그것을 쓴다
          var now = session();
          if (now && now.refresh_token !== s.refresh_token) return now.access_token;
          if (e.status === 400 || e.status === 401 || e.status === 403) { lsSet(AUTH, null); badge(); }
          return null;
        })
        .then(function (t) { refreshing = null; return t; });
    }
    return refreshing;
  }

  function pageUrl(name) { return location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, '') + name; }

  // 로그인 직후: 다른 계정이 쓰던 데이터는 섞지 않고, 로그인 전 이 기기에서 쓴 데이터는 계정으로 합친다
  function afterLogin(d, user) {
    var s = keepSession(d, user || d.user), owner = lsGet(OWNER);
    if (owner && owner !== s.user.id) { lsSet(BOOK, null); lsSet(PROFILE, null); lsSet(SYNCED, null); }
    lsSet(OWNER, s.user.id);
    badge();
    return sync().then(function () { return s; });
  }
  function signIn(email, pw) {
    return call('/auth/v1/token?grant_type=password', { body: { email: email, password: pw } }).then(function (d) { return afterLogin(d); });
  }
  // 메일 인증을 켜 두었으면 'mail', 꺼 두었으면 바로 로그인하고 'in'
  function signUp(email, pw) {
    return call('/auth/v1/signup?redirect_to=' + encodeURIComponent(pageUrl('account.html')), { body: { email: email, password: pw } })
      .then(function (d) { return d && d.access_token ? afterLogin(d).then(function () { return 'in'; }) : 'mail'; });
  }
  function resetMail(email) {
    return call('/auth/v1/recover?redirect_to=' + encodeURIComponent(pageUrl('account.html')), { body: { email: email } });
  }
  function changePassword(pw) { return authed('/auth/v1/user', { method: 'PUT', body: { password: pw } }); }
  function clearLocal() {
    lsSet(AUTH, null); lsSet(OWNER, null); lsSet(SYNCED, null); lsSet(BOOK, null); lsSet(PROFILE, null);
    badge();
  }
  // 로그아웃하면 이 기기에 남은 내 사주와 기록도 지운다 (계정에는 남아 있음)
  function signOut() {
    var s = session();
    var bye = s ? fetch(BASE + '/auth/v1/logout', { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + s.access_token } }).catch(noop) : Promise.resolve();
    return bye.then(clearLocal);
  }
  function deleteAccount() { return authed('/rest/v1/rpc/delete_my_account', { body: {} }).then(clearLocal); }

  /* ---------- 합치기 ---------- */
  function stamp(x) { return x.updated || x.created || 0; }
  function mergeBook(a, b) {
    if (!a && !b) return null;
    a = a || {}; b = b || {};
    var del = {}, k, cut = Date.now() - 180 * 864e5, out = { v: 1 };
    [a.deleted, b.deleted].forEach(function (d) { if (d && typeof d === 'object') for (k in d) if (!(del[k] >= d[k])) del[k] = d[k]; });
    for (k in del) if (!(del[k] > cut)) delete del[k];
    ['groups', 'people', 'notes'].forEach(function (name) {
      var map = {}, order = [];
      [a[name], b[name]].forEach(function (list) {
        (Array.isArray(list) ? list : []).forEach(function (x) {
          if (!x || typeof x.id !== 'string') return;
          if (!map[x.id]) { map[x.id] = x; order.push(x.id); }
          else if (stamp(x) > stamp(map[x.id])) map[x.id] = x;
        });
      });
      // 지운 뒤에 다시 고친 게 아니면 뺀다
      out[name] = order.map(function (id) { return map[id]; }).filter(function (x) { return !(del[x.id] && del[x.id] >= stamp(x)); });
    });
    out.deleted = del;
    return out;
  }
  function pAt(p) { return p ? (p.savedAt || p.clearedAt || 0) : -1; }
  function mergeProfile(a, b) { var r = pAt(b) > pAt(a) ? b : a; return r || null; }

  /* ---------- 동기화 ---------- */
  var syncing = null, again = false, timer = null, state = { status: 'idle', error: null };
  function setStatus(s, err) {
    state = { status: s, error: err ? err.message : null };
    try { document.dispatchEvent(new CustomEvent('saju:cloud', { detail: state })); } catch (e) {}
  }
  function sync() {
    if (!session()) return Promise.resolve(false);
    if (syncing) { again = true; return syncing; }
    setStatus('syncing');
    syncing = authed('/rest/v1/user_data?select=profile,book', {})
      .then(function (rows) {
        var remote = rows && rows[0] ? rows[0] : null, rb = remote ? remote.book : null, rp = remote ? remote.profile : null;
        // 서버 응답을 받은 시점의 이 기기 데이터와 합친다
        var lb = lsGet(BOOK), lp = lsGet(PROFILE), mb = mergeBook(lb, rb), mp = mergeProfile(lp, rp);
        var changed = { book: !same(mb, lb), profile: !same(mp, lp) };
        if (changed.book) lsSet(BOOK, mb);
        if (changed.profile) lsSet(PROFILE, mp);
        if (changed.book || changed.profile) {
          var ev = new CustomEvent('saju:sync', { detail: changed, cancelable: true });
          // 화면이 따로 처리하지 않으면 내 사주가 바뀐 경우 새로 읽는다
          if (document.dispatchEvent(ev) && changed.profile && document.readyState !== 'loading') location.reload();
        }
        if (remote && same(mb, rb) && same(mp, rp)) return;
        var me = session();
        return authed('/rest/v1/user_data?on_conflict=user_id', { body: { user_id: me.user.id, profile: mp, book: mb }, prefer: 'resolution=merge-duplicates,return=minimal' });
      })
      .then(function () {
        lsSet(SYNCED, Date.now()); syncing = null; setStatus('ok');
        if (again) { again = false; sync().catch(noop); }
        return true;
      }, function (e) {
        syncing = null; again = false; setStatus('error', e);
        throw e;
      });
    return syncing;
  }
  // 이 기기에서 저장할 때마다 불린다
  function touch() {
    if (!session()) return;
    clearTimeout(timer);
    timer = setTimeout(function () { sync().catch(noop); }, 1200);
  }

  /* ---------- 머리말 버튼 ---------- */
  function badge() {
    var b = document.getElementById('acctBtn');
    if (!b) return;
    var s = session();
    b.classList.toggle('on', !!s);
    b.title = s ? s.user.email + ' (로그인됨)' : '로그인';
    b.setAttribute('aria-label', s ? '내 계정' : '로그인');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', badge); else badge();

  /* ---------- 메일 링크로 들어온 경우 (#access_token=...) ---------- */
  var linkInfo = null;
  (function () {
    var h = location.hash;
    if (!/(access_token|error_description)=/.test(h)) return;
    var o = {};
    h.slice(1).split('&').forEach(function (kv) {
      var i = kv.indexOf('=');
      if (i > 0) { try { o[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' ')); } catch (e) {} }
    });
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
    linkInfo = { type: o.type || '', error: o.error_description || '' , token: o.access_token || '', refresh: o.refresh_token || '', expiresIn: +o.expires_in || 3600, expiresAt: +o.expires_at || 0 };
  })();

  var ready;
  if (linkInfo && linkInfo.token) {
    ready = call('/auth/v1/user', {}, linkInfo.token).then(function (u) {
      return afterLogin({ access_token: linkInfo.token, refresh_token: linkInfo.refresh, expires_in: linkInfo.expiresIn, expires_at: linkInfo.expiresAt }, u);
    }, function () { throw new Error('링크가 만료되었거나 이미 사용되었습니다. 다시 시도해 주세요.'); });
  } else ready = sync();
  ready = ready.catch(function (e) { return { error: e }; });

  // 다른 탭에 갔다가 돌아오면 다시 맞춘다
  var lastFocus = Date.now();
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible' || Date.now() - lastFocus < 30000) return;
    lastFocus = Date.now();
    sync().catch(noop);
  });

  window.SajuCloud = {
    session: session, ready: ready, link: linkInfo, state: function () { return state; }, lastSynced: function () { return lsGet(SYNCED); },
    signIn: signIn, signUp: signUp, signOut: signOut, resetMail: resetMail, changePassword: changePassword, deleteAccount: deleteAccount,
    sync: sync, touch: touch, mergeBook: mergeBook, mergeProfile: mergeProfile
  };
})();
