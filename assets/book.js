/* 사람 · 그룹 · 기록 (이 기기 안에만 저장) */
(function () {
  'use strict';
  var S = window.Saju, U = window.SajuSite;
  var KEY = 'saju.book', WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  var data = null;

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function key(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }
  function parseKey(k) { var a = String(k).split('-'); return { y: +a[0], m: +a[1], d: +a[2] }; }
  function mk(y, m, d) { var x = new Date(Date.UTC(y, m - 1, d)); return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate(), w: x.getUTCDay() }; }
  function todayKey() { var t = S.todaySeoul(); return key(t.y, t.m, t.d); }
  function uid(p) { return p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function hasId(o) { return o && typeof o.id === 'string' && o.id; }

  /* ---------- 저장 ---------- */
  function blank() { return { v: 1, groups: [{ id: 'g-family', name: '가족' }, { id: 'g-friend', name: '친구' }], people: [], notes: [], deleted: {} }; }
  function norm(v) {
    if (!v || typeof v !== 'object') return null;
    return {
      v: 1,
      groups: (Array.isArray(v.groups) ? v.groups : []).filter(function (g) { return hasId(g) && g.name; }),
      people: (Array.isArray(v.people) ? v.people : []).filter(function (p) { return hasId(p) && p.birth && cleanBirth(p.birth).y && p.birth.m && p.birth.d; }),
      notes: (Array.isArray(v.notes) ? v.notes : []).filter(function (n) { return hasId(n) && /^\d{4}-\d{2}-\d{2}$/.test(n.date); }),
      deleted: v.deleted && typeof v.deleted === 'object' && !Array.isArray(v.deleted) ? v.deleted : {}
    };
  }
  // 가져온 파일의 생년월일 값은 숫자로만 받는다
  function cleanBirth(b) {
    ['y', 'm', 'd', 'h', 'mi'].forEach(function (k) { b[k] = parseInt(b[k], 10) || 0; });
    b.lon = parseFloat(b.lon) || 126.98;
    b.calendar = b.calendar === 'lunar' ? 'lunar' : 'solar';
    b.gender = b.gender === 'M' || b.gender === 'F' ? b.gender : '';
    b.name = String(b.name || '').slice(0, 20);
    return b;
  }
  function load() {
    if (data) return data;
    var v = null;
    try { v = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { v = null; }
    data = norm(v) || blank();
    data.notes.forEach(function (n) { if (!Array.isArray(n.people)) n.people = []; });
    return data;
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(data)); }
    catch (e) { alert('저장하지 못했습니다. 브라우저 저장 공간을 확인해 주세요.'); return false; }
    // 로그인해 있으면 계정에도 저장
    if (window.SajuCloud) window.SajuCloud.touch();
    return true;
  }
  // 다른 탭에서 바꾸면 다시 읽는다
  window.addEventListener('storage', function (ev) { if (ev.key === KEY) data = null; });
  // 계정에서 받아 합친 뒤에도 다시 읽는다
  document.addEventListener('saju:sync', function (ev) { if (ev.detail && ev.detail.book) data = null; });

  function find(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
  // 지운 항목은 다른 기기와 합칠 때 되살아나지 않도록 지운 시각을 남긴다
  function drop(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) { list.splice(i, 1); break; }
    load().deleted[id] = Date.now();
  }

  /* ---------- 그룹 ---------- */
  function groups() { return load().groups; }
  function group(id) { return id ? find(load().groups, id) : null; }
  function addGroup(name) { var g = { id: uid('g'), name: name, created: Date.now() }; load().groups.push(g); save(); return g; }
  function updateGroup(id, patch) { var g = group(id); if (!g) return; for (var k in patch) g[k] = patch[k]; g.updated = Date.now(); save(); }
  function removeGroup(id) {
    var D = load();
    drop(D.groups, id);
    D.people.forEach(function (p) { if (p.group === id) { p.group = ''; p.updated = Date.now(); } });
    save();
  }

  /* ---------- 사람 ---------- */
  function people() { return load().people; }
  function person(id) { return find(load().people, id); }
  function savePerson(p) {
    var D = load();
    p.updated = Date.now();
    if (!p.id) { p.id = uid('p'); p.created = p.updated; D.people.push(p); }
    else { var o = find(D.people, p.id); if (o) { for (var k in p) o[k] = p[k]; p = o; } else D.people.push(p); }
    save();
    return p;
  }
  function removePerson(id) {
    var D = load();
    drop(D.people, id);
    D.notes.forEach(function (n) {
      if (n.people.indexOf(id) < 0) return;
      n.people = n.people.filter(function (x) { return x !== id; });
      n.updated = Date.now();
    });
    save();
  }
  // 달력에 생일을 띄우는 사람인지 (사람별 · 그룹별 설정)
  function shown(p) { var g = group(p.group); return p.bday !== false && !(g && g.hidden); }
  function byName(a, b) { return String(a.name).localeCompare(String(b.name), 'ko'); }

  /* ---------- 생일 ---------- */
  function leapYear(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
  // x 날이 생일인 사람. lu 는 x 의 음력(미리 구했으면 넘김), all 이면 숨긴 사람도 포함
  function birthdaysOn(x, lu, all) {
    var out = [], luNext;
    load().people.forEach(function (p) {
      if (!all && !shown(p)) return;
      var b = p.birth, hit = false, age;
      if (b.calendar === 'lunar') {
        if (lu === undefined) lu = S.solarToLunar(x.y, x.m, x.d);
        // 윤달생은 평달 같은 날로 챙긴다
        if (!lu || lu.leap || lu.m !== b.m) return;
        if (lu.d === b.d) hit = true;
        else if (b.d === 30 && lu.d === 29) {
          // 그해 그달이 29일까지면 29일에
          if (luNext === undefined) { var n = mk(x.y, x.m, x.d + 1); luNext = S.solarToLunar(n.y, n.m, n.d); }
          hit = !!luNext && luNext.d === 1;
        }
        age = lu.y - b.y;
      } else {
        hit = x.m === b.m && (x.d === b.d || (b.m === 2 && b.d === 29 && x.d === 28 && !leapYear(x.y)));
        age = x.y - b.y;
      }
      if (hit && age >= 0) out.push({ person: p, age: age });
    });
    return out;
  }
  // 오늘부터 days 일 안의 생일
  function upcoming(days, all) {
    var t = S.todaySeoul(), out = [];
    if (!load().people.length) return out;
    for (var i = 0; i < days; i++) {
      var x = mk(t.y, t.m, t.d + i);
      birthdaysOn(x, undefined, all).forEach(function (b) { out.push({ person: b.person, age: b.age, date: x, days: i }); });
    }
    return out;
  }

  /* ---------- 기록 ---------- */
  function notes() { return load().notes; }
  function note(id) { return find(load().notes, id); }
  function byTime(a, b) { return (a.created || 0) - (b.created || 0); }
  function notesOn(k) { return load().notes.filter(function (n) { return n.date === k; }).sort(byTime); }
  function notesOf(pid) { return load().notes.filter(function (n) { return n.people.indexOf(pid) >= 0; }); }
  function noteTitle(n) { return n.title || String(n.body || '').split('\n')[0] || '기록'; }
  function saveNote(n) {
    var D = load();
    n.updated = Date.now();
    if (!n.id) { n.id = uid('n'); n.created = n.updated; D.notes.push(n); }
    else { var o = find(D.notes, n.id); if (o) { for (var k in n) o[k] = n[k]; n = o; } else D.notes.push(n); }
    save();
    return n;
  }
  function removeNote(id) { drop(load().notes, id); save(); }

  /* ---------- 간지 ---------- */
  var pcache = {};
  // 그날 정오 기준 년 · 월 · 일주 (월주는 절기 기준)
  function pillarsOn(k) {
    if (pcache[k] === undefined) {
      var a = parseKey(k), r = S.calc({ y: a.y, m: a.m, d: a.d, h: 12, mi: 0, calendar: 'solar', correction: 'none' });
      pcache[k] = r.error ? null : r.pillars;
    }
    return pcache[k];
  }
  function hz(gz) {
    if (!gz) return '';
    return '<span class="gz-inline el-' + S.stemEl(gz.s) + '">' + S.STEM_H[gz.s] + '</span><span class="gz-inline el-' + S.BR_EL[gz.b] + '">' + S.BR_H[gz.b] + '</span>';
  }
  function dateText(k) { var a = parseKey(k), x = mk(a.y, a.m, a.d); return a.y + '년 ' + a.m + '월 ' + a.d + '일 (' + WEEK[x.w] + ')'; }
  function birthText(b) {
    return (b.calendar === 'lunar' ? '음력 ' + (b.leap ? '윤달 ' : '') : '양력 ') + b.y + '.' + b.m + '.' + b.d + (b.unknownTime ? ' · 시간 모름' : ' ' + pad(b.h) + ':' + pad(b.mi));
  }

  // 기록 표 (날짜 · 년 · 월 · 일 · 제목)
  function noteTable(list, opts) {
    opts = opts || {};
    if (!list.length) return '<p class="muted small" style="margin:6px 0 0">' + (opts.empty || '기록이 없습니다.') + '</p>';
    var tk = todayKey();
    var h = '<div class="tbl-wrap"><table class="tbl note-tbl"><tr><th>날짜</th><th>년</th><th>월</th><th>일</th><th>제목</th>' + (opts.people ? '<th>사람</th>' : '') + '</tr>';
    list.forEach(function (n) {
      var p = pillarsOn(n.date) || [];
      var who = n.people.map(function (id) { var x = person(id); return x ? '<a class="tag" href="people.html?id=' + encodeURIComponent(id) + '">' + U.esc(x.name) + '</a>' : ''; }).join('');
      h += '<tr' + (n.date === tk ? ' class="today"' : '') + '><td class="dt">' + dateText(n.date) + '</td><td class="h">' + hz(p[0]) + '</td><td class="h">' + hz(p[1]) + '</td><td class="h">' + hz(p[2]) + '</td>' +
        '<td class="t"><button type="button" class="note-open" data-note="' + U.esc(n.id) + '">' + U.esc(noteTitle(n)) + '</button>' + (n.title && n.body ? '<small>' + U.esc(n.body) + '</small>' : '') + '</td>' +
        (opts.people ? '<td>' + (who || '<span class="muted">-</span>') + '</td>' : '') + '</tr>';
    });
    return h + '</table></div>';
  }

  /* ---------- 기록 쓰기 창 ---------- */
  var sheet = null, cur = null, done = null;
  function q(k) { return sheet.querySelector('[data-k="' + k + '"]'); }
  function buildEditor() {
    sheet = document.createElement('div');
    sheet.className = 'sheet note-sheet';
    sheet.innerHTML = '<div class="sheet-panel" role="dialog" aria-label="기록"><div class="grab"></div><button type="button" class="close" data-act="close">닫기</button>' +
      '<h3 data-k="head">기록 쓰기</h3><form class="form" novalidate>' +
      '<div class="field"><span>날짜</span><input type="date" data-k="date" min="1900-01-01" max="2100-12-31" aria-label="날짜"><div class="small muted" data-k="gz"></div></div>' +
      '<label class="field"><span>제목</span><input type="text" data-k="title" maxlength="100" placeholder="예) 치과위생사 필기 합격자 발표"></label>' +
      '<label class="field"><span>내용 <span class="opt">(선택)</span></span><textarea data-k="body" rows="6" maxlength="5000" placeholder="그날 있었던 일을 적어 두세요"></textarea></label>' +
      '<div class="field"><span>함께한 사람 <span class="opt">(선택)</span></span><div class="chips" data-k="people"></div></div>' +
      '<div class="msg" data-k="msg" role="alert"></div>' +
      '<div class="btns"><button class="btn main" type="submit">저장</button><button class="btn bad hide" type="button" data-act="del">삭제</button></div></form></div>';
    document.body.appendChild(sheet);

    sheet.addEventListener('click', function (ev) {
      if (ev.target === sheet) { close(); return; }
      var b = ev.target.closest('button'); if (!b) return;
      var act = b.getAttribute('data-act');
      if (act === 'close') close();
      else if (act === 'del') {
        if (!cur.id || !confirm('이 기록을 지울까요?')) return;
        removeNote(cur.id); close(); if (done) done();
      } else if (b.hasAttribute('data-pid')) b.classList.toggle('on');
    });
    q('date').addEventListener('change', showGz);
    sheet.querySelector('form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var dt = q('date').value, title = q('title').value.trim(), body = q('body').value.replace(/\s+$/, '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dt) || dt < '1900-01-01' || dt > '2100-12-31') { q('msg').textContent = '날짜를 골라 주세요.'; return; }
      if (!title && !body.trim()) { q('msg').textContent = '제목이나 내용을 적어 주세요.'; q('title').focus(); return; }
      var pids = [];
      sheet.querySelectorAll('[data-pid].on').forEach(function (c) { pids.push(c.getAttribute('data-pid')); });
      saveNote({ id: cur.id, date: dt, title: title, body: body, people: pids });
      close(); if (done) done();
    });
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && sheet.classList.contains('open')) close(); });
  }
  function showGz() {
    var v = q('date').value, p = /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= '1900-01-01' && v <= '2100-12-31' ? pillarsOn(v) : null;
    q('gz').innerHTML = p ? hz(p[0]) + '년 ' + hz(p[1]) + '월 ' + hz(p[2]) + '일' : '';
  }
  // n: 고칠 기록 또는 { date, people } (새 기록), cb: 저장·삭제 뒤 할 일
  function openEditor(n, cb) {
    if (!sheet) buildEditor();
    cur = n || {}; done = cb || null;
    q('head').textContent = cur.id ? '기록 고치기' : '기록 쓰기';
    q('date').value = cur.date || todayKey();
    q('title').value = cur.title || '';
    q('body').value = cur.body || '';
    q('msg').textContent = '';
    sheet.querySelector('[data-act="del"]').classList.toggle('hide', !cur.id);
    var sel = cur.people || [], list = people().slice().sort(byName);
    q('people').innerHTML = list.length
      ? list.map(function (p) { return '<button type="button" class="chip' + (sel.indexOf(p.id) >= 0 ? ' on' : '') + '" data-pid="' + U.esc(p.id) + '">' + U.esc(p.name) + '</button>'; }).join('')
      : '<span class="small muted">사람과 기록 화면에서 사람을 추가하면 여기서 고를 수 있습니다.</span>';
    showGz();
    sheet.classList.add('open');
    if (!cur.id) setTimeout(function () { q('title').focus(); }, 50);
  }
  function close() { if (sheet) sheet.classList.remove('open'); }

  /* ---------- 백업 ---------- */
  function exportFile() {
    var t = S.todaySeoul(), blob = new Blob([JSON.stringify(load(), null, 1)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '명리서재-백업-' + t.y + pad(t.m) + pad(t.d) + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  // 같은 항목은 파일 쪽으로 덮고, 없는 항목은 더한다
  function importText(text) {
    var v = null;
    try { v = norm(JSON.parse(text)); } catch (e) { v = null; }
    if (!v) return null;
    var D = load(), cnt = { people: 0, notes: 0, groups: 0 };
    ['groups', 'people', 'notes'].forEach(function (k) {
      v[k].forEach(function (x) {
        if (k === 'notes' && !Array.isArray(x.people)) x.people = [];
        // 지웠던 항목을 파일로 되살리면 지운 기록보다 나중으로
        if (D.deleted[x.id]) { delete D.deleted[x.id]; x.updated = Date.now(); }
        var o = find(D[k], x.id);
        if (o) { for (var f in x) o[f] = x[f]; } else D[k].push(x);
        cnt[k]++;
      });
    });
    save();
    return cnt;
  }

  window.SajuBook = {
    key: key, parseKey: parseKey, mk: mk, todayKey: todayKey,
    groups: groups, group: group, addGroup: addGroup, updateGroup: updateGroup, removeGroup: removeGroup,
    people: people, person: person, savePerson: savePerson, removePerson: removePerson, shown: shown, byName: byName,
    birthdaysOn: birthdaysOn, upcoming: upcoming,
    notes: notes, note: note, notesOn: notesOn, notesOf: notesOf, noteTitle: noteTitle, saveNote: saveNote, removeNote: removeNote,
    pillarsOn: pillarsOn, hz: hz, dateText: dateText, birthText: birthText, noteTable: noteTable,
    openEditor: openEditor, exportFile: exportFile, importText: importText
  };
})();
