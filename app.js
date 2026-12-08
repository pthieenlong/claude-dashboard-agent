/*
 * Văn phòng 9.0 — giao diện Session Hub bản 3.
 * - Mỗi văn phòng là một project (cwd). Hiện 3 văn phòng; phòng đông nhân viên nhất nằm dưới.
 * - Mỗi session là một nhân viên chibi (to nhất) + thẻ việc; agent con là nhân vật nhỏ ngồi bàn hàng sau; Sếp Trâu (bạn = người dùng) đứng sau, khoanh tay.
 * - Hiệu ứng chỉ khi có sự kiện (gọi tool, lỗi, xong, chờ anh); lúc rảnh chỉ nói chuyện, nghỉ ngơi nhẹ. Không tự zoom.
 * - Màn hình treo tường: lệnh / diff / file / câu trả lời / câu hỏi đang chờ.
 * Dữ liệu từ log luôn hiển thị bằng textContent (không innerHTML). Chỉ gọi API cùng origin.
 */
(function () {
  'use strict';
  var REFRESH_MS = 1000, HISTORY_MS = 10000;
  var EMBEDDED = window.parent !== window;
  // mở từ điện thoại qua wifi (không phải localhost): chỉ xem, ẩn nút VS Code / thông báo desktop / chia sẻ
  var REMOTE = !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  if (REMOTE) document.body.classList.add('remote');
  // màn hẹp (điện thoại dọc): chỉ hiện 1 văn phòng; bấm thẻ ở danh sách để đổi phòng
  var NARROW = window.matchMedia ? matchMedia('(max-width: 760px)') : { matches: false };
  if (NARROW.addEventListener) NARROW.addEventListener('change', function () { if (data) renderOffice(); }); // xoay ngang / dọc
  var REDUCED = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var STATE_LABEL = { 'needs-you': 'CHỜ ANH', working: 'ĐANG LÀM', done: 'XONG', idle: 'NGỦ' };
  var ROLE = { user: 'Anh', assistant: 'Claude', tool: 'Tool', result: 'Kết quả', system: 'Hệ thống' };
  function agentLabel(s) { return s && s.agent === 'codex' ? 'Codex' : 'Claude'; }
  var WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  var NSP = Chars.SPECIES.length;
  var SP_BY = {}; Chars.SPECIES.forEach(function (s) { SP_BY[s.key] = s; });

  var data = null, history = null, tab = 'office', selected = null, detailCache = {};
  var offices = new Map();         // key -> đối tượng văn phòng
  var sideGroups = new Map(), sideRows = new Map();
  var prevState = null, pointerHeld = false, lastGroups = [];
  var $ = function (id) { return document.getElementById(id); };

  // ===== Tiện ích =====
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = String(text); return e; }
  function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function ago(ms) {
    var s = Math.max(0, Math.round(ms / 1000));
    if (s < 60) return s + ' giây';
    var m = Math.round(s / 60); if (m < 60) return m + ' phút';
    var h = Math.round(m / 60); if (h < 48) return h + ' giờ';
    return Math.round(h / 24) + ' ngày';
  }
  function fmtTok(n) { if (n == null) return '–'; if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 1 : 2) + 'M'; if (n >= 1e3) return Math.round(n / 1e3) + 'K'; return String(n); }
  function fmtSize(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
  function hhmm(ms) { var d = new Date(ms); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function base(p) { return String(p || '').split(/[\\/]/).pop(); }
  function firstLine(s, n) { s = String(s || '').replace(/[#*`>]/g, '').trim().split('\n').filter(function (x) { return x.trim(); })[0] || ''; return n && s.length > n ? s.slice(0, n) + '…' : s; }
  function lastLine(s) { var a = String(s || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean); return a[a.length - 1] || ''; }
  function modelShort(m) {
    if (!m) return '';
    var x = m.replace(/^claude-/, '').replace(/-(\d+)-(\d+)(-\d{8})?$/, ' $1.$2').replace(/-(\d{8})$/, '');
    return x.charAt(0).toUpperCase() + x.slice(1);
  }
  function vscodeLink(p) { return 'vscode://file/' + encodeURI(p.replace(/\\/g, '/')).replace(/#/g, '%23').replace(/\?/g, '%3F'); }
  function openLink(p, label) {
    var a = el('a', 'btn', label || 'Mở VS Code');
    a.href = vscodeLink(p); a.title = p;
    a.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (EMBEDDED) { ev.preventDefault(); window.parent.postMessage({ type: 'open', path: p }, '*'); }
    });
    return a;
  }
  // Nút ⏻ tắt nhanh session (chỉ trên máy này): bấm 1 lần → "Tắt?" trong 4 giây, bấm lần nữa mới tắt tiến trình claude
  function offButton(getS, label) {
    var b = el('button', 'offb', label || '⏻'), armT = null, base = label || '⏻';
    function reset() { clearTimeout(armT); b.classList.remove('armed'); b.textContent = base; }
    b.addEventListener('click', function (ev) {
      ev.stopPropagation();
      var s = getS();
      if (!s || !s.live || s.agent === 'codex' || b.disabled) return;
      if (!b.classList.contains('armed')) {
        b.classList.add('armed'); b.textContent = s.state === 'working' ? '⚠ Đang làm! Tắt?' : 'Tắt?';
        armT = setTimeout(reset, 4000); return;
      }
      clearTimeout(armT); b.disabled = true; b.textContent = '…';
      fetch('/api/close', { method: 'POST', cache: 'no-store', headers: { 'X-Session-Hub': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ id: s.id }) })
        .then(function (r) {
          if ((r.status === 404 || r.status === 405) && !/json/.test(r.headers.get('content-type') || '')) throw new Error('Server đang chạy bản cũ: chạy "Close Session Hub.cmd" rồi "Open Session Hub.cmd" một lần.');
          return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Lỗi ' + r.status); return j; });
        })
        .then(function () { b.textContent = '✓ đã tắt'; if (window.hubRefresh) window.hubRefresh(); })
        .catch(function (e) { b.textContent = '✗'; b.title = e.message; alertLine(e.message); })
        .then(function () { setTimeout(function () { b.disabled = false; reset(); }, 2500); });
    });
    b.addEventListener('mouseenter', function () { var s = getS(); if (s && !b.classList.contains('armed')) b.title = 'Tắt nhanh session này (tắt tiến trình claude' + (s.live ? ' pid ' + s.live.pid : '') + ').\nBấm 2 lần để xác nhận. Tab VS Code của session sẽ báo tiến trình đã dừng; log vẫn còn, mở lại được bằng --resume / lịch sử.'; });
    return b;
  }
  function alertLine(msg) { var st = $('status'); if (st) { st.className = 'err'; st.textContent = 'tắt lỗi'; st.title = msg; } if (window.console) console.error(msg); }
  function sameOrder(parent, els) {
    if (parent.children.length !== els.length) return false;
    for (var i = 0; i < els.length; i++) if (parent.children[i] !== els[i]) return false;
    return true;
  }
  function setText(node, t) { t = t == null ? '' : String(t); if (node.textContent !== t) node.textContent = t; }

  // Markdown tối giản → DOM (chỉ textContent): đoạn, danh sách, tiêu đề, code, **đậm**, `code`, [link](...)
  function inline(parent, s) {
    var re = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]*\))/g, last = 0, m;
    while ((m = re.exec(s))) {
      if (m.index > last) parent.appendChild(document.createTextNode(s.slice(last, m.index)));
      var t = m[0];
      if (t[0] === '`') parent.appendChild(el('code', null, t.slice(1, -1)));
      else if (t[0] === '*') parent.appendChild(el('b', null, t.slice(2, -2)));
      else { var mm = /^\[([^\]]+)\]/.exec(t); var u = el('u', null, mm[1]); u.title = t.slice(mm[0].length + 1, -1); parent.appendChild(u); }
      last = re.lastIndex;
    }
    if (last < s.length) parent.appendChild(document.createTextNode(s.slice(last)));
  }
  function md(text) {
    var frag = document.createDocumentFragment(), para = null, list = null, code = null;
    String(text || '').replace(/\r/g, '').split('\n').forEach(function (raw) {
      if (/^\s*```/.test(raw)) { if (code) code = null; else { code = el('pre', 'md'); frag.appendChild(code); para = list = null; } return; }
      if (code) { code.textContent += (code.textContent ? '\n' : '') + raw; return; }
      var line = raw.replace(/\s+$/, ''), m;
      if (!line.trim()) { para = list = null; return; }
      if ((m = /^#{1,6}\s+(.*)$/.exec(line))) { var h = el('div', 'md-h'); inline(h, m[1]); frag.appendChild(h); para = list = null; return; }
      if ((m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line))) {
        var ord = /\d/.test(m[2]) ? '1' : '0';
        if (!list || list.dataset.o !== ord) { list = el(ord === '1' ? 'ol' : 'ul'); list.dataset.o = ord; frag.appendChild(list); }
        var li = el('li'); if (m[1].length >= 2) li.style.marginLeft = '14px'; inline(li, m[3]); list.appendChild(li); para = null; return;
      }
      if (!para) { para = el('p'); frag.appendChild(para); list = null; } else para.appendChild(document.createElement('br'));
      inline(para, line);
    });
    return frag;
  }
  function plain(s) { return String(s || '').replace(/```[\s\S]*?```/g, ' ').replace(/[`*#>|]/g, '').replace(/_/g, ' ').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim(); }

  // ===== Bầu trời, thành phố (ảnh SVG sinh tại chỗ, data URI) =====
  function skyline(w, h, seed, body, win, lit) {
    var r = seed;
    function rnd() { r = (Math.imul(r, 1103515245) + 12345) & 0x7fffffff; return r / 0x7fffffff; }
    var s = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '">';
    for (var x = 0; x < w;) {
      var bw = 26 + Math.floor(rnd() * 46), bh = Math.floor(h * (0.25 + rnd() * 0.65));
      s += '<rect x="' + x + '" y="' + (h - bh) + '" width="' + bw + '" height="' + bh + '" fill="' + body + '"/>';
      for (var wy = h - bh + 6; wy < h - 4; wy += 9) for (var wx = x + 4; wx < x + bw - 5; wx += 7) if (rnd() < lit) s += '<rect x="' + wx + '" y="' + wy + '" width="3" height="4" fill="' + win + '" opacity="' + (0.4 + rnd() * 0.6).toFixed(2) + '"/>';
      x += bw + 2 + Math.floor(rnd() * 6);
    }
    return 'url("data:image/svg+xml,' + encodeURIComponent(s + '</svg>') + '")';
  }
  $('sky').style.backgroundImage = skyline(900, 260, 7, '#1a1438', '#ffd98a', 0.18);
  // tường kính pixel: trời đêm / chạng vạng / ngày theo giờ máy, kiểm lại mỗi 5 phút
  function skyPeriod() { var h = new Date().getHours(); return h >= 7 && h < 16 ? 'day' : (h >= 16 && h < 18) || h === 6 ? 'dusk' : 'night'; }
  var WALL = { p: skyPeriod() }; WALL.bg = Chars.wall(WALL.p);
  var FLOOR_BG = Chars.floor();
  setInterval(function () {
    var p = skyPeriod(); if (p === WALL.p) return;
    WALL.p = p; WALL.bg = Chars.wall(p);
    offices.forEach(function (o) { o.wall.style.backgroundImage = WALL.bg; });
  }, 300000);
  (function stars() {
    for (var i = 0; i < 40; i++) {
      var st = el('span'); var sz = 1 + (i % 3);
      st.style.cssText = 'position:absolute;width:' + sz + 'px;height:' + sz + 'px;border-radius:50%;background:#fff;left:' + ((i * 37) % 100) + '%;top:' + ((i * 53) % 55) + '%;opacity:.7;animation:blinkDot ' + (2 + (i % 4)) + 's steps(2) infinite ' + (i % 5) * .4 + 's';
      $('sky').appendChild(st);
    }
    var moon = el('span'); moon.style.cssText = 'position:absolute;right:22%;top:8%;width:46px;height:46px;border-radius:50%;background:#f4f1ff;box-shadow:0 0 30px 8px rgba(220,210,255,.35)'; $('sky').appendChild(moon);
  })();

  // ===== Loài cho từng session: cố định, không trùng trong một phòng nếu còn loài trống =====
  var spMap = {};
  try { spMap = JSON.parse(localStorage.getItem('hub.species') || '{}') || {}; } catch (e) { spMap = {}; }
  function speciesFor(s, used) {
    var k = spMap[s.id];
    if (k && SP_BY[k]) return k;
    var start = hash(s.id) % NSP;
    for (var i = 0; i < NSP; i++) { var c = Chars.SPECIES[(start + i) % NSP].key; if (!used[c]) { k = c; break; } }
    k = k || Chars.SPECIES[start].key;
    spMap[s.id] = k;
    var keys = Object.keys(spMap); if (keys.length > 300) keys.slice(0, keys.length - 300).forEach(function (x) { delete spMap[x]; });
    try { localStorage.setItem('hub.species', JSON.stringify(spMap)); } catch (e) { /* bỏ qua */ }
    return k;
  }
  function nick(s) { var sp = SP_BY[spMap[s.id]]; return sp ? sp.nick : 'Nhân viên'; }

  var pins = [];
  try { pins = JSON.parse(localStorage.getItem('hub.pins') || '[]') || []; } catch (e) { pins = []; }
  function savePins() { try { localStorage.setItem('hub.pins', JSON.stringify(pins)); } catch (e) { /* bỏ qua */ } }

  // ===== Nội dung ngắn cho thẻ việc, danh sách, ticker =====
  function askShort(s) {
    var a = s.ask || {};
    if (a.kind === 'question' && a.questions && a.questions[0]) return a.questions[0].q;
    if (a.kind === 'permission') return a.title + (a.text ? ': ' + a.text : '');
    if (a.kind === 'plan') return 'Duyệt kế hoạch: ' + firstLine(a.text, 120);
    return a.text ? firstLine(a.text, 200) || a.text : (a.title || s.why || 'Đang chờ anh');
  }
  function lastStep(s) { var st = s.steps || []; return st[st.length - 1] || null; }
  function workingSub(s) { var w = (s.subagents || []).filter(function (a) { return a.state === 'working'; }); return w[w.length - 1] || null; }
  function stepDetail(st) {
    if (!st) return '';
    if (st.kind === 'edit' || st.kind === 'read') return base(st.file);
    return firstLine(st.cmd || st.title || '', 160);
  }
  function cardInfo(s) {
    var r = { act: '', det: '' };
    if (s.state === 'needs-you') {
      var a = s.ask || {};
      r.act = a.kind === 'permission' ? '🔐 ' + a.title : '❓ ' + askShort(s);
      return r;
    }
    if (s.state === 'working') {
      var st = lastStep(s), sub = workingSub(s);
      r.act = s.activity || s.why || 'Đang làm';
      r.det = sub && st && st.kind === 'agent' ? '🐾 ' + sub.description + (sub.activity ? ': ' + sub.activity : '') : '';
      return r;
    }
    if (s.state === 'done') { r.act = s.fresh ? '🆕 Mới mở, chờ anh giao việc' : '✅ Xong, chờ anh giao việc'; return r; }
    r.act = '💤 Ngủ từ ' + hhmm(s.lastActive);
    return r;
  }

  // ===== Bong bóng + hiệu ứng: chỉ khi có sự kiện =====
  var TOOL_POP = { term: ['⌨️', 'Chạy lệnh!'], edit: ['✏️', 'Viết code!'], read: ['📖', 'Đọc file…'], search: ['🔍', 'Tìm nè…'], web: ['🌐', 'Tra mạng…'], agent: ['🐾', 'Giao việc!'], ask: ['❓', 'Hỏi anh'], plan: ['📝', 'Lên kế hoạch'], other: ['🔧', 'Gọi tool'] };
  var CHAT = ['Cà phê không?', 'Trưa ăn gì nhỉ?', 'Nghỉ tí đã…', 'Hôm nay ai deploy?', 'Xong việc, nhẹ cả người!', 'Bug hôm qua sửa chưa?', 'Deadline còn xa mà…'];
  var REPLY = ['Ok luôn!', 'Để tí nữa…', 'Đi thôi!', 'Hehe', 'Chưa đâu 😅', 'Chuẩn!'];
  function fxFor(m) {
    var a = [];
    function sp(cls, t) { a.push(el('span', cls, t)); }
    if (m === 'ask') sp('alert', '!');
    if (m === 'bug') sp('anger', '💢');
    if (m === 'celebrate' || m === 'refresh') { sp('star s1', '✨'); sp('star s2', '⭐'); sp('star s3', '🎉'); }
    if (m === 'sleep') { sp('z', 'Z'); sp('z z2', 'z'); sp('z z3', 'Z'); }
    return a;
  }
  // nói một câu trong ms (sự kiện, tán gẫu)
  function say(d, txt, cls, ms) { d.tmpTxt = txt; d.tmpCls = cls || ''; d.tmpUntil = Date.now() + (ms || 2600); renderBubble(d); setTimeout(function () { renderBubble(d); }, (ms || 2600) + 50); }
  function pop(d, icon) {
    var p = el('span', 'pop', icon); d.fx.appendChild(p);
    setTimeout(function () { p.remove(); }, 1900);
  }
  function renderBubble(d) {
    var txt = '', cls = '';
    if (d.mood === 'ask') { txt = 'Anh ơi!'; cls = 'need'; }
    else if (Date.now() < d.tmpUntil) { txt = d.tmpTxt; cls = d.tmpCls; }
    else if (d.mood === 'think') { txt = '💭'; cls = 'think'; }
    var key = txt + '|' + cls;
    if (d.bubTxt === key) return;
    d.bubTxt = key;
    d.bub.className = 'bub ' + cls;
    d.bub.replaceChildren();
    if (txt) { d.bub.appendChild(document.createTextNode(txt)); if (cls === 'think') d.bub.appendChild(el('span', 'dots')); }
  }
  // phát hiện sự kiện của một session: tool mới, tool lỗi, đổi trạng thái
  function detectEvents(d, s) {
    var st = lastStep(s);
    var sid = st ? st.id : '', errId = st && st.done && st.error ? st.id : '';
    if (d.seenState === undefined) { d.seenState = s.state; d.seenStep = sid; d.seenErr = errId; return; }
    if (sid && sid !== d.seenStep && s.state === 'working') { var tp = TOOL_POP[st.kind] || TOOL_POP.other; pop(d, tp[0]); say(d, tp[1], '', 2200); }
    if (errId && errId !== d.seenErr) { pop(d, '💥'); say(d, 'Bug!!!', 'bug', 3000); }
    if (s.state !== d.seenState) {
      if (s.state === 'done' && d.seenState === 'working') say(d, 'Xong rồi!', 'done', 4000);
      if (s.state === 'working' && d.seenState !== 'working') say(d, 'Bắt tay vào việc!', '', 2500);
    }
    d.seenState = s.state; d.seenStep = sid; d.seenErr = errId;
  }
  // tán gẫu nhẹ giữa người đang rảnh (không làm việc), thỉnh thoảng
  setInterval(function () {
    if (tab !== 'office' || document.hidden || REDUCED) return;
    var free = [];
    offices.forEach(function (o) { if (o.area) o.desks.forEach(function (d) { if (d.mood === 'relax') free.push({ o: o, d: d }); }); });
    if (!free.length) return;
    var x = free[Math.floor(Math.random() * free.length)];
    say(x.d, CHAT[Math.floor(Math.random() * CHAT.length)], '', 4000);
    var mate = free.filter(function (y) { return y.o === x.o && y.d !== x.d; })[0];
    if (mate) setTimeout(function () { say(mate.d, REPLY[Math.floor(Math.random() * REPLY.length)], '', 3200); }, 2400);
  }, 47000);

  // ===== Văn phòng =====
  function createOffice(key) {
    var o = { key: key, el: el('section', 'office'), desks: new Map(), mons: [] };
    o.cam = el('div', 'cam'); o.el.appendChild(o.cam);
    o.wall = el('div', 'wall'); o.wall.style.backgroundImage = WALL.bg;
    o.cam.appendChild(o.wall);
    [12, 48, 82].forEach(function (x) { var l = el('div', 'lamp'); l.style.left = 'calc(' + x + '% - 60px)'; o.cam.appendChild(l); });
    var fl = el('div', 'floor'); fl.style.backgroundImage = FLOOR_BG; o.cam.appendChild(fl);
    o.screens = el('div', 'screens'); o.cam.appendChild(o.screens);
    // đồ đạc tĩnh cho văn phòng bận rộn (chọn theo tên phòng để mỗi phòng một kiểu)
    o.props = el('div', 'props');
    var sets = [[['plant', 0], ['shelf', 5], ['printer', 26], ['board', 44], ['cooler', 63], ['papers', 76], ['cabinet', 88]],
      [['cabinet', 0], ['coffee', 9], ['shelf', 22], ['papers', 40], ['plant', 55], ['printer', 70], ['shelf', 86]],
      [['shelf', 0], ['papers', 15], ['cooler', 30], ['board', 50], ['coffee', 68], ['cabinet', 80], ['plant', 93]]];
    sets[hash(key) % sets.length].forEach(function (p) { var sv = Chars.prop(p[0]); sv.style.left = p[1] + '%'; sv.dataset.k = p[0]; o.props.appendChild(sv); });
    o.cam.appendChild(o.props);
    // Sếp Trâu
    o.boss = Chars.boss();
    o.bossEl = el('div', 'boss'); o.bossEl.appendChild(o.boss.svg); o.bossEl.appendChild(el('span', 'tag', '(bạn)'));
    o.bossEl.title = 'Bạn: đứng giám sát văn phòng';
    o.cam.appendChild(o.bossEl);
    o.bbub = el('div', 'bbub'); o.bbub.style.display = 'none'; o.cam.appendChild(o.bbub);
    o.desksEl = el('div', 'desks'); o.cam.appendChild(o.desksEl);
    // nhãn tên văn phòng góc trái
    o.head = el('div', 'ohead');
    o.hIc = el('span', 'ic', '🏢'); o.hNm = el('span', 'nm'); o.hMt = el('span', 'mt'); o.hDot = el('span', 'dot');
    o.head.appendChild(o.hIc); o.head.appendChild(o.hNm); o.head.appendChild(o.hMt); o.head.appendChild(o.hDot);
    o.el.appendChild(o.head);
    o.el.addEventListener('mouseenter', function () { var sg = sideGroups.get(key); if (sg) sg.el.classList.add('hot'); });
    o.el.addEventListener('mouseleave', function () { var sg = sideGroups.get(key); if (sg) sg.el.classList.remove('hot'); });
    o.bossEl.addEventListener('click', function (e) { e.stopPropagation(); var w = o.needList && o.needList[0]; if (w) { focusSession(w.id); openDrawer(w.id); } });
    $('offices').appendChild(o.el);
    return o;
  }

  function updateOfficeHead(o, g) {
    setText(o.hNm, g.name); o.hNm.title = g.cwd || '';
    var mk = g.list.length + '|' + g.tok;
    if (o.hMk !== mk) { o.hMk = mk; o.hMt.replaceChildren(document.createTextNode('👥 '), el('b', null, g.list.length), document.createTextNode('  ⚡ '), el('b', null, fmtTok(g.tok))); }
    o.hMt.title = 'Tổng token văn phòng (gồm agent con): ' + g.tok.toLocaleString('vi-VN');
    o.hDot.className = 'dot' + (g.need ? ' need' : g.work ? ' work' : g.done ? ' done' : '');
    o.el.classList.toggle('has-need', g.need > 0);
  }

  // ----- bàn làm việc -----
  function createDesk(s, spKey) {
    var d = { id: s.id, sp: spKey, el: el('div', 'desk enter'), want: null, mood: null, crewMap: {} };
    d.stage = el('div', 'stage');
    d.char = Chars.staff(spKey);
    d.char.svg.style.setProperty('--d', (-(hash(s.id) % 7)) + 's');
    d.char.svg.style.position = 'relative'; d.char.svg.style.zIndex = '1';
    d.stage.appendChild(d.char.svg);
    d.fx = el('div', 'fx'); d.stage.appendChild(d.fx);
    d.bub = el('div', 'bub'); d.stage.appendChild(d.bub);

    d.card = el('div', 'card');
    var top = el('div', 'top'); d.nm = el('span', 'nm'); d.badge = el('span', 'badge');
    d.vs = el('span', 'vsw');
    top.appendChild(d.nm); top.appendChild(d.badge); top.appendChild(d.vs); d.card.appendChild(top);
    if (s.agent !== 'codex') { d.off = offButton(function () { return d.s; }, '⏻ Tắt'); d.stage.appendChild(d.off); } // tắt nhanh: góc nhân vật, hiện khi rê chuột (ẩn trên điện thoại, không hiện với Codex)
    d.ttl = el('div', 'ttl'); d.act = el('div', 'act'); d.det = el('div', 'det'); d.out = el('div', 'out'); d.ft = el('div', 'ft');
    [d.ttl, d.act, d.det, d.out, d.ft].forEach(function (x) { d.card.appendChild(x); });
    d.crew = el('div', 'crew'); // agent con ngồi bàn hàng sau
    d.el.appendChild(d.crew); d.el.appendChild(d.stage); d.el.appendChild(d.card);
    d.el.addEventListener('click', function () { openDrawer(s.id); });
    setTimeout(function () { d.el.classList.remove('enter'); }, 800);
    return d;
  }
  function applyMood(d, m) {
    d.mood = m;
    d.char.setMood(m);
    d.fx.replaceChildren.apply(d.fx, fxFor(m));
    renderBubble(d);
  }
  function setWant(d, want) {
    if (want === d.want) return;
    var prev = d.want; d.want = want;
    clearTimeout(d.mt);
    if (prev && want === 'sleep' && prev !== 'sleep') { applyMood(d, 'yawn'); d.mt = setTimeout(function () { applyMood(d, d.want); }, 2600); }
    else if (prev === 'sleep' && want !== 'sleep') { applyMood(d, 'wake'); d.mt = setTimeout(function () { applyMood(d, d.want); }, 1500); }
    else applyMood(d, want);
  }
  function updateDesk(d, s, now) {
    d.s = s; if (d.off) d.off.style.display = s.live && s.agent !== 'codex' ? '' : 'none';
    d.stage.title = nick(s) + ' · ' + agentLabel(s) + (s.model ? ' · ' + modelShort(s.model) : '');
    ['needs-you', 'working', 'done', 'idle'].forEach(function (st) { d.el.classList.toggle('st-' + st, s.state === st); });
    d.el.classList.toggle('sel', selected === s.id);
    setWant(d, s.mood || 'focus');
    detectEvents(d, s);
    renderBubble(d);
    // thẻ việc
    if (d.vsCwd !== s.cwd) { d.vsCwd = s.cwd; d.vs.replaceChildren(); if (s.cwd) { var vb = openLink(s.cwd, 'VS Code'); vb.className = 'vsb'; d.vs.appendChild(vb); } }
    setText(d.nm, nick(s)); d.nm.title = nick(s) + ' · ' + agentLabel(s);
    setText(d.badge, STATE_LABEL[s.state]);
    setText(d.ttl, s.aiTitle || s.title); d.ttl.title = s.title;
    var ci = cardInfo(s);
    setText(d.act, ci.act); d.act.title = ci.act;
    setText(d.det, ci.det); d.det.style.display = ci.det ? '' : 'none'; d.det.title = ci.det;
    d.out.style.display = 'none';
    var ftKey = [s.state, Math.floor((now - (s.turnStart || s.lastActive)) / 30000), s.tokens && s.tokens.tok, s.subTokens, s.ctx && s.ctx.pct].join('|');
    if (d.ftKey !== ftKey) {
      d.ftKey = ftKey;
      var f = [];
      if (s.state === 'working' && s.turnStart) f.push(el('span', null, '⏱ ' + ago(now - s.turnStart)));
      else if (s.state === 'needs-you') f.push(el('span', null, '⏳ chờ ' + ago(now - s.lastActive)));
      else f.push(el('span', null, ago(now - s.lastActive) + ' trước'));
      if (s.tokens) { var t = el('span'); t.appendChild(document.createTextNode('⚡')); t.appendChild(el('b', null, fmtTok(s.tokens.tok + (s.subTokens || 0)))); t.title = 'Token session: ' + s.tokens.tok.toLocaleString('vi-VN') + (s.subTokens ? '\nAgent con: ' + s.subTokens.toLocaleString('vi-VN') : '') + '\nCache đọc: ' + s.tokens.cacheRead.toLocaleString('vi-VN'); f.push(t); }
      if (s.ctx) {
        var c = el('span', 'ctx' + (s.ctx.pct >= 90 ? ' crit' : s.ctx.pct >= 70 ? ' warn' : ''));
        c.title = 'Ngữ cảnh: ' + s.ctx.used.toLocaleString('vi-VN') + ' / ' + s.ctx.window.toLocaleString('vi-VN');
        var bar = el('span', 'bar'), fi = el('i'); fi.style.width = s.ctx.pct + '%'; bar.appendChild(fi);
        c.appendChild(document.createTextNode('ctx')); c.appendChild(bar); c.appendChild(el('b', null, s.ctx.pct + '%'));
        f.push(c);
      }
      d.ft.replaceChildren.apply(d.ft, f);
    }
    // agent con: ngồi quanh bàn tròn ở hàng sau, hiện ĐỦ (không cắt "+n"); đông thì thu nhỏ, giữ thứ tự theo giờ bắt đầu → chỗ ngồi ổn định
    var subs = s.subagents || [], keep = {};
    function subTip(a) { return '🐾 Agent con: ' + a.description + '\n' + (a.state === 'done' ? '✅ Đã xong' : a.state === 'stale' ? '💤 Lâu không hoạt động' : (a.activity || 'Đang làm')) + (a.tokens ? '\n⚡ ' + fmtTok(a.tokens.tok) + ' · ' + modelShort(a.model) : ''); }
    if (subs.length && !d.rtab) { d.rtab = Chars.prop('rtable'); d.rtab.classList.add('rtab'); d.rtab.setAttribute('preserveAspectRatio', 'xMidYMax meet'); d.tags = el('div', 'tags'); }
    // Xếp chỗ KHÔNG đè nhau, tính theo kích thước thật của khung (px): thử 1–3 hàng, chọn cách cho nhân vật to nhất.
    // Hàng sau nhô cao hơn đúng 1 cái đầu + 1 nhãn → đầu hàng sau nằm trọn phía trên đầu hàng trước; mỗi agent có nhãn ⚡ riêng dưới cằm.
    var n = subs.length;
    d.el.classList.toggle('has-crew', n > 0);
    var W = d.crew.clientWidth || 100, H = d.crew.clientHeight || 60;
    // hình nhân vật 80 × 114: 18% trên để trống (hiệu ứng), đầu tới 68%, dưới là thân + bàn → cằm cách đáy 32%
    // chỗ trống phía trên = tới mép dưới màn hình treo tường của phòng (phần trống 18% trên được phép lấn dưới màn)
    var ROOM = H;
    if (n) {
      var scr = d.el.closest('.office'), sb = scr && scr.querySelector('.screens');
      var gap = sb && sb.offsetParent ? d.crew.getBoundingClientRect().top - sb.getBoundingClientRect().bottom : H * .6;
      ROOM = H + Math.max(0, Math.min(H * .6, gap - 2));
    }
    var LBL = Math.max(10, Math.min(14, H * .15)), FB = 2, HEAD = .5, TOP = .82, CHIN = .32, ASP = 114 / 80;
    var lay = null;
    for (var r = 1; r <= 3 && n; r++) {
      var k = Math.ceil(n / r), cw = Math.min(W / k, H * .95 / ASP), ch = cw * ASP;
      var need = FB + ch * TOP + (r - 1) * (ch * HEAD + LBL);
      if (need > ROOM) { ch = (ROOM - FB - (r - 1) * LBL) / (TOP + (r - 1) * HEAD); cw = Math.min(cw, ch / ASP); ch = cw * ASP; }
      if (!lay || cw > lay.cw + .5) lay = { r: r, k: k, cw: cw, ch: ch };
    }
    function seat(i) {
      var row = Math.floor(i / lay.k), j = i % lay.k, cnt = Math.min(lay.k, n - row * lay.k);
      var slot = W / lay.k, x0 = (W - cnt * slot) / 2 + slot * (j + .5);
      var b = FB + row * (lay.ch * HEAD + LBL);
      // 1 hàng: ngồi sau bàn (bàn che thân, z bàn 20). Nhiều hàng: hàng đầu ngồi TRƯỚC bàn (z 25), các hàng sau ngồi sau bàn
      return { x: x0, b: b, z: lay.r > 1 && row === 0 ? 25 : 10 - row, tb: b + lay.ch * CHIN - LBL + 1 };
    }
    var seats = [], tags = [];
    subs.forEach(function (a, i) {
      keep[a.id] = 1;
      var m = d.crewMap[a.id];
      if (!m) {
        // loài theo id agent, tránh trùng loài nhân viên chính
        var h = hash(a.id), sp = Chars.SPECIES[h % NSP].key;
        if (sp === d.sp) sp = Chars.SPECIES[(h + 1) % NSP].key;
        var c = Chars.staff(sp); c.svg.style.setProperty('--d', (-(h % 7)) + 's');
        m = d.crewMap[a.id] = { el: el('span', 'cm'), c: c, st: null, ic: el('span', 'ic'), tk: el('span', 'tk') };
        m.el.appendChild(c.svg); m.el.appendChild(m.ic);
        // rê chuột lên con nào thì con đó và nhãn của nó sáng lên (chi tiết ở tooltip)
        (function (mm) {
          function on() { mm.el.classList.add('hl'); mm.tk.classList.add('hl'); }
          function off() { mm.el.classList.remove('hl'); mm.tk.classList.remove('hl'); }
          [mm.el, mm.tk].forEach(function (e) { e.addEventListener('mouseenter', on); e.addEventListener('mouseleave', off); });
        })(m);
      }
      // đang làm: gõ máy; xong: uống cà phê + ✅; lâu không động tĩnh (stale): ngủ gục + 💤 — không làm mờ
      var st = a.state === 'working' ? 'w' : a.state === 'stale' ? 's' : 'd';
      if (m.st !== st) { m.st = st; m.el.className = 'cm ' + st + (m.el.classList.contains('hl') ? ' hl' : ''); m.c.setMood(st === 'w' ? 'focus' : st === 's' ? 'sleep' : 'relax'); setText(m.ic, st === 'w' ? '' : st === 's' ? '💤' : '✅'); }
      var p = seat(i), ms = m.el.style;
      ms.left = p.x.toFixed(1) + 'px'; ms.height = lay.ch.toFixed(1) + 'px'; ms.bottom = p.b.toFixed(1) + 'px'; ms.zIndex = String(p.z);
      // nhãn token riêng của agent này, ngay dưới cằm (0 token thì hiện "⚡–" để vẫn rê chuột được)
      setText(m.tk, (lay.cw < 30 ? '' : '⚡') + (a.tokens && a.tokens.tok ? fmtTok(a.tokens.tok) : '–')); // bàn quá chật: bỏ ⚡ cho nhãn gọn
      m.tk.style.left = p.x.toFixed(1) + 'px'; m.tk.style.bottom = p.tb.toFixed(1) + 'px'; m.tk.style.maxWidth = Math.max(lay.cw + 6, 24).toFixed(0) + 'px';
      m.el.title = m.tk.title = subTip(a);
      seats.push(m.el); tags.push(m.tk);
    });
    Object.keys(d.crewMap).forEach(function (k) { if (!keep[k]) { d.crewMap[k].el.remove(); d.crewMap[k].tk.remove(); delete d.crewMap[k]; } });
    if (n) {
      var want = seats.concat([d.rtab, d.tags]);
      if (!sameOrder(d.crew, want)) d.crew.replaceChildren.apply(d.crew, want);
      if (!sameOrder(d.tags, tags)) d.tags.replaceChildren.apply(d.tags, tags);
      d.crew.classList.toggle('tiny', lay.cw < 30);
      // mặt bàn: 1 hàng → từ đáy lên tới cằm (che thân, chừa mặt); nhiều hàng → nằm giữa hàng 1 và hàng 2, lộ ra giữa đầu hàng trước và cằm hàng sau
      var rs = d.rtab.style;
      if (lay.r === 1) { rs.bottom = '0px'; rs.height = Math.max(10, Math.min(H * .4, FB + lay.ch * CHIN + 1)).toFixed(1) + 'px'; }
      else { var tb0 = FB + lay.ch * .45, tt = FB + lay.ch * HEAD + LBL + lay.ch * CHIN; rs.bottom = tb0.toFixed(1) + 'px'; rs.height = Math.max(12, tt - tb0).toFixed(1) + 'px'; }
    }
  }

  // ----- màn hình treo tường -----
  function screenPrio(s, now) {
    if (s.state === 'needs-you') return 0;
    if (s.state === 'working') return 1;
    if (s.state === 'done') return now - s.lastActive < 10 * 60000 ? 2 : 3;
    return 4;
  }
  function stepNodes(st, frag, out) {
    var i = 0;
    function add(cls, t) { var d = el('div', 'ln ' + cls, t); d.style.animationDelay = Math.min(i++ * 45, 900) + 'ms'; frag.appendChild(d); }
    function outL(n) {
      if (!st.done) { add('cursor dim', 'đang chạy '); return; }
      var a = String(st.out || '').split('\n'); if (a.length > n) a = a.slice(0, n).concat(['… (+' + (a.length - n) + ' dòng)']);
      a.forEach(function (l) { add(st.error ? 'err' : 'dim', l); });
    }
    var n = out ? 400 : 14;
    if (st.kind === 'term') { if (st.desc) add('cm', '# ' + st.desc); String(st.cmd || '').split('\n').slice(0, out ? 50 : 5).forEach(function (l) { add('cmd', l); }); outL(n); }
    else if (st.kind === 'edit') {
      add('file', '✎ ' + base(st.file));
      var a = st.old ? st.old.split('\n') : [], b = st.new ? st.new.split('\n') : [];
      while (a.length && b.length && a[0] === b[0]) { a.shift(); b.shift(); }
      while (a.length && b.length && a[a.length - 1] === b[b.length - 1]) { a.pop(); b.pop(); }
      var lim = out ? 400 : 8;
      a.slice(0, lim).forEach(function (l) { add('del', l); });
      b.slice(0, lim + 2).forEach(function (l) { add('add', l); });
      if (st.done && st.error) add('err', lastLine(st.out));
    }
    else if (st.kind === 'read') { add('file', '📄 ' + base(st.file)); outL(out ? 400 : 18); }
    else if (st.kind === 'search') { add('cmd', '🔎 ' + st.cmd); outL(n); }
    else if (st.kind === 'web') { add('cmd', '🌐 ' + st.cmd); outL(n); }
    else if (st.kind === 'agent') { add('file', '🐾 Giao việc: ' + st.cmd); String(st.text || '').split('\n').slice(0, out ? 60 : 8).forEach(function (l) { add('dim', l); }); }
    else { add('file', st.title); if (st.cmd) add('cmd', st.cmd); outL(n); }
  }
  // Nội dung một màn hình: { kind, cls, live, frag }
  function screenOf(s, full) {
    var r = { kind: '', cls: 'mbody', live: '', frag: document.createDocumentFragment() };
    if (s.state === 'needs-you') {
      r.kind = 'Đang chờ anh'; r.cls += ' ask'; r.live = '⏳ CHỜ';
      var a = s.ask || {};
      r.frag.appendChild(el('div', 'qt', (a.kind === 'question' ? '❓ ' : a.kind === 'permission' ? '🔐 ' : '❓ ') + (a.title || 'Đang chờ anh')));
      if (a.kind === 'question') (a.questions || []).forEach(function (q) {
        r.frag.appendChild(el('div', null, (q.header ? '[' + q.header + '] ' : '') + q.q + (q.multi ? ' (chọn nhiều)' : '')));
        (q.options || []).forEach(function (o, i) { var op = el('div', 'op', (i + 1) + '. ' + o.label); if (full && o.desc) op.appendChild(el('div', 'why', o.desc)); r.frag.appendChild(op); });
      });
      else if (a.kind === 'permission') { if (a.desc) r.frag.appendChild(el('div', null, a.desc)); r.frag.appendChild(el('pre', null, a.text || '')); }
      else if (a.kind === 'plan') r.frag.appendChild(md(a.text || ''));
      else if (a.text) r.frag.appendChild(md(a.text));
      r.frag.appendChild(el('div', 'why', 'Trả lời trong ' + (s.agent === 'codex' ? 'Codex' : 'Claude Code') + ' · đã chờ ' + ago(data.now - s.lastActive)));
      return r;
    }
    if (s.state === 'working') {
      var st = lastStep(s), sub = workingSub(s);
      r.live = '● LIVE';
      if (sub && sub.lastStep && st && st.kind === 'agent') { st = sub.lastStep; r.kind = '🐾 ' + sub.description; }
      if (!st) { r.kind = 'Suy nghĩ'; r.frag.appendChild(el('div', 'ln dim', '💭 ' + (s.activity || 'Đang suy nghĩ…'))); return r; }
      r.kind = r.kind || ({ term: 'Terminal', edit: 'Editor', read: 'Đọc file', search: 'Tìm kiếm', web: 'Trình duyệt', agent: 'Giao việc' }[st.kind] || st.name);
      if (st.kind === 'term' || st.kind === 'search') r.cls += ' bottom';
      stepNodes(st, r.frag, full);
      return r;
    }
    if (s.state === 'done' && s.lastAnswer) {
      r.kind = 'Câu trả lời'; r.cls += ' ans'; r.live = '✓';
      r.frag.appendChild(md(s.lastAnswer.text));
      return r;
    }
    r.kind = 'Nghỉ'; r.cls += ' saver';
    var box = el('div'); box.style.textAlign = 'center';
    box.appendChild(Chars.head(spMap[s.id])); box.appendChild(el('div', null, 'Zzz · ngủ từ ' + hhmm(s.lastActive)));
    r.frag.appendChild(box);
    return r;
  }
  // Nhật ký việc (các bước gần nhất) — màn thứ hai khi phòng chỉ có 1 session
  var KIND_IC = { term: '⌨️', edit: '✏️', read: '📖', search: '🔍', web: '🌐', agent: '🐾', ask: '❓', plan: '📝', other: '🔧' };
  function logOf(s, full) {
    var r = { kind: 'Nhật ký', cls: 'mbody board', live: '', frag: document.createDocumentFragment() };
    var steps = (s.steps || []).slice().reverse();
    if (!steps.length) r.frag.appendChild(el('div', 'ln dim', 'Chưa có bước nào trong đoạn log cuối.'));
    steps.forEach(function (st, i) {
      var row = el('div', 'ln brow' + (st.error ? ' err' : ''));
      row.style.animationDelay = (i * 60) + 'ms';
      row.appendChild(el('span', null, KIND_IC[st.kind] || '🔧'));
      row.appendChild(el('span', 't', st.title));
      row.appendChild(el('span', 'v', (st.done ? (st.error ? '✗ ' : '✓ ') : '… ') + (st.ts ? hhmm(st.ts) : '')));
      r.frag.appendChild(row);
    });
    if (s.lastAnswer && s.state !== 'done') r.frag.appendChild(el('div', 'ln dim', '✅ Trả lời gần nhất lúc ' + hhmm(s.lastAnswer.ts)));
    return r;
  }
  function screenKey(s) {
    if (!s) return '';
    var st = lastStep(s), sub = workingSub(s);
    return [s.id, s.state, st && st.id, st && st.done, sub && sub.lastStep && sub.lastStep.id, s.ask && JSON.stringify(s.ask).length, s.lastAnswer && s.lastAnswer.ts, s.state === 'needs-you' ? Math.floor(data.now / 60000) : ''].join('|');
  }
  function updateScreens(o, g, area, now) {
    var w = o.screens.clientWidth || 600;
    var k = Math.max(2, Math.min(area === 'c' ? 4 : 3, Math.floor(w / 170)));
    var pick = g.list.slice().sort(function (a, b) { return screenPrio(a, now) - screenPrio(b, now) || b.lastActive - a.lastActive; }).slice(0, k);
    var slots = pick.map(function (s) { return { s: s }; });
    if (slots.length < 2 && pick[0]) slots.push({ log: pick[0] });
    while (o.mons.length < slots.length) {
      var m = { el: el('div', 'mon'), key: null };
      m.bar = el('div', 'mbar'); m.av = el('span'); m.n = el('span', 'n'); m.k = el('span', 'k'); m.live = el('span', 'live');
      m.bar.appendChild(m.av); m.bar.appendChild(m.n); m.bar.appendChild(m.k); m.bar.appendChild(m.live);
      m.body = el('div', 'mbody');
      m.el.appendChild(m.bar); m.el.appendChild(m.body);
      (function (mm) { mm.el.addEventListener('click', function (e) { e.stopPropagation(); openZoom(o.key, mm); }); })(m);
      o.mons.push(m); o.screens.appendChild(m.el);
    }
    while (o.mons.length > slots.length) o.mons.pop().el.remove();
    slots.forEach(function (sl, i) {
      var m = o.mons[i];
      var ss = sl.s || sl.log;
      m.sid = ss.id; m.isLog = !!sl.log;
      var key = sl.log ? 'log|' + ss.id + (ss.steps || []).map(function (x) { return x.id + x.done; }).join(',') + (ss.lastAnswer && ss.lastAnswer.ts) : screenKey(sl.s);
      m.el.classList.toggle('need', !!(sl.s && sl.s.state === 'needs-you'));
      m.el.classList.toggle('bug', !!(sl.s && sl.s.mood === 'bug'));
      if (m.key === key) return;
      m.key = key;
      var r = sl.log ? logOf(ss, false) : screenOf(ss, false);
      if (m.avKey !== spMap[ss.id]) { m.avKey = spMap[ss.id]; m.av.replaceChildren(Chars.head(spMap[ss.id])); }
      setText(m.n, nick(ss));
      setText(m.k, r.kind);
      setText(m.live, r.live); m.live.className = 'live' + (sl.s && sl.s.state === 'needs-you' ? ' w' : '');
      m.live.style.display = r.live && r.live !== '✓' ? '' : 'none';
      m.body.className = r.cls;
      m.body.replaceChildren(r.frag);
      if (/bottom/.test(r.cls)) m.body.scrollTop = m.body.scrollHeight;
      if (zoomRef && zoomRef.m === m) renderZoom();
    });
  }

  // ----- Sếp Trâu (bạn): luôn khoanh tay, mặt nghiêm; chỉ lên tiếng khi có việc chờ -----
  function updateBoss(o, g) {
    var need = g.list.filter(function (s) { return s.state === 'needs-you'; });
    o.needList = need;
    o.bossEl.classList.toggle('need', need.length > 0);
    var key = need.length ? 'need|' + o.bbUp + need.map(function (s) { return s.id + askShort(s); }).join('|') : '';
    if (o.bbKey === key) return;
    o.bbKey = key; o.bbub.style.display = key ? '' : 'none';
    if (!key) return;
    o.bbub.className = 'bbub need' + (o.bbUp ? ' down' : '');
    var f = [el('div', 'h', '❗ ' + need.length + ' việc đang chờ anh')];
    need.slice(0, 3).forEach(function (s) {
      var it = el('div', 'it'); it.appendChild(el('b', null, s.project + ': ')); it.appendChild(document.createTextNode(askShort(s)));
      it.addEventListener('click', function (e) { e.stopPropagation(); focusSession(s.id); openDrawer(s.id); });
      f.push(it);
    });
    if (need.length > 3) f.push(el('div', 'why', '… và ' + (need.length - 3) + ' việc nữa'));
    o.bbub.replaceChildren.apply(o.bbub, f);
  }

  // ----- vừa khung: chọn cỡ bàn lớn nhất mà vẫn đủ chỗ -----
  function fitDesks(o) {
    var n = o.desks.size; if (!n) return;
    var R0 = o.el.clientHeight, RW = o.el.clientWidth;
    var bh0 = Math.round(NARROW.matches ? Math.min(R0 * 0.22, 110) : Math.min(R0 * 0.44, 230)), /* Sếp là phụ: luôn nhỏ hơn nhân viên; màn hẹp còn nhỏ hơn */ bw0 = Math.round(bh0 * 120 / 214);
    if (o.bwKey !== bw0) { o.bwKey = bw0; o.el.style.setProperty('--bw', (bw0 / RW * 100).toFixed(2) + '%'); }
    var W = o.desksEl.clientWidth, H = o.desksEl.clientHeight;
    if (!W || !H) return;
    var best = 0, bestRows = 1;
    for (var cols = 1; cols <= n; cols++) {
      var rows = Math.ceil(n / cols);
      var u = Math.min((W - 3 - 14 * (cols - 1)) / cols, ((H - 8 * (rows - 1)) / rows) / 0.715 * 0.96);
      if (u > best) { best = u; bestRows = rows; }
    }
    best = Math.max(130, Math.min(470, Math.floor(best)));
    if (o.u !== best) { o.u = best; o.desksEl.style.setProperty('--u', best + 'px'); }
    // chia phòng theo dãy bàn thật: sàn tới mặt bàn hàng trên, màn hình ngay trên đầu nhân viên, Sếp đứng sau
    var R = o.el.clientHeight, h = 0.715 * best, pad = R * 0.02;
    o.el.classList.toggle('small', R < 330); // phòng thấp: bong bóng Sếp chỉ ghi số việc chờ
    var deskTop = pad + bestRows * h + (bestRows - 1) * 8;
    var fl = Math.round(deskTop - h * 0.5);
    var sb = Math.round(Math.min(deskTop + 30, R - 48 - 70));
    var bb = Math.round(fl * 0.55), bh = Math.min(bh0, R - bb - 40);
    // bong bóng Sếp: trên đầu nếu còn chỗ, không thì bên trái
    var up = R - 46 - (bb + bh * 0.95) >= 74;
    var key = [fl, sb, bh, up].join();
    if (o.splitKey !== key) {
      o.splitKey = key;
      o.el.style.setProperty('--fl', fl + 'px'); o.el.style.setProperty('--sb', sb + 'px');
      o.el.style.setProperty('--bb', bb + 'px'); o.el.style.setProperty('--bh', bh + 'px');
      o.el.style.setProperty('--bbr', up ? '1%' : 'calc(' + Math.round(bh * 120 / 214) + 'px + 1.5%)');
      o.el.style.setProperty('--bbb', (up ? Math.round(bb + bh * 0.95) : Math.round(bb + bh * 0.55)) + 'px');
      o.bbUp = up; o.bbKey = null;
      // hình pixel hiện nhỏ hơn ~1,25 lần lưới thì khử răng cưa (crispEdges làm mất nét mảnh)
      o.el.classList.toggle('aa', h / 114 < 1.25); o.el.classList.toggle('aab', bh / 144 < 1.25);
      var PH = { shelf: .3, printer: .17, cooler: .27, plant: .2, cabinet: .23, papers: .09, coffee: .17, board: .2 };
      Array.prototype.forEach.call(o.props.children, function (p) { p.style.height = Math.round(Math.min(R, 440) * (PH[p.dataset.k] || .2)) + 'px'; });
    }
  }

  // ===== Gom session thành văn phòng, chọn 3 phòng hiện =====
  function officeKey(s) { return String(s.cwd || s.project || '?').toLowerCase().replace(/[\\/]+$/, ''); }
  function matches(s, q) { return !q || [s.project, s.title, s.aiTitle, s.firstPrompt, s.cwd, s.lastPrompt, nick(s)].join(' ').toLowerCase().indexOf(q) >= 0; }
  function groupsOf(list) {
    var m = new Map();
    list.slice().sort(function (a, b) { return (a.startedAt || 0) - (b.startedAt || 0); }).forEach(function (s) {
      var k = officeKey(s), g = m.get(k);
      if (!g) { g = { key: k, name: s.project, cwd: s.cwd, list: [], used: {}, need: 0, work: 0, done: 0, tok: 0, last: 0 }; m.set(k, g); }
      g.used[speciesFor(s, g.used)] = 1;
      g.list.push(s);
      if (s.state === 'needs-you') g.need++; else if (s.state === 'working') g.work++; else if (s.state === 'done') g.done++;
      g.tok += (s.tokens ? s.tokens.tok : 0) + (s.subTokens || 0);
      g.last = Math.max(g.last, s.lastActive || 0);
    });
    var arr = Array.from(m.values());
    arr.sort(function (a, b) { return (b.need > 0) - (a.need > 0) || (b.work > 0) - (a.work > 0) || b.last - a.last; });
    return arr;
  }
  function chooseVisible(groups) {
    // thứ tự: phòng có việc chờ anh (luôn hiện) → phòng ghim → còn lại theo ưu tiên
    // màn hẹp (điện thoại): hiện mọi văn phòng xếp dọc theo đúng thứ tự này, cuộn để xem tiếp
    var chosen = [], MAXV = NARROW.matches ? groups.length : 3;
    groups.forEach(function (g) { if (g.need && chosen.length < MAXV && chosen.indexOf(g) < 0) chosen.push(g); });
    pins.forEach(function (k) { var g = groups.filter(function (x) { return x.key === k; })[0]; if (g && chosen.length < MAXV && chosen.indexOf(g) < 0) chosen.push(g); });
    groups.forEach(function (g) { if (chosen.length < MAXV && chosen.indexOf(g) < 0) chosen.push(g); });
    if (NARROW.matches) { var am = {}; chosen.forEach(function (g, i) { am[g.key] = 'm' + i; }); return am; }
    var bottom = chosen.slice().sort(function (a, b) { return b.list.length - a.list.length || (a.key < b.key ? -1 : 1); })[0];
    var tops = chosen.filter(function (g) { return g !== bottom; }).sort(function (a, b) { return a.key < b.key ? -1 : 1; });
    var areas = {};
    if (bottom) areas[bottom.key] = 'c';
    tops.forEach(function (g, i) { areas[g.key] = i ? 'b' : 'a'; });
    return areas;
  }

  function renderOffice() {
    var q = $('q').value.trim().toLowerCase();
    var now = data.now;
    var groups = groupsOf(data.office.filter(function (s) { return matches(s, q); }));
    lastGroups = groups;
    var areas = chooseVisible(groups);
    var box = $('offices');
    box.className = 'n' + Object.keys(areas).length;
    var keep = {};
    groups.forEach(function (g) {
      keep[g.key] = 1;
      var o = offices.get(g.key) || (offices.set(g.key, createOffice(g.key)), offices.get(g.key));
      o.g = g;
      var area = areas[g.key];
      o.area = area;
      o.el.style.display = area ? '' : 'none';
      if (!area) return; // phòng không hiện: không vẽ để nhẹ máy
      o.el.style.gridArea = NARROW.matches ? '' : area;
      o.el.style.order = NARROW.matches ? area.slice(1) : ''; // màn hẹp: xếp dọc theo thứ tự ưu tiên
      // màn hẹp: phòng cao nửa màn hình; phòng đông thì cao thêm theo số hàng bàn (≈ 2 bàn một hàng)
      o.el.style.height = NARROW.matches ? Math.round(Math.max(290, (window.innerHeight - 150) / 2, 72 + Math.ceil(g.list.length / 2) * 110)) + 'px' : '';
      updateOfficeHead(o, g);
      var dk = {};
      g.list.forEach(function (s) {
        dk[s.id] = 1;
        var d = o.desks.get(s.id);
        if (!d) { d = createDesk(s, spMap[s.id]); o.desks.set(s.id, d); }
        updateDesk(d, s, now);
      });
      o.desks.forEach(function (d, id) { if (!dk[id]) { d.el.remove(); o.desks.delete(id); } });
      var want = g.list.map(function (s) { return o.desks.get(s.id).el; });
      if (!sameOrder(o.desksEl, want)) want.forEach(function (e) { o.desksEl.appendChild(e); });
      updateBoss(o, g);
    });
    offices.forEach(function (o, k) { if (!keep[k]) { o.el.remove(); offices.delete(k); } });
    var empty = box.querySelector('.empty');
    if (!groups.length && !empty) box.appendChild(el('div', 'empty', '🌙 Văn phòng trống: chưa có session nào đang chạy. Xem tab Lịch sử.'));
    if (groups.length && empty) empty.remove();
    // cỡ bàn + màn hình cần kích thước thật sau khi bố cục xong
    offices.forEach(function (o) { if (o.area) { fitDesks(o); updateScreens(o, o.g, o.area, now); } });
    renderSide(groups, areas);
  }
  window.addEventListener('resize', function () { offices.forEach(function (o) { if (o.area) fitDesks(o); }); });

  // ===== Danh sách bên phải: mỗi session một thẻ trạng thái =====
  var CARD_ST = {
    need: ['❗', 'CHỜ ANH'], bug: ['💥', 'LỖI'], working: ['⚙️', 'ĐANG LÀM'], done: ['✅', 'XONG'], idle: ['💤', 'NGỦ'],
  };
  function cardState(s) { return s.state === 'needs-you' ? 'need' : s.state === 'working' && s.mood === 'bug' ? 'bug' : s.state; }
  var CARD_ORDER = { need: 0, bug: 1, working: 2, done: 3, idle: 4 };
  function renderSide(groups, areas) {
    var box = $('slist'), wantG = [], total = 0, now = data.now;
    var keepG = {}, keepR = {};
    groups.forEach(function (g) {
      keepG[g.key] = 1; total += g.list.length;
      var sg = sideGroups.get(g.key);
      if (!sg) {
        sg = { el: el('div', 'sg'), h: el('div', 'sgh'), rows: el('div', 'cards') };
        sg.eye = el('span', 'eye'); sg.nm = el('span', 'nm'); sg.mt = el('span', 'mt');
        sg.h.appendChild(sg.nm); sg.h.appendChild(sg.mt); sg.h.appendChild(sg.eye);
        sg.el.appendChild(sg.h); sg.el.appendChild(sg.rows);
        sg.h.addEventListener('click', function () { togglePin(sg.key); });
        (function (k) {
          sg.el.addEventListener('mouseenter', function () { var o = offices.get(k); if (o) o.el.classList.add('hot'); });
          sg.el.addEventListener('mouseleave', function () { var o = offices.get(k); if (o) o.el.classList.remove('hot'); });
        })(g.key);
        sideGroups.set(g.key, sg);
      }
      sg.key = g.key;
      setText(sg.nm, g.name);
      setText(sg.mt, '⚡' + fmtTok(g.tok));
      var pinned = pins.indexOf(g.key) >= 0;
      setText(sg.eye, pinned ? '📌' : areas[g.key] ? '👁' : '○');
      sg.h.className = 'sgh' + (areas[g.key] ? ' vis' : '') + (pinned ? ' pin' : '');
      sg.h.title = g.cwd + '\n' + (pinned ? 'Đang ghim. Bấm để bỏ ghim.' : areas[g.key] ? 'Đang hiện. Bấm để ghim cố định.' : 'Đang ẩn (chỉ hiện 3 văn phòng). Bấm để ghim lên màn hình.');
      var wantR = [];
      g.list.slice().sort(function (a, b) { return CARD_ORDER[cardState(a)] - CARD_ORDER[cardState(b)] || (a.startedAt || 0) - (b.startedAt || 0); }).forEach(function (s) {
        keepR[s.id] = 1;
        var r = sideRows.get(s.id);
        if (!r) {
          r = { el: el('div', 'scard') };
          r.b = el('div', 'sb'); r.t = el('div', 't'); r.q = el('div', 'q'); r.f = el('div', 'f');
          r.vs = el('span', 'vsw');
          r.el.appendChild(r.b); r.el.appendChild(r.vs); r.el.appendChild(r.t); r.el.appendChild(r.q); r.el.appendChild(r.f);
          (function (id) {
            r.el.addEventListener('click', function () { focusSession(id); });
            r.el.addEventListener('dblclick', function () { openDrawer(id); });
          })(s.id);
          sideRows.set(s.id, r);
        }
        if (r.vsCwd !== s.cwd) { r.vsCwd = s.cwd; r.vs.replaceChildren(); if (s.cwd) { var vb = openLink(s.cwd, 'VS Code'); vb.className = 'vsb'; r.vs.appendChild(vb); } }
        var cs = cardState(s), lab = s.fresh ? ['🆕', 'MỚI MỞ'] : CARD_ST[cs];
        r.el.className = 'scard c-' + cs;
        setText(r.b, lab[0] + ' ' + lab[1]);
        setText(r.t, s.aiTitle || s.title);
        var q = s.state === 'needs-you' ? askShort(s) : s.state === 'working' ? (s.activity || '') : '';
        setText(r.q, q); r.q.style.display = q ? '' : 'none';
        var when = s.state === 'working' && s.turnStart ? '⏱ ' + ago(now - s.turnStart) : s.state === 'needs-you' ? '⏳ ' + ago(now - s.lastActive) : ago(now - s.lastActive) + ' trước';
        setText(r.f, when + '  ·  ⚡' + (s.tokens ? fmtTok(s.tokens.tok + (s.subTokens || 0)) : '–'));
        r.el.title = (s.aiTitle || s.title) + '\n' + (s.cwd || '') + '\nBấm: tìm trên màn hình · Bấm đúp: chi tiết';
        wantR.push(r.el);
      });
      if (!sameOrder(sg.rows, wantR)) wantR.forEach(function (e) { sg.rows.appendChild(e); });
      wantG.push(sg.el);
    });
    sideGroups.forEach(function (sg, k) { if (!keepG[k]) { sg.el.remove(); sideGroups.delete(k); } });
    sideRows.forEach(function (r, k) { if (!keepR[k]) { r.el.remove(); sideRows.delete(k); } });
    if (!sameOrder(box, wantG)) wantG.forEach(function (e) { box.appendChild(e); });
    setText($('sCount'), '(' + total + ')');
  }
  function togglePin(key) {
    var i = pins.indexOf(key);
    if (i >= 0) pins.splice(i, 1); else { pins.unshift(key); if (pins.length > 3) pins.length = 3; }
    savePins();
    if (data) renderOffice();
  }

  // ===== Tìm một session: ghim phòng nếu đang ẩn, nháy sáng bàn (không zoom) =====
  function officeOf(id) { var f = null; offices.forEach(function (o) { if (o.desks.has(id) && o.area) f = o; }); return f; }
  function focusSession(id) {
    if (NARROW.matches) { var mo = officeOf(id); if (mo) mo.el.scrollIntoView({ block: 'start' }); } // màn hẹp: cuộn tới văn phòng của session
    var o = officeOf(id);
    if (!o) {
      var s = data && data.office.filter(function (x) { return x.id === id; })[0];
      if (!s) return;
      var k = officeKey(s);
      if (pins.indexOf(k) < 0) { pins.unshift(k); if (pins.length > 3) pins.length = 3; savePins(); }
      renderOffice();
      o = officeOf(id);
      if (!o) { openDrawer(id); return; } // đủ 3 phòng đang chờ anh: không chen được, mở chi tiết thay vào
    }
    var d = o.desks.get(id);
    d.el.classList.remove('flash'); void d.el.offsetWidth; d.el.classList.add('flash');
    setTimeout(function () { d.el.classList.remove('flash'); }, 3200);
  }

  // ===== Màn hình phóng to =====
  var zoomRef = null;
  function openZoom(key, m) { zoomRef = { key: key, m: m }; $('zoom').classList.add('on'); renderZoom(); }
  function closeZoom() { zoomRef = null; $('zoom').classList.remove('on'); }
  function renderZoom() {
    if (!zoomRef || !data) return;
    var o = offices.get(zoomRef.key); if (!o) return closeZoom();
    var s = zoomRef.m.sid && data.office.filter(function (x) { return x.id === zoomRef.m.sid; })[0];
    if (!s) return closeZoom();
    var r = zoomRef.m.isLog ? logOf(s, true) : screenOf(s, true);
    setText($('zoomTitle'), (s ? nick(s) + ' — ' : '') + r.kind + (s ? ' · ' + (s.aiTitle || s.title) : ''));
    setText($('zoomShare'), nick(s) + ' đang chia sẻ màn hình');
    var b = $('zoomBody'); b.className = r.cls.replace(' bottom', '');
    b.replaceChildren(r.frag);
    if (/bottom/.test(r.cls)) b.scrollTop = b.scrollHeight;
  }
  $('zoomX').addEventListener('click', closeZoom);
  $('zoom').addEventListener('click', function (e) { if (e.target === $('zoom')) closeZoom(); });

  // ===== Thanh trên =====
  function renderHeader() {
    var c = data.counts;
    var pn = $('pNeed'); pn.lastChild.textContent = c['needs-you']; pn.classList.toggle('on', c['needs-you'] > 0);
    $('pWork').lastChild.textContent = c.working;
    var t = $('pTok'); t.lastChild.textContent = fmtTok(data.today.tok) + ' hôm nay';
    t.title = 'Token hôm nay (input + output + cache ghi, gồm agent con): ' + data.today.tok.toLocaleString('vi-VN') + '\nOutput: ' + data.today.out.toLocaleString('vi-VN') + '\nSession có hoạt động hôm nay: ' + data.today.sessions;
    limit($('l5'), data.limits && data.limits.fiveHour);
    limit($('lW'), data.limits && data.limits.week);
    limitSub();
    $('tabOffice').textContent = 'Văn phòng (' + data.office.length + ')';
    $('tabHistory').textContent = 'Lịch sử (' + data.historyCount + ')';
    document.title = (c['needs-you'] ? '(' + c['needs-you'] + ') ' : '') + 'Văn phòng 9.0';
  }
  // Thanh 5H (máu) / 7D (mana): hiện phần ĐÃ DÙNG; dưới thanh là ngày giờ hồi; chi tiết khi rê chuột
  function dayTime(ms) { var d = new Date(ms); return (d.toDateString() === new Date().toDateString() ? 'hôm nay ' : WD[d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1) + ' ') + hhmm(ms); }
  var WEEK_MS = 7 * 24 * 3600000;
  function limit(box, v) {
    if (!v) { box.style.display = 'none'; return; }
    box.style.display = '';
    // Số do Claude Code lưu (~/.claude.json) chỉ mới khi Claude Code lấy lại. Giờ hồi đã qua = chu kỳ đó đã hết:
    // không hiện % cũ nữa (sáng ra vẫn thấy số hôm qua là sai); 7D tự tính mốc hồi kế, 5H chờ số mới.
    var now = Date.now(), past = !!(v.resetsAt && v.resetsAt <= now);
    var used = past ? 0 : Math.max(0, Math.min(100, v.pct));
    box.classList.toggle('reset', past);
    box.classList.toggle('low', used >= 80);
    box.classList.toggle('crit', used >= 95);
    box.querySelector('.fill').style.width = used + '%';
    box.querySelector('.trail').style.width = used + '%';
    setText(box.querySelector('.gt'), past ? '↻ đã hồi' : Math.round(used) + '%');
    var rs = '';
    if (past) rs = box.id === 'lW' ? 'hồi kế ' + dayTime(v.resetsAt + Math.ceil((now - v.resetsAt) / WEEK_MS) * WEEK_MS) : 'chờ số mới';
    else if (v.resetsAt) rs = dayTime(v.resetsAt);
    setText(box.querySelector('.rs'), rs);
    box.dataset.v = JSON.stringify(v);
  }
  function limitSub() {
    if (!data || !data.limits) return;
    var age = data.limits.fetchedAt ? Date.now() - data.limits.fetchedAt : null;
    [$('l5'), $('lW')].forEach(function (box) {
      if (!box.dataset.v) return;
      var v = JSON.parse(box.dataset.v);
      if (v.resetsAt && v.resetsAt <= Date.now()) {
        box.title = box.dataset.name + ': chu kỳ cũ đã hồi lúc ' + new Date(v.resetsAt).toLocaleString('vi-VN') + ' (lúc đó đã dùng ' + v.pct + '%).' +
          '\nClaude Code chưa lấy số của chu kỳ mới' + (age != null ? ' (số đang lưu từ ' + ago(age) + ' trước)' : '') + '.' +
          '\nSố sẽ tự cập nhật khi anh dùng Claude Code hoặc mở xem usage.';
        box.classList.remove('stale');
        return;
      }
      box.title = box.dataset.name + ': đã dùng ' + v.pct + '%, còn ' + Math.round(100 - v.pct) + '%' +
        (v.resetsAt ? '\nHồi lúc ' + new Date(v.resetsAt).toLocaleString('vi-VN') + (v.resetsAt > Date.now() ? ' (còn ' + ago(v.resetsAt - Date.now()) + ')' : '') : '') +
        (age != null ? '\nSố liệu Claude Code lấy cách đây ' + ago(age) + ' (Claude Code tự lấy vài phút một lần)' : '');
      box.classList.toggle('stale', age != null && age > 30 * 60000);
    });
  }
  function clock() { var n = new Date(), h = n.getHours(); setText($('clock'), hhmm(n.getTime()) + ' ' + (h >= 6 && h < 18 ? '☀️' : '🌙')); limitSub(); }
  setInterval(clock, 1000); clock();

  // ===== Ticker dưới đáy =====
  var tickIdx = 0, tickTimer = 0, tickTarget = null;
  var CALM = ['Làm việc chăm chỉ… để được nghỉ sớm!', 'Bạn đang giám sát, mọi người cố lên!', 'Uống nước đi anh, nhìn màn hình cả ngày rồi.'];
  function renderTicker(force) {
    if (!data) return;
    var need = data.office.filter(function (s) { return s.state === 'needs-you'; });
    var tk = $('ticker'), txt;
    tk.classList.toggle('need', need.length > 0);
    if (need.length) {
      var s = need[tickIdx % need.length];
      tickTarget = s.id;
      txt = need.length + ' việc đang chờ anh · ' + nick(s) + ' @ ' + s.project + ': ' + askShort(s);
    } else {
      tickTarget = null;
      var c = data.counts;
      var opts = ['⚙️ ' + c.working + ' đang làm · ✅ ' + c.done + ' xong · 💤 ' + c.idle + ' ngủ · không có việc nào chờ anh', '⚡ Hôm nay đã dùng ' + fmtTok(data.today.tok) + ' token'].concat(CALM);
      txt = opts[tickIdx % opts.length];
    }
    var old = $('tickerTx');
    if (old.textContent === txt && !force) return;
    var nx = el('span', 'tx', txt); nx.id = 'tickerTx';
    old.replaceWith(nx);
  }
  setInterval(function () { tickIdx++; renderTicker(true); }, 6000);
  $('ticker').addEventListener('click', function () { if (tickTarget) { setTab('office'); focusSession(tickTarget); openDrawer(tickTarget); } });
  // ===== Mèo văn phòng: đi chậm, ngồi liếm lông, nằm ngủ, vờn cuộn len; đi lại giữa thanh dưới, nóc màn hình, mép sàn =====
  (function () {
    var lane = $('catw'), svg = Chars.cat(), x = 80, y = 0, mode = '', CW = 96, CH = 60;
    lane.appendChild(svg);
    function home() { return { x: x, y: window.innerHeight - 34 - CH } ; }
    y = home().y; lane.style.left = x + 'px'; lane.style.top = y + 'px';
    function pose(p) { mode = p; Array.prototype.forEach.call(svg.querySelectorAll('.cp'), function (g) { g.style.display = g.classList.contains('cp-' + p) ? '' : 'none'; }); svg.setAttribute('class', 'cat c-' + p); }
    // các chỗ mèo có thể tới: [xMin, xMax, y] theo toạ độ màn hình
    function spots() {
      var a = [[20, window.innerWidth - CW - 20, window.innerHeight - 34 - CH]];
      if (tab !== 'office') return a;
      offices.forEach(function (o) {
        if (!o.area) return;
        o.mons.forEach(function (m) { var r = m.el.getBoundingClientRect(); if (r.width > CW + 10) a.push([r.left, r.right - CW, r.top - CH + 8]); });
        var b = o.el.getBoundingClientRect(); a.push([b.left + 10, b.right - CW - 10, b.bottom - CH - 2]);
      });
      return a;
    }
    function next() {
      if (REDUCED) { pose('sleep'); return; }
      if (mode !== 'walk' && Math.random() < 0.55) {
        var sp = spots(), t = sp[Math.floor(Math.random() * sp.length)];
        var nx = t[0] + Math.random() * Math.max(0, t[1] - t[0]), ny = t[2];
        var jump = Math.abs(ny - y) > 8;
        var dur = jump ? 1.1 : Math.max(2, Math.abs(nx - x) / 22); // nhảy lên / xuống thì nhanh, đi ngang thì chậm
        svg.style.transform = nx < x ? 'scaleX(-1)' : '';
        pose('walk');
        lane.style.transition = jump ? 'left 1.1s ease-in-out, top 1.1s cubic-bezier(.3,-0.5,.6,1)' : 'left ' + dur.toFixed(1) + 's linear';
        lane.style.left = nx + 'px'; lane.style.top = ny + 'px'; x = nx; y = ny;
        setTimeout(next, dur * 1000 + 300); return;
      }
      var r = Math.random(), p = r < 0.35 ? 'lick' : r < 0.8 ? 'sleep' : 'play';
      pose(p); setTimeout(next, { lick: 9000, sleep: 26000, play: 7000 }[p]);
    }
    window.addEventListener('resize', function () { var h = home(); if (y > window.innerHeight - CH) { y = h.y; lane.style.transition = 'none'; lane.style.top = y + 'px'; } });
    pose('sleep'); setTimeout(next, 6000);
  })();

  // ===== Xem trên điện thoại qua wifi (nút 📱, chỉ trên máy này) =====
  (function () {
    if (REMOTE) return;
    var dlg = $('phoneDlg'), body = $('phBody'), info = null, pickIp = null, busy = false, timer = null;
    function api(payload) {
      var o = { cache: 'no-store' };
      if (payload) { o.method = 'POST'; o.headers = { 'X-Session-Hub': '1', 'Content-Type': 'application/json' }; o.body = JSON.stringify(payload); }
      return fetch('/api/phone', o).then(function (r) {
        if (r.status === 404) throw new Error('Server đang chạy bản cũ: chạy "Close Session Hub.cmd" rồi "Open Session Hub.cmd" một lần.');
        return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Lỗi ' + r.status); return j; });
      });
    }
    // IP máy đổi (đổi wifi): server đã tự mở lại trên IP mới; anh bấm "Đã quét lại" thì thôi nhắc (nhớ trong trình duyệt)
    function changedNew() { return !!(info && info.changed && localStorage.getItem('hub.phoneAck') !== String(info.changed.at)); }
    function btnState() {
      var b = $('btnPhone'), warn = !!(info && (info.waiting || changedNew()));
      b.classList.toggle('on', !!(info && info.on) && !warn);
      b.classList.toggle('warn', warn);
      b.title = info && info.waiting ? 'Chia sẻ điện thoại: đang chờ mạng wifi' : changedNew() ? 'IP máy đã đổi (đổi wifi?): bấm để lấy mã QR mới cho điện thoại' :
        info && info.on ? 'Đang chia sẻ qua wifi (' + info.clients + ' điện thoại đang xem). Bấm để xem mã / tắt.' : 'Xem trên điện thoại qua wifi';
    }
    function act(payload) {
      if (busy) return; busy = true; render(null, 'Đang xử lý…');
      api(payload).then(function (j) { info = j; busy = false; render(); btnState(); }).catch(function (e) { busy = false; render(e.message); });
    }
    function render(err, wait) {
      var f = [];
      if (!info) { f.push(el('div', err ? 'err' : 'why', err || 'Đang tải…')); body.replaceChildren.apply(body, f); return; }
      var ips = info.ips || [];
      var bStop = el('button', 'stop', '⏹ Tắt chia sẻ'); bStop.type = 'button'; bStop.addEventListener('click', function () { act({ on: false }); });
      if (info.waiting) {
        f.push(el('div', 'st', '⏳ Đang chờ mạng wifi'));
        f.push(el('div', null, 'Máy chưa có IP mạng nội bộ (vừa rời wifi?). Khi nối wifi lại, cổng tự mở lại với cùng mã; nếu IP khác lúc trước thì sẽ có mã QR mới để quét.'));
        f.push(bStop);
      } else if (info.on) {
        if (changedNew()) {
          var wb = el('div', 'warnbox');
          wb.appendChild(el('b', null, '⚠ IP máy đã đổi: ' + info.changed.from + ' → ' + info.changed.to + ' (lúc ' + hhmm(info.changed.at) + ')'));
          wb.appendChild(el('div', null, 'Cổng đã tự mở lại trên IP mới, mã bí mật giữ nguyên. Link / icon cũ trên điện thoại chứa IP cũ nên không vào được: quét lại mã QR dưới đây, rồi thêm lại icon ra màn hình chính.'));
          wb.appendChild(el('div', 'why', 'Nếu điện thoại vẫn trắng trang: kiểm wifi mới của máy là "Private" (luật tường lửa chỉ mở cho mạng Private).'));
          var bAck = el('button', 'go', '✓ Đã quét lại'); bAck.type = 'button';
          bAck.addEventListener('click', function () { localStorage.setItem('hub.phoneAck', String(info.changed.at)); render(); btnState(); });
          wb.appendChild(bAck);
          f.push(wb);
        }
        f.push(el('div', 'st on', '🟢 Đang chia sẻ · ' + info.clients + ' điện thoại đang xem'));
        var qb = el('div', 'qr');
        try { qb.appendChild(QR.svg(info.url, 230)); } catch (e) { qb = el('div', 'err', 'Không tạo được mã QR: ' + e.message); }
        f.push(qb);
        f.push(el('code', 'lnk', info.url));
        var ol = el('ol');
        ['Điện thoại vào cùng wifi với máy này.', 'Mở camera quét mã (hoặc gõ link ở trên).', 'Trong trình duyệt điện thoại chọn "Thêm vào màn hình chính" để mở như app.'].forEach(function (t) { ol.appendChild(el('li', null, t)); });
        f.push(ol);
        f.push(el('div', 'why', 'Mã bí mật nằm trong link: chỉ máy có link này xem được, chỉ xem, không bấm được gì trên máy tính. Mã giữ nguyên qua các lần mở lại server (icon màn hình chính vẫn dùng được); mở lại server thì bấm Bật lại. Tắt chia sẻ là đóng cổng ngay; bấm Đổi mã để vô hiệu mọi link cũ.'));
        var r1 = el('div', 'row');
        var bNew = el('button', null, '🔄 Đổi mã'); bNew.type = 'button'; bNew.title = 'Tạo mã mới: điện thoại đang xem phải quét lại'; bNew.addEventListener('click', function () { act({ on: true, ip: info.ip, renew: true }); });
        r1.appendChild(bNew); r1.appendChild(bStop); f.push(r1);
        f.push(el('div', 'why', 'Đổi wifi: cổng tự mở lại trên IP mới (cùng mã) và nút 📱 sáng cam để nhắc quét lại mã QR.'));
      } else {
        f.push(el('div', 'st', '⚪ Đang tắt'));
        f.push(el('div', null, 'Khi bật, máy mở thêm cổng ' + info.port + ' trong mạng wifi. Chỉ điện thoại quét được mã QR (có mã bí mật) mới xem được, và chỉ xem.'));
        if (!ips.length) f.push(el('div', 'err', 'Máy chưa nối wifi / mạng nội bộ (192.168.x, 10.x, 172.16–31.x).'));
        else {
          var r2 = el('div', 'row'), sel = el('select');
          ips.forEach(function (x) { var op = el('option', null, x.ip + ' · ' + x.name + (x.virt ? ' (card ảo)' : '')); op.value = x.ip; if (x.ip === (pickIp || info.lastIp || ips[0].ip)) op.selected = true; sel.appendChild(op); });
          sel.addEventListener('change', function () { pickIp = sel.value; });
          var bOn = el('button', 'go', '▶ Bật chia sẻ'); bOn.type = 'button'; bOn.addEventListener('click', function () { act({ on: true, ip: sel.value }); });
          r2.appendChild(sel); r2.appendChild(bOn); f.push(r2);
          f.push(el('div', 'why', 'Lần đầu bật, Windows có thể hỏi quyền tường lửa cho Node.js: tích "Private networks" (mạng riêng) rồi bấm Allow. Không cần mở cho mạng Public.'));
        }
      }
      if (wait) f.push(el('div', 'why', wait));
      if (err) f.push(el('div', 'err', '⚠ ' + err));
      body.replaceChildren.apply(body, f);
    }
    function refresh() { api().then(function (j) { var ch = !info || j.on !== info.on || j.clients !== info.clients || j.url !== info.url || j.waiting !== info.waiting || JSON.stringify(j.changed) !== JSON.stringify(info.changed); info = j; btnState(); if (ch && dlg.classList.contains('on') && !busy) render(); }).catch(function (e) { if (dlg.classList.contains('on') && !busy) render(e.message); }); }
    function open() { dlg.classList.add('on'); render(); refresh(); clearInterval(timer); timer = setInterval(refresh, 4000); }
    function close() { dlg.classList.remove('on'); clearInterval(timer); timer = setInterval(refresh, 15000); }
    $('btnPhone').addEventListener('click', open);
    $('phX').addEventListener('click', close);
    dlg.addEventListener('click', function (e) { if (e.target === dlg) close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && dlg.classList.contains('on')) close(); });
    refresh(); timer = setInterval(refresh, 15000); // 15 giây: nút 📱 kịp sáng cam khi IP đổi
    if (location.hash === '#phone') open();
  })();

  // ===== Logo =====
  (function () { $('brand').insertBefore(Chars.head('trau'), $('brand').firstChild); })();

  // ===== Lịch sử =====
  function dayLabel(ms) {
    var d = new Date(ms), t = new Date(); var y = new Date(t); y.setDate(t.getDate() - 1);
    if (d.toDateString() === t.toDateString()) return 'Hôm nay';
    if (d.toDateString() === y.toDateString()) return 'Hôm qua';
    return WD[d.getDay()] + ', ' + d.getDate() + '/' + (d.getMonth() + 1) + '/' + d.getFullYear();
  }
  function renderHistory() {
    var box = $('history');
    if (!history) { box.replaceChildren(el('div', 'why', 'Đang tải…')); return; }
    var q = $('q').value.trim().toLowerCase(), frag = document.createDocumentFragment(), last = '';
    var list = history.filter(function (s) { return matches(s, q); });
    list.forEach(function (s) {
      var lab = dayLabel(s.lastActive);
      if (lab !== last) { frag.appendChild(el('div', 'day', lab)); last = lab; }
      var r = el('div', 'hrow');
      var p = el('div', 'p', s.project); p.appendChild(el('small', null, s.gitBranch || '')); p.title = s.cwd || '';
      var t = el('div', 't'); t.appendChild(el('div', null, s.aiTitle || s.title)); t.appendChild(el('div', 'f', s.agent === 'codex' ? s.firstPrompt : s.title));
      var w = el('div', 'w', hhmm(s.lastActive) + ' · ' + fmtSize(s.size)); w.title = new Date(s.lastActive).toLocaleString('vi-VN');
      var a = el('div'); if (s.cwd) a.appendChild(openLink(s.cwd));
      r.appendChild(p); r.appendChild(t); r.appendChild(w); r.appendChild(a);
      r.addEventListener('click', function () { openDrawer(s.id); });
      frag.appendChild(r);
    });
    if (!list.length) frag.appendChild(el('div', 'why', 'Không có session nào.'));
    box.replaceChildren(frag);
  }

  // ===== Ngăn chi tiết =====
  function findSession(id) {
    var s = data && data.office.filter(function (x) { return x.id === id; })[0];
    if (s) return s;
    return history && history.filter(function (x) { return x.id === id; })[0];
  }
  function openDrawer(id) {
    selected = id;
    $('drawer').classList.add('open');
    var s = findSession(id);
    if (s && !s.items) loadDetail(id);
    renderDrawer(true);
    if (data) renderOffice();
  }
  function closeDrawer() { selected = null; $('drawer').classList.remove('open'); if (data) renderOffice(); }
  function loadDetail(id) {
    fetch('/api/session?id=' + encodeURIComponent(id), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { if (d) { detailCache[id] = d; renderDrawer(true); } }).catch(function () {});
  }
  var drawerKey = '';
  function renderDrawer(force) {
    if (!selected) return;
    var s = findSession(selected);
    if (!s) return;
    var det = s.items ? s : detailCache[selected];
    var key = JSON.stringify([s.state, s.why, s.ask, s.lastAnswer && s.lastAnswer.ts, s.tokens, s.subagents, det && det.items && det.items.length, det && det.items && det.items[det.items.length - 1], s.agent === 'codex' && [s.title, s.firstPrompt, s.lastPrompt, s.model, s.ctx]]);
    if (!force && key === drawerKey) return;
    drawerKey = key;
    var dh = $('dh'), db = $('db');
    var hd = el('div');
    hd.appendChild(el('h3', null, s.aiTitle || s.title));
    hd.appendChild(el('div', 'why', (spMap[s.id] ? nick(s) + ' · ' : '') + agentLabel(s) + ' · ' + s.project + (s.state ? ' · ' + STATE_LABEL[s.state] : '')));
    var x = el('button', 'x', 'Đóng'); x.addEventListener('click', closeDrawer);
    var kids = [];
    if (spMap[s.id]) kids.push(Chars.head(spMap[s.id]));
    kids.push(hd, x);
    dh.replaceChildren.apply(dh, kids);
    var f = document.createDocumentFragment();
    if (s.state === 'needs-you' && s.ask) {
      f.appendChild(el('h4', null, 'Đang chờ anh'));
      var ab = el('div', 'askbox'); ab.appendChild(screenOf(s, true).frag); f.appendChild(ab);
    }
    var kv = el('div', 'kv');
    function row(k, v) { if (v == null || v === '') return; kv.appendChild(el('div', null, k)); kv.appendChild(el('div', null, v)); }
    row('Agent', agentLabel(s));
    row('Trạng thái', s.why ? s.why + (s.guess ? ' (suy đoán)' : '') : null);
    row('Thư mục', s.cwd);
    row('Nhánh git', s.gitBranch);
    row('Model', modelShort(s.model));
    if (s.tokens) { row('Token', s.tokens.tok.toLocaleString('vi-VN') + ' (output ' + s.tokens.out.toLocaleString('vi-VN') + ')'); row('Cache đọc', s.tokens.cacheRead.toLocaleString('vi-VN')); }
    if (s.subTokens) row('Token agent con', s.subTokens.toLocaleString('vi-VN'));
    if (s.ctx) row('Ngữ cảnh', s.ctx.pct + '% (' + s.ctx.used.toLocaleString('vi-VN') + ' / ' + s.ctx.window.toLocaleString('vi-VN') + ')');
    var tc = det && det.toolCount != null ? det.toolCount : s.toolCount;
    if (tc != null) row('Tool (đoạn cuối log)', tc + ' lần' + ((det && det.errorCount) || s.errorCount ? ', lỗi ' + ((det && det.errorCount) || s.errorCount) : ''));
    row('Tiến trình', s.agent === 'codex' ? 'Codex' + (s.originator ? ' · ' + s.originator : '') + ' (theo log)' : (s.live ? 'pid ' + s.live.pid + (s.entrypoint ? ' · ' + s.entrypoint : '') : 'không chạy'));
    row('Hoạt động cuối', new Date(s.lastActive).toLocaleString('vi-VN'));
    var firstPrompt = s.agent === 'codex' ? s.firstPrompt : s.title;
    row('Tin nhắn đầu', firstPrompt);
    if (s.lastPrompt && s.lastPrompt !== firstPrompt) row('Tin nhắn gần nhất', s.lastPrompt);
    row('Session', s.id);
    f.appendChild(kv);
    if (s.cwd || (s.live && s.agent !== 'codex')) {
      var a = el('div', 'dact'); a.style.marginTop = '8px';
      if (s.cwd) a.appendChild(openLink(s.cwd, 'Mở project trong VS Code'));
      if (s.live && s.agent !== 'codex' && !REMOTE) { var sid = s.id; a.appendChild(offButton(function () { return findSession(sid); }, '⏻ Tắt session')); }
      f.appendChild(a);
    }
    if (s.lastAnswer && s.state !== 'needs-you') {
      f.appendChild(el('h4', null, 'Câu trả lời gần nhất'));
      var an = el('div', 'ansbox'); an.appendChild(md(s.lastAnswer.text)); f.appendChild(an);
    }
    if (s.subagents && s.subagentTotal) {
      f.appendChild(el('h4', null, 'Agent con (' + s.subagentTotal + ' tổng, đang hiện ' + s.subagents.length + ')'));
      s.subagents.forEach(function (g) {
        var b = el('div', 'sub');
        b.appendChild(el('div', null, (g.state === 'done' ? '✓ ' : '🐾 ') + g.description));
        b.appendChild(el('div', 'muted', [modelShort(g.model), g.agentType, g.tokens ? fmtTok(g.tokens.tok) + ' token' : '', g.activity, ago(data.now - g.lastActive) + ' trước'].filter(Boolean).join(' · ')));
        f.appendChild(b);
      });
    }
    f.appendChild(el('h4', null, 'Các dòng cuối'));
    var items = det && det.items;
    if (!items) f.appendChild(el('div', 'why', 'Đang tải…'));
    else if (!items.length) f.appendChild(el('div', 'why', '(chưa có hội thoại)'));
    else items.forEach(function (it) {
      var dv = el('div', 'it ' + it.role + (it.error ? ' error' : ''));
      dv.appendChild(el('div', 'r', it.role === 'assistant' ? agentLabel(s) : (ROLE[it.role] || it.role)));
      dv.appendChild(el('div', 'x', it.role === 'tool' ? it.name + '  ' + (it.text || '') : it.text));
      f.appendChild(dv);
    });
    db.replaceChildren(f);
  }

  // ===== Âm thanh, thông báo, đọc to =====
  var soundOn = localStorage.getItem('hub.sound') !== '0', audio = null;
  function ensureAudio() {
    if (!audio) { var C = window.AudioContext || window.webkitAudioContext; if (C) audio = new C(); }
    if (audio && audio.state === 'suspended') audio.resume();
  }
  function tone(notes, vol) {
    if (!soundOn) return;
    ensureAudio(); if (!audio) return;
    var t0 = audio.currentTime + 0.02;
    notes.forEach(function (n) {
      var o = audio.createOscillator(), g = audio.createGain();
      o.type = 'triangle'; o.frequency.value = n[0];
      g.gain.setValueAtTime(0.0001, t0 + n[1]);
      g.gain.exponentialRampToValueAtTime(vol, t0 + n[1] + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + n[1] + 0.35);
      o.connect(g); g.connect(audio.destination);
      o.start(t0 + n[1]); o.stop(t0 + n[1] + 0.4);
    });
  }
  var dingNeed = function () { tone([[784, 0], [1047, 0.15], [1319, 0.3]], 0.25); };
  var dingDone = function () { tone([[659, 0], [523, 0.14]], 0.12); };
  function updateSoundBtn() { var b = $('btnSound'); b.textContent = soundOn ? '🔊' : '🔈'; b.title = soundOn ? 'Âm báo đang bật. Bấm để tắt.' : 'Âm báo đang tắt. Bấm để bật.'; b.style.opacity = soundOn ? '' : '.6'; }
  $('btnSound').addEventListener('click', function () { soundOn = !soundOn; localStorage.setItem('hub.sound', soundOn ? '1' : '0'); updateSoundBtn(); if (soundOn) dingDone(); });
  // đang chạm / giữ chuột thì tạm không vẽ lại văn phòng (khỏi nhảy hình dưới ngón tay).
  // Điện thoại vuốt cuộn → trình duyệt gửi pointercancel chứ không gửi pointerup: trước chỉ nghe pointerup nên
  // sau lần cuộn đầu văn phòng đứng yên mãi. Nghe cả hai + tự nhả sau 3 giây phòng sót sự kiện.
  var heldTimer = null;
  function releasePointer() { clearTimeout(heldTimer); heldTimer = setTimeout(function () { pointerHeld = false; }, 250); }
  document.addEventListener('pointerdown', function () { pointerHeld = true; clearTimeout(heldTimer); heldTimer = setTimeout(function () { pointerHeld = false; }, 3000); if (soundOn) ensureAudio(); });
  document.addEventListener('pointerup', releasePointer);
  document.addEventListener('pointercancel', releasePointer);
  updateSoundBtn();

  function notify(s) {
    if (EMBEDDED) { window.parent.postMessage({ type: 'needs-you', project: s.project, why: askShort(s), cwd: s.cwd }, '*'); return; }
    if (window.Notification && Notification.permission === 'granted') {
      try { var n = new Notification(nick(s) + ' @ ' + s.project + ' đang chờ anh', { body: askShort(s), tag: s.id }); n.onclick = function () { window.focus(); focusSession(s.id); openDrawer(s.id); }; } catch (e) { /* bỏ qua */ }
    }
  }
  function check(next) {
    var cur = Object.create(null), ev = [];
    next.office.forEach(function (s) {
      cur[s.id] = s.state;
      if (!prevState) return;
      if (s.state === 'needs-you' && prevState[s.id] !== 'needs-you') ev.push({ t: 'need', s: s });
      if (s.state === 'done' && prevState[s.id] === 'working') ev.push({ t: 'done', s: s });
    });
    prevState = cur;
    return ev;
  }
  function handleEvents(ev) {
    if (!ev.length) return;
    var need = ev.filter(function (e) { return e.t === 'need'; });
    if (need.length) dingNeed(); else dingDone();
    if (need.length && navigator.vibrate) { try { navigator.vibrate([220, 120, 220, 120, 320]); } catch (e) { /* bỏ qua */ } } // điện thoại: rung khi có việc chờ
    ev.forEach(function (e) {
      var s = e.s;
      if (e.t === 'need') notify(s);
    });
    var first = (need[0] || ev[0]).s;
    if (tab === 'office' && !pointerHeld && need.length) focusSession(first.id);
  }
  function updateNotifyBtn() {
    var b = $('btnNotify');
    if (EMBEDDED) { b.title = 'Thông báo qua VS Code'; b.disabled = true; return; }
    if (!window.Notification) { b.style.display = 'none'; return; }
    if (Notification.permission === 'granted') { b.textContent = '🔔✓'; b.title = 'Thông báo desktop đã bật'; b.disabled = true; }
    else if (Notification.permission === 'denied') { b.textContent = '🔕'; b.title = 'Thông báo bị chặn'; b.disabled = true; }
  }
  $('btnNotify').addEventListener('click', function () { if (window.Notification) Notification.requestPermission().then(updateNotifyBtn); });
  updateNotifyBtn();

  // ===== Tab, lọc, phím tắt =====
  function setTab(t) {
    tab = t;
    document.body.classList.toggle('tab-history', t === 'history');
    $('tabOffice').classList.toggle('on', t === 'office');
    $('tabHistory').classList.toggle('on', t === 'history');
    if (t === 'history') { renderHistory(); loadHistory(); }
    else if (data) renderOffice();
  }
  $('tabOffice').addEventListener('click', function () { setTab('office'); });
  $('tabHistory').addEventListener('click', function () { setTab('history'); });
  $('q').addEventListener('input', function () { if (tab === 'office') { if (data) renderOffice(); } else renderHistory(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { if (zoomRef) closeZoom(); else closeDrawer(); } });

  // ===== Vòng làm mới =====
  // Một vòng duy nhất. Mỗi lần hỏi có hạn 8 giây (iPhone khoá màn hình / chuyển app có thể làm lượt hỏi treo mãi → vòng đứt);
  // trang hiện lại / có mạng lại → hỏi ngay; canh gác 4 giây phòng vòng bị đứt.
  var tickBusy = false, tickTimer = null, lastTick = 0;
  function schedule(ms) { clearTimeout(tickTimer); tickTimer = setTimeout(tick, ms); }
  function wake() { if (!document.hidden && !tickBusy) schedule(0); }
  ['visibilitychange', 'pageshow', 'focus', 'online'].forEach(function (ev) { (ev === 'visibilitychange' ? document : window).addEventListener(ev, wake); });
  setInterval(function () {
    var idle = Date.now() - lastTick;
    if (tickBusy && idle > 12000) tickBusy = false; // lượt hỏi kẹt (trình duyệt không hỗ trợ huỷ): bỏ qua, hỏi lại
    if (!tickBusy && idle > 4000) schedule(0);
  }, 4000);
  window.hubRefresh = function () { setTimeout(function () { if (!tickBusy) schedule(0); }, 700); };
  function tick() {
    if (tickBusy) return;
    tickBusy = true; lastTick = Date.now();
    var ctl = window.AbortController ? new AbortController() : null;
    var to = ctl ? setTimeout(function () { ctl.abort(); }, 8000) : null;
    fetch('/api/office', { cache: 'no-store', credentials: 'same-origin', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
      .then(function (txt) {
        var st = $('status'); st.className = 'ok'; st.textContent = '●'; st.title = 'Cập nhật lúc ' + new Date().toLocaleTimeString('vi-VN');
        var next = JSON.parse(txt);
        var ev = check(next);
        data = next;
        renderHeader();
        if (tab === 'office' && !pointerHeld) renderOffice();
        renderTicker(false);
        renderDrawer(false);
        handleEvents(ev);
      })
      .catch(function (e) { var st = $('status'); st.className = 'err'; st.textContent = 'mất kết nối'; if (window.console) console.error(e); })
      .then(function () { clearTimeout(to); tickBusy = false; lastTick = Date.now(); schedule(REFRESH_MS); });
  }
  function loadHistory() {
    fetch('/api/history', { cache: 'no-store' }).then(function (r) { return r.json(); })
      .then(function (d) { history = d.history; if (tab === 'history') renderHistory(); }).catch(function () {});
  }
  setInterval(function () { if (tab === 'history') loadHistory(); }, HISTORY_MS);
  if (location.hash === '#history') setTab('history');
  window.addEventListener('hashchange', function () { setTab(location.hash === '#history' ? 'history' : 'office'); });
  tick();
})();
