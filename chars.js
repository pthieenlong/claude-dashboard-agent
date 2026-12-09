/*
 * Nhân vật pixel tự vẽ (không dùng hình ngoài, không chép hình của Agent Standup).
 * Vẽ trên lưới điểm ảnh rồi xuất thành path SVG (crispEdges) hoặc ảnh PNG data URI (nền tường / sàn).
 * Chars.staff(key)  → nhân viên ngồi bàn: { svg, setMood(mood) } — cũng dùng cho agent con (vẽ nhỏ, bàn sau)
 * Chars.boss()      → Sếp Trâu (đại diện người dùng), đứng
 * Chars.head(key)   → ảnh đầu nhỏ cho danh sách
 * Chars.cat()       → mèo văn phòng;  Chars.prop(kind) → đồ đạc;  Chars.wall(period), Chars.floor() → ảnh nền
 * Mọi phần biểu cảm vẽ sẵn, setMood chỉ bật / tắt nhóm nên không vẽ lại.
 *
 * Toạ độ: hình học (ell / poly / seg / rect) viết theo "đơn vị" của lưới 40 × 57, khi vẽ nhân K = 2
 * → lưới thật 80 × 114 (Sếp 80 × 144). Hình in bằng ký tự (mắt, miệng…) và px() viết thẳng theo điểm ảnh thật.
 */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var DARK = '#2a2233', MOUTH = '#5a2733', TONGUE = '#ff8fa0', OL = '#1f1828';
  var K = 2, CW = 80, CH = 114, BH = 144;

  function E(tag, a, p) { var e = document.createElementNS(NS, tag); if (a) for (var k in a) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; }
  function G(p, cls) { return E('g', cls ? { 'class': cls } : null, p); }
  function rgb(c) { return [1, 3, 5].map(function (i) { return parseInt(c.substr(i, 2), 16); }); }
  // k < 1: tối đi; k > 1: pha trắng
  function mix(c, k) { return '#' + rgb(c).map(function (v) { v = k <= 1 ? v * k : v + (255 - v) * (k - 1); return ('0' + Math.round(Math.max(0, Math.min(255, v))).toString(16)).slice(-2); }).join(''); }

  // ===== Danh sách loài (7 loài) =====
  var SPECIES = [
    { key: 'meo', nick: 'Mèo Code', fur: '#a3a3b3', fur2: '#efedf4', ear: 'cat', mark: '#77778c', jacket: '#3b3f5c', tie: '#5b8def', glasses: true, muzzle: true, nose: '#e07a92', whisk: '#e6e4ec' },
    { key: 'bo', nick: 'Bò Sữa Cày Cuốc', fur: '#f4f1ec', fur2: '#f3b5c0', ear: 'cow', patch: '#2e2a33', jacket: '#3a5a8a', tie: '#e8b23a', snout: true, nostril: '#c9707f' },
    { key: 'ham', nick: 'Hamster Vận Hành', fur: '#e9b37b', fur2: '#fff2de', ear: 'round', earIn: '#f6b9a6', shirt: '#e8f0ff', tie: '#2f8f6e', cheeks: true, muzzle: true, nose: '#d0708a' },
    { key: 'luoi', nick: 'Lười Siêu Cấp', fur: '#a08263', fur2: '#ead9bb', jacket: '#4a5a7a', tie: '#d9577a', sloth: true },
    { key: 'cuu', nick: 'Cừu Đếm Bug', fur: '#f3dfca', fur2: '#fff6ea', wool: '#f7f3ea', ear: 'sheep', jacket: '#5a4a7a', tie: '#e8a33a', sheep: true },
    { key: 'ran', nick: 'Rắn Văn Phòng', fur: '#6cbf5f', fur2: '#cdeda2', mark: '#4a9445', jacket: '#2f4a3a', tie: '#e5484d', snake: true },
    { key: 'ma', nick: 'Ma Bánh Bao', fur: '#f7f5ff', fur2: '#ffffff', shirt: '#f7f5ff', tie: '#ff8fab', ghost: true },
  ];
  // Sếp = Rồng (đại diện người dùng)
  var BOSS = { key: 'rong', nick: 'Sếp Rồng', fur: '#6fd0a0', fur2: '#fff0c2', ear: 'dragon', jacket: '#2a2540', tie: '#e5484d', muzzle: true, nose: '#2f7a55', dragon: true, gold: '#ffd66b', spike: '#ff9f87', wing: '#ffc9b5' };
  var BYKEY = {}; SPECIES.forEach(function (s) { BYKEY[s.key] = s; }); BYKEY.rong = BOSS;

  // tư thế tay: [tay trái, tay phải] (vai → khuỷu → bàn tay), toạ độ gốc 120 × 172, đổi bằng pq()
  var POSES = {
    type: [[[38, 100], [30, 114], [40, 120]], [[82, 100], [90, 114], [80, 120]]],
    up: [[[38, 100], [24, 86], [20, 62]], [[82, 100], [96, 86], [100, 62]]],
    head: [[[38, 100], [16, 88], [23, 58]], [[82, 100], [104, 88], [97, 58]]],
    sign: [[[38, 100], [30, 114], [40, 120]], [[82, 100], [100, 90], [103, 64]]],
    mug: [[[38, 100], [28, 112], [36, 104]], [[82, 100], [90, 114], [80, 120]]],
    point: [[[38, 100], [30, 114], [40, 120]], [[82, 100], [100, 100], [115, 92]]],
    sleep: [[[38, 100], [32, 114], [58, 118]], [[82, 100], [88, 114], [62, 118]]],
    chin: [[[38, 100], [30, 114], [40, 120]], [[82, 100], [86, 112], [70, 90]]],
    cross: [[[38, 100], [32, 116], [72, 112]], [[82, 100], [88, 116], [48, 109]]],
    thumb: [[[38, 100], [32, 116], [72, 112]], [[82, 100], [100, 92], [100, 68]]],
  };
  function pq(a) { return [a[0] / 3, (a[1] + 26) / 3]; }

  // Cấu hình biểu cảm: mắt, miệng, tay, phụ kiện, tư thế
  var MOODS = {
    focus: { eyes: 'open', mouth: 'flat', arms: 'type', acc: ['glasses'] },
    think: { eyes: 'think', mouth: 'o', arms: 'chin' },
    determined: { eyes: 'open', brow: 1, mouth: 'grit', arms: 'type', acc: ['band'], fx: ['bigdrop'] },
    bug: { eyes: 'panic', mouth: 'shout', arms: 'head', fx: ['tears'] },
    tired: { eyes: 'tired', mouth: 'wavy', arms: 'type', pose: 'slump', fx: ['bigdrop'] },
    overload: { eyes: 'closed', mouth: 'o', arms: 'type', pose: 'slump', fx: ['soul'] },
    delegate: { eyes: 'open', mouth: 'grin', arms: 'point' },
    refresh: { eyes: 'happy', mouth: 'grin', arms: 'up' },
    ask: { eyes: 'wide', mouth: 'o', arms: 'sign', pose: 'stand', fx: ['bigdrop'] },
    celebrate: { eyes: 'happy', mouth: 'grin', arms: 'up', pose: 'hop' },
    relax: { eyes: 'happy', mouth: 'smile', arms: 'mug', pose: 'lean' },
    sleep: { eyes: 'closed', mouth: 'smile', arms: 'sleep', pose: 'down' },
    yawn: { eyes: 'tired', mouth: 'shout', arms: 'up' },
    wake: { eyes: 'happy', mouth: 'o', arms: 'up' },
    // Sếp (người dùng): luôn khoanh tay, mắt long lanh, miệng chữ w
    boss: { eyes: 'cute', mouth: 'cat', arms: 'cross' },
  };
  function show(g, on) { if (g) g.style.display = on ? '' : 'none'; }
  function makeSetter(svg, parts, s) {
    return function (mood) {
      var m = MOODS[mood] || MOODS.focus;
      Object.keys(parts.eyes).forEach(function (k) { show(parts.eyes[k], k === m.eyes); });
      Object.keys(parts.mouth).forEach(function (k) { show(parts.mouth[k], k === m.mouth); });
      Object.keys(parts.arms).forEach(function (k) { show(parts.arms[k], k === m.arms); });
      var acc = m.acc || [];
      var shades = acc.indexOf('shades') >= 0;
      show(parts.acc.shades, shades);
      show(parts.acc.glasses, !shades && (s.glasses || acc.indexOf('glasses') >= 0) && m.eyes !== 'panic');
      show(parts.acc.band, acc.indexOf('band') >= 0);
      show(parts.brow, !!m.brow);
      var fx = m.fx || [];
      Object.keys(parts.extra).forEach(function (k) { show(parts.extra[k], fx.indexOf(k) >= 0); });
      svg.setAttribute('class', 'chr px sp-' + s.key + ' mood-' + mood + (m.pose ? ' pose-' + m.pose : ''));
    };
  }

  // ======================================================================
  // ===== Lưới điểm ảnh =====
  // ======================================================================
  function Px(w, h, k) { this.w = w; this.h = h; this.k = k || 1; this.c = []; }
  Px.prototype.set = function (x, y, v) { if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.c[y * this.w + x] = v; return this; };
  Px.prototype.at = function (x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.c[y * this.w + x] : undefined; };
  Px.prototype.clear = function (x, y) { if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.c[y * this.w + x] = undefined; return this; };
  // tô mọi điểm ảnh có tâm thoả test (toạ độ thật); only: chỉ tô lên điểm đang có đúng màu này
  Px.prototype.fill = function (test, v, only) {
    for (var y = 0; y < this.h; y++) for (var x = 0; x < this.w; x++) if (test(x + .5, y + .5) && (!only || this.c[y * this.w + x] === only)) this.c[y * this.w + x] = v;
    return this;
  };
  // các hàm hình học: toạ độ theo đơn vị, nhân k khi vẽ
  Px.prototype.ell = function (cx, cy, rx, ry, v, only) { var k = this.k; return this.fill(function (x, y) { var a = (x / k - cx) / rx, b = (y / k - cy) / ry; return a * a + b * b <= 1; }, v, only); };
  Px.prototype.rect = function (x, y, w, h, v) { var k = this.k; return this.px(Math.round(x * k), Math.round(y * k), Math.round((x + w) * k) - Math.round(x * k), Math.round((y + h) * k) - Math.round(y * k), v); };
  Px.prototype.poly = function (P, v, only) {
    var k = this.k;
    return this.fill(function (x, y) { x /= k; y /= k; var ins = false; for (var i = 0, j = P.length - 1; i < P.length; j = i++) { var a = P[i], b = P[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) ins = !ins; } return ins; }, v, only);
  };
  Px.prototype.seg = function (P, wd, v, only) {
    var k = this.k, r2 = wd * wd / 4;
    return this.fill(function (x, y) {
      x /= k; y /= k;
      for (var i = 0; i + 1 < P.length; i++) { var a = P[i], b = P[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L)) : 0, ex = a[0] + t * dx - x, ey = a[1] + t * dy - y; if (ex * ex + ey * ey <= r2) return true; }
      return false;
    }, v, only);
  };
  // các hàm theo điểm ảnh thật
  Px.prototype.px = function (x, y, w, h, v) { for (var j = y; j < y + h; j++) for (var i = x; i < x + w; i++) this.set(i, j, v); return this; };
  // in hình bằng chuỗi ký tự: '.' = trong suốt, ký tự khác tra màu trong pal
  Px.prototype.stamp = function (x, y, rows, pal) { var self = this; rows.forEach(function (r, j) { for (var i = 0; i < r.length; i++) if (r[i] !== '.') self.set(x + i, y + j, pal[r[i]]); }); return this; };
  // đối xứng: fn vẽ nửa phải lên lưới tạm, chép cả bản lật sang trái
  Px.prototype.sym = function (fn) {
    var t = new Px(this.w, this.h, this.k); fn(t);
    for (var i = 0; i < t.c.length; i++) if (t.c[i] !== undefined) { var x = i % this.w, y = (i / this.w) | 0; this.set(x, y, t.c[i]); this.set(this.w - 1 - x, y, t.c[i]); }
    return this;
  };
  // viền 1 điểm ảnh quanh mọi phần đã vẽ (4 hướng, không lấy góc → viền gọn kiểu pixel)
  Px.prototype.outline = function (v) {
    var add = [], self = this;
    for (var y = 0; y < this.h; y++) for (var x = 0; x < this.w; x++) if (this.at(x, y) === undefined && (this.at(x - 1, y) || this.at(x + 1, y) || this.at(x, y - 1) || this.at(x, y + 1))) add.push([x, y]);
    add.forEach(function (p) { self.set(p[0], p[1], v || OL); });
    return this;
  };
  // xuất SVG: gộp các đoạn liền nhau cùng màu trên một hàng, mỗi màu một path
  Px.prototype.draw = function (p, cls) {
    var g = G(p, cls), by = {}, keys = [];
    for (var y = 0; y < this.h; y++) for (var x = 0; x < this.w;) {
      var v = this.c[y * this.w + x]; if (v === undefined) { x++; continue; }
      var s = x; while (x < this.w && this.c[y * this.w + x] === v) x++;
      if (!by[v]) { by[v] = []; keys.push(v); }
      by[v].push('M' + s + ' ' + y + 'h' + (x - s) + 'v1h' + (s - x) + 'z');
    }
    keys.forEach(function (v) { E('path', { d: by[v].join(''), fill: v }, g); });
    return g;
  };
  // xuất ảnh PNG (data URI) cho nền
  Px.prototype.url = function () {
    var cv = document.createElement('canvas'); cv.width = this.w; cv.height = this.h;
    var cx = cv.getContext('2d');
    for (var y = 0; y < this.h; y++) for (var x = 0; x < this.w; x++) { var v = this.c[y * this.w + x]; if (v !== undefined) { cx.fillStyle = v; cx.fillRect(x, y, 1, 1); } }
    return 'url("' + cv.toDataURL('image/png') + '")';
  };

  // bảng màu cho hình in bằng ký tự
  var PD = { D: DARK, W: '#ffffff', M: MOUTH, T: TONGUE, P: '#8a6aa0', B: '#5aa6e0', L: '#bfe6ff', S: '#f0f4ff', N: '#c9d2ee', O: '#ff8a1f', R: '#e5484d', r: '#b8323a', C: '#7a4a2a', K: '#17131f', g: '#6a6680' };
  function stampG(p, cls, list, pal) { var t = new Px(CW, BH); list.forEach(function (a) { t.stamp(a[0], a[1], a[2], pal || PD); }); return t.draw(p, cls); }
  // hai mắt giống nhau; mép phải mắt trái ở cột 29, mắt phải đối xứng qua giữa (39 | 40)
  function twin(rows, y) { var w = rows[0].length, x0 = 30 - w; return [[x0, y, rows], [CW - 1 - (x0 + w - 1), y, rows]]; }
  // hai mắt lật gương (vd > <)
  function mirr(rows, y) { var w = rows[0].length, x0 = 30 - w; return [[x0, y, rows], [CW - 1 - (x0 + w - 1), y, rows.map(function (r) { return r.split('').reverse().join(''); })]]; }
  function mid(rows, y) { return [[CW / 2 - rows[0].length / 2, y, rows]]; }

  // ======================================================================
  // ===== Đầu =====
  // ======================================================================
  // tai / sừng: vẽ nửa phải, sym lật sang trái
  var PXEAR = {
    cat: function (t, s) { t.poly([[24, 21], [31.5, 10], [34, 24]], s.fur); t.poly([[26.5, 19.5], [31, 13.5], [32.3, 21.5]], '#f3a9b9'); },
    round: function (t, s) { t.ell(30, 17.5, 4.2, 4.2, s.fur); t.ell(30, 17.8, 2.3, 2.3, s.earIn || '#f3b6a6'); },
    cow: function (t, s) {
      t.poly([[26.5, 18.5], [29, 13.2], [31, 13.6], [30.4, 19]], '#efe2c4'); // sừng nhú
      t.ell(34.8, 24.6, 4.4, 2.2, s.fur); t.ell(35.2, 24.7, 2.8, 1.1, '#f3b5c0');
    },
    sheep: function (t, s) { t.poly([[28.5, 24.6], [35.8, 26.2], [35.2, 29.6], [29, 28.2]], mix(s.fur, .9)); t.poly([[30, 25.8], [34.6, 26.9], [34.3, 28.5], [30.4, 27.4]], '#f0b8b8'); },
    horn: function (t, s) {
      t.poly([[21, 20.5], [27, 22], [32, 20.5], [35.5, 16.5], [37.3, 11], [37.5, 6.5], [35.6, 7.2], [34.2, 12.5], [31.5, 15.5], [26, 16.2], [22, 15.5]], '#f1e6cf');
      t.seg([[28.5, 19.4], [32.5, 17.6], [35.2, 13]], .7, '#d6c49d');
      t.ell(34.6, 25.5, 3.8, 1.9, s.fur); t.ell(35, 25.6, 2.2, .9, mix(s.fur, 1.3)); // tai trâu chìa ngang
    },
    dragon: function (t, s) {
      t.poly([[25.5, 19.5], [28.8, 18.8], [31.4, 14.6], [31.8, 10.8], [29.8, 11.8], [27.8, 15], [25.5, 16.2]], s.gold); // sừng ngắn, tròn
      t.ell(30.8, 11.6, 1.1, 1.1, s.gold);
      t.poly([[32, 23], [37, 20.4], [36.2, 23.8], [37, 26.6], [32.5, 26.6]], mix(s.fur, .82)); // vây tai nhỏ
      t.seg([[33.2, 24.6], [36.2, 22.4]], .5, mix(s.fur, .68));
    },
  };
  function shadedEll(t, cx, cy, rx, ry, col) { t.ell(cx + .4, cy + .6, rx, ry, mix(col, .84)); t.ell(cx, cy, rx - .45, ry - .55, col); }

  // lớp nền của đầu: tai, mặt, hoa văn, mõm, mũi (đã có viền)
  function pxHead(s) {
    var t = new Px(CW, CH, K), hi = mix(s.fur, 1.3);
    if (s.sheep) {
      var W = s.wool, puffs = [[20, 16.6, 5], [14, 18, 4.6], [26, 18, 4.6], [9.5, 22, 4.2], [30.5, 22, 4.2], [7.6, 28, 3.8], [32.4, 28, 3.8], [9.2, 33.4, 3.2], [30.8, 33.4, 3.2]];
      puffs.forEach(function (p) { t.ell(p[0] + .45, p[1] + .55, p[2], p[2], mix(W, .86)); });
      puffs.forEach(function (p) { t.ell(p[0], p[1], p[2] - .45, p[2] - .45, W); });
      t.sym(function (u) { PXEAR.sheep(u, s); });
      t.ell(20, 28.8, 10.8, 10.1, mix(s.fur, .86)); t.ell(19.8, 28.3, 10.3, 9.5, s.fur);
      [[15.5, 20.2, 3.3], [20, 19.3, 3.7], [24.5, 20.2, 3.3]].forEach(function (p) { t.ell(p[0] + .35, p[1] + .5, p[2], p[2], mix(W, .86)); t.ell(p[0], p[1], p[2] - .4, p[2] - .4, W); });
      t.px(30, 30, 4, 1, '#ffffff'); t.px(37, 31, 3, 1, '#ffffff'); // ánh len
    } else {
      if (PXEAR[s.ear]) t.sym(function (u) { PXEAR[s.ear](u, s); });
      var rx = s.snake ? 14 : 13.2, ry = s.snake ? 10.6 : 11.2;
      t.ell(20, 27.6, rx, ry, mix(s.fur, .82)); // bóng dưới / phải
      t.ell(19.7, 27, rx - .55, ry - .75, s.fur);
      t.px(23, 39, 7, 1, hi); t.px(21, 40, 3, 1, hi); t.px(20, 41, 2, 3, hi); // ánh sáng góc trái trên
    }
    // hoa văn riêng từng loài
    if (s.key === 'meo') { t.px(39, 34, 2, 6, s.mark); t.sym(function (u) { u.px(33, 36, 2, 4, s.mark); u.px(66, 50, 1, 3, s.mark); }); }
    if (s.patch) { t.ell(27.5, 21.5, 5.6, 4.4, s.patch, s.fur); t.ell(11, 31.5, 3.2, 2.8, s.patch, s.fur); t.ell(5.2, 24.6, 4.6, 2.4, s.patch, s.fur); }
    if (s.tuft) t.sym(function (u) { u.poly([[17, 17.5], [18.6, 13.2], [20.2, 16.8]], s.tuft); });
    if (s.ghost) { // núm bánh bao trên đỉnh đầu + nếp gấp
      t.ell(20.3, 16.9, 2.6, 1.9, mix(s.fur, .84)); t.ell(20, 16.5, 2.2, 1.5, s.fur);
      [[[20, 17.6], [15.5, 20.2]], [[20, 17.6], [24.5, 20.2]], [[20, 17.8], [18.2, 21]], [[20, 17.8], [21.8, 21]]].forEach(function (P) { t.seg(P, .45, mix(s.fur, .86)); });
    }
    if (s.dragon) {
      t.poly([[18.4, 17], [20, 13.4], [21.6, 17]], s.spike); t.ell(20, 14.4, .9, .9, s.spike); // gai tròn đỉnh đầu
      t.sym(function (u) { u.poly([[14.2, 19], [15.4, 15.8], [17, 17.8]], s.spike); });
    }
    if (s.sloth) {
      t.ell(20, 29.4, 10.6, 8.2, s.fur2);
      t.sym(function (u) { u.poly([[23.3, 26], [28.6, 25.4], [31.4, 29.6], [27.6, 31.6], [23.4, 29.2]], '#6e5034'); });
      t.poly([[14.5, 18.5], [16.5, 14], [18.5, 17], [20.5, 13.2], [22.5, 17], [24.5, 14.5], [25.5, 19]], mix(s.fur, .78));
    }
    if (s.snake) {
      [[14, 20, 1.8], [24.5, 19, 2.2], [30.5, 24.5, 1.5], [9, 24, 1.4], [19.5, 22.6, 1.2], [29, 31, 1.2]].forEach(function (c) { t.ell(c[0], c[1], c[2], c[2], s.mark, s.fur); });
      t.ell(20, 33.6, 10.5, 4.4, s.fur2, s.fur);
    }
    if (s.cheeks) t.sym(function (u) { shadedEll(u, 28.4, 31, 4.3, 3.4, s.fur2); });
    if (s.muzzle) t.ell(20, 32.2, 5.4, 3.5, s.fur2);
    if (s.sheep) t.ell(20, 32.6, 4.6, 3, s.fur2);
    if (s.snout) { t.ell(20, 33.6, 7.4, 4.7, mix(s.fur2, .86)); t.ell(20, 33.2, 7, 4.2, s.fur2); t.px(30, 62, 5, 1, mix(s.fur2, 1.25)); }
    if (!s.sloth) t.sym(function (u) { u.px(18, 62, 4, 2, '#ff9fb0'); }); // má hồng
    // mũi
    if (s.snout) t.sym(function (u) { u.stamp(31, 65, ['.NN', 'NNN', 'NN.'], { N: s.nostril }); });
    if (s.dragon) t.sym(function (u) { u.px(15, 62, 7, 3, '#ffa9bb'); u.px(16, 62, 1, 1, '#ffd0da'); }); // má hồng to
    else if (s.sloth) t.stamp(36, 59, ['.NNNNNN.', 'NNNNNNNN', '.NNNNNN.'], { N: '#3a2a20' });
    else if (s.snake) t.sym(function (u) { u.px(36, 60, 2, 1, '#2d5a2a'); });
    else if (s.ghost) { /* ma không có mũi */ }
    else if (s.sheep) t.stamp(37, 61, ['NNNNNN', '.NNNN.', '..NN..'], { N: '#b5737f' });
    else t.stamp(37, 59, ['NNNNNN', '.NNNN.', '..NN..'], { N: s.nose || '#c46a80' });
    if (s.whisk) t.sym(function (u) { u.stamp(53, 61, ['......WW', '..WWWW..', 'WW......', '........', 'WWWWWWWW'], { W: s.whisk }); });
    return t.outline();
  }

  function pxHeadParts(p, s, parts) {
    var head = G(p, 'head');
    pxHead(s).draw(head);
    var my = s.snout ? 71 : s.sheep ? 66 : 64;
    var eyes = {};
    eyes.open = stampG(head, 'eyes e-open', twin(['.DD.', 'DWDD', 'DWDD', 'DDDD', 'DDDD', '.DD.'], 53));
    eyes.think = stampG(head, 'eyes e-think', twin(['.DD.', 'DDWD', 'DDWD', 'DDDD', 'DDDD', '.DD.'], 51));
    eyes.look = G(head, 'eyes e-look'); stampG(eyes.look, 'pupil', twin(['.DD.', 'DDDD', 'DDDD', '.DD.'], 55));
    eyes.happy = stampG(head, 'eyes e-happy', twin(['..DD..', '.D..D.', 'D....D'], 54));
    eyes.closed = stampG(head, 'eyes e-closed', twin(['D....D', '.D..D.', '..DD..'], 56));
    eyes.tired = stampG(head, 'eyes e-tired', twin(['DDDDDD', '.DDDD.', '.DWDD.', '..DD..', '......', '.PPPP.'], 54));
    eyes.panic = stampG(head, 'eyes e-panic', mirr(['DD...', '..DD.', '....D', '..DD.', 'DD...'], 53));
    eyes.cute = stampG(head, 'eyes e-cute', twin(['.DDDD.', 'DWWDDD', 'DWWDDD', 'DDDDDD', 'DDDDWD', 'DDDDDD', '.DDDD.'], 52));
    eyes.wide = stampG(head, 'eyes e-wide', twin(['.DDDD.', 'DWWWWD', 'DWDDWD', 'DWDDWD', 'DWWWWD', '.DDDD.'], 52));
    var brow = stampG(head, 'brow', mirr(['DD.....', '.DDD...', '...DDD.', '.....DD'], 45));
    var mouth = {};
    mouth.smile = stampG(head, null, mid(['D....D', '.DDDD.'], my));
    mouth.flat = stampG(head, null, mid(['DDDDDD'], my + 1));
    mouth.o = stampG(head, null, mid(['.DD.', 'DMMD', 'DMMD', '.DD.'], my));
    mouth.grin = stampG(head, null, mid(['DDDDDDDD', 'DMMMMMMD', 'DMMMMMMD', '.DMTTMD.', '..DDDD..'], my));
    mouth.cat = stampG(head, null, mid(['D..DD..D', '.DD..DD.'], my));
    mouth.wavy =stampG(head, null, mid(['.DD..DD.', 'D..DD..D'], my));
    mouth.shout = stampG(head, null, mid(['..DDDD..', '.DMMMMD.', 'DMMMMMMD', 'DMMTTMMD', '.DMTTMD.', '..DDDD..'], my));
    mouth.grit = stampG(head, null, mid(['DDDDDDDDDD', 'DWWDWWDWWD', 'DWWDWWDWWD', 'DDDDDDDDDD'], my));
    if (s.snake) stampG(head, 'tongue', mid(['.RR.', '.RR.', '.RR.', 'R..R'], my + 3));
    // phụ kiện
    var acc = {};
    var gl = new Px(CW, CH);
    gl.sym(function (u) {
      u.px(22, 50, 12, 12, DARK); u.px(23, 51, 10, 10, 'rgba(190,225,255,.28)');
      u.clear(22, 50); u.clear(33, 50); u.clear(22, 61); u.clear(33, 61);
      u.px(34, 53, 6, 1, DARK); u.px(14, 52, 8, 1, DARK);
    });
    acc.glasses = gl.draw(head, 'acc-glasses');
    stampG(acc.glasses, 'glint', [[24, 52, ['WW', 'W.']], [48, 52, ['WW', 'W.']]]);
    var bd = new Px(CW, CH);
    bd.fill(function (x, y) { var a = (x - 40) / 27.8, b = (y - 55.2) / 23.8; return y > 40 && y < 44 && a * a + b * b <= 1; }, '#e5484d');
    bd.px(38, 40, 4, 4, '#ffffff');
    acc.band = bd.draw(head, 'acc-band');
    stampG(acc.band, 'knot', [[66, 38, ['RRR.....', 'RRRRRR..', '.RRRRRRR', '..rrrrrr', '...rr.rr', '....r..r']]]);
    var sh = new Px(CW, CH);
    sh.sym(function (u) { u.px(22, 52, 12, 6, '#17131f'); u.clear(22, 57); u.clear(33, 57); u.px(34, 52, 6, 1, '#17131f'); u.px(14, 52, 8, 1, '#17131f'); });
    sh.px(24, 53, 3, 1, '#6a6680'); sh.px(24, 54, 1, 1, '#6a6680'); sh.px(48, 53, 3, 1, '#6a6680'); sh.px(48, 54, 1, 1, '#6a6680');
    acc.shades = sh.draw(head, 'acc-shades');
    // hiệu ứng hài
    var extra = {};
    extra.bigdrop = stampG(head, 'x-bigdrop', [[64, 20, ['...BB...', '...BB...', '..BLLB..', '.BLLLLB.', 'BLLLLLLB', 'BLWLLLLB', 'BLWLLLLB', '.BLLLLB.', '..BBBB..']]]);
    var tr = []; for (var i = 0; i < 16; i++) tr.push(['LLBL', 'LLLL', 'LBLL', 'LLLL'][i % 4]);
    extra.tears = stampG(head, 'x-tears', twin(tr, 59));
    extra.soul = stampG(head, 'x-soul', [[34, 42, ['...NNNNNN...', '..NSSSSSSN..', '.NSSSSSSSSN.', 'NSSDSSSSDSSN', 'NSSDSSSSDSSN', 'NSSSSSSSSSSN', 'NSSSSDDSSSSN', 'NSSSSSSSSSSN', 'NSSNSSSSNSSN', '.NN.NSSN.NN.', '.....NN.....']]]);
    // ánh màn hình hắt lên mặt
    new Px(CW, CH, K).ell(20, 27.6, s.snake ? 14 : 13.2, 11.2, '#7cc0ff').draw(head, 'glow');
    parts.head = head; parts.eyes = eyes; parts.mouth = mouth; parts.acc = acc; parts.brow = brow; parts.extra = extra;
    return head;
  }

  // ===== Thân =====
  function pxBody(p, s) {
    var t = new Px(CW, BH, K), shirt = s.shirt || '#eef1f7';
    if (s.ghost) { // thân ma tròn, nơ hồng
      t.ell(20.4, 47.9, 10, 8.6, mix(s.fur, .84)); t.ell(20, 47.4, 9.5, 8.1, s.fur); // gọn trong khung, không lòi dưới bàn
      t.stamp(34, 79, ['TT....TT', 'TTTTTTTT', 'TTTWWTTT', 'TTTTTTTT', 'TT....TT'], { T: s.tie, W: mix(s.tie, 1.4) });
      return t.outline().draw(p, 'body');
    }
    t.poly([[10.6, 56.5], [11.4, 43], [13, 39.6], [20, 38.6], [27, 39.6], [28.6, 43], [29.4, 56.5]], shirt); // đáy thân khuất sau bàn
    if (s.jacket) t.sym(function (u) { u.poly([[29.4, 56.5], [28.6, 43], [27, 39.6], [22.2, 38.6], [20.3, 46], [19.7, 56.5]], s.jacket); u.rect(28, 42, .5, 14.5, mix(s.jacket, .8)); u.seg([[22.2, 39], [20.9, 45.5]], .5, mix(s.jacket, 1.3)); });
    else t.sym(function (u) { u.rect(28, 42, .5, 14.5, mix(shirt, .85)); });
    t.sym(function (u) { u.poly([[20, 39.2], [23.3, 38.4], [22.4, 41.8]], '#ffffff'); });
    t.px(38, 78, 4, 2, mix(s.tie, .72)); t.px(38, 80, 4, 5, s.tie); t.px(37, 85, 6, 8, s.tie); t.px(38, 93, 4, 1, s.tie); t.px(39, 94, 2, 1, s.tie);
    t.px(38, 82, 1, 1, mix(s.tie, 1.35)); t.px(39, 87, 2, 1, mix(s.tie, .8)); t.px(39, 90, 2, 1, mix(s.tie, .8));
    return t.outline().draw(p, 'body');
  }
  // ===== Tay =====
  function pxArms(p, s) {
    // tay áo vest sáng hơn thân một chút để tay khoanh / ôm đầu không chìm vào áo
    var arms = {}, sleeve = s.jacket ? mix(s.jacket, 1.18) : s.shirt || '#eef1f7', paw = s.fur;
    Object.keys(POSES).forEach(function (k) {
      var g = G(p, 'arms a-' + k);
      POSES[k].forEach(function (pts, side) {
        var q = pts.map(pq), t = new Px(CW, CH, K);
        t.seg(q, 3.6, sleeve);
        t.seg([q[0], q[1]], 1, mix(sleeve, s.jacket ? 1.12 : .94)); // nếp tay áo
        if (s.jacket && k !== 'cross') { var c = [q[1][0] + (q[2][0] - q[1][0]) * .74, q[1][1] + (q[2][1] - q[1][1]) * .74]; t.ell(c[0], c[1], 1.95, 1.95, '#eef1f7'); }
        t.ell(q[2][0], q[2][1], 2.1, 2.1, paw);
        t.outline().draw(g, 'arm ' + (side ? 'ar' : 'al'));
      });
      if (k === 'sign') {
        var sg = new Px(CW, CH, K);
        sg.rect(33, 21, 1, 9, '#8a6a4a'); sg.rect(28, 12, 11, 9, '#fff8e8'); sg.px(56, 40, 22, 1, '#e6dcc4'); sg.outline();
        sg.stamp(63, 27, ['.OOOO.', 'OO..OO', '....OO', '...OO.', '..OO..', '..OO..', '......', '..OO..'], PD);
        sg.draw(g, 'sign');
      }
      if (k === 'mug') new Px(CW, CH).stamp(16, 76, ['.CCCCCC.....', 'WWWWWWWW....', 'WWWWWWWWWW..', 'WWWWWWWW..W.', 'WWWWWWWW..W.', 'WWWWWWWWWW..', 'WWWWWWWW....', '.WWWWWW.....'], PD).outline().draw(g, 'sipper');
      if (k === 'thumb') new Px(CW, CH, K).rect(32, 25, 2, 3, paw).outline().draw(g);
      arms[k] = g;
    });
    return arms;
  }
  // ===== Ghế, bàn =====
  function pxChair(p) {
    var t = new Px(CW, CH, K);
    t.rect(10, 33, 20, 1, '#3b3552'); t.rect(9, 34, 22, 19, '#3b3552'); t.rect(10, 34, 20, 2, '#4d4669');
    t.px(20, 72, 1, 30, '#332e48'); t.px(59, 72, 1, 30, '#332e48');
    return t.outline().draw(p, 'chair');
  }
  function pxDesk(p) {
    var g = G(p, 'desk'), t = new Px(CW, CH, K);
    t.rect(0, 49, 40, 2, '#b98252'); t.px(0, 98, 80, 1, '#d39a66'); t.rect(0, 51, 40, 1, '#5a3820');
    [[6, 99, 9], [30, 100, 14], [55, 99, 11], [70, 100, 6]].forEach(function (a) { t.px(a[0], a[1], a[2], 1, '#a87446'); }); // vân gỗ
    t.rect(1, 52, 38, 5, '#8a5a36'); t.px(2, 104, 1, 10, '#6e4529'); t.px(77, 104, 1, 10, '#6e4529');
    t.px(8, 106, 64, 1, '#74482a'); t.px(8, 106, 1, 6, '#74482a'); t.px(71, 106, 1, 6, '#74482a'); t.px(39, 106, 2, 6, '#74482a');
    t.px(20, 108, 6, 2, '#e0b070'); t.px(54, 108, 6, 2, '#e0b070');
    t.outline().draw(g);
    var pp = new Px(CW, CH);
    for (var i = 0; i < 9; i++) { pp.px(2 + (i % 2) * 2, 80 + i * 2, 16, 1, '#f1eee6'); pp.px(2 + (i % 2) * 2, 81 + i * 2, 16, 1, '#d4cdb8'); }
    pp.px(6, 88, 8, 1, '#9fb7e0'); pp.outline().draw(g, 'papers');
    var lp = new Px(CW, CH, K);
    lp.rect(15, 41, 10, 7, '#cfd5e2'); lp.px(30, 82, 20, 1, '#e4e8f0'); lp.px(30, 82, 1, 13, '#e4e8f0'); lp.px(30, 94, 20, 2, '#9aa2b4'); lp.rect(13, 48, 14, 1, '#aab1c2'); lp.px(26, 97, 28, 1, '#8a92a6');
    lp.stamp(38, 86, ['.WW.', 'WWWW', 'WWWW', '.WW.'], PD);
    lp.outline().draw(g, 'laptop');
    var mg = G(g, 'deskmug');
    new Px(CW, CH).stamp(64, 90, ['WWWWWW..', 'WWWWWWWW', 'WWWWWW.W', 'WWWWWW.W', 'WWWWWWWW', 'WWWWWW..', '.WWWW...'], PD).px(64, 90, 6, 1, '#7a4a2a').outline().draw(mg);
    var st = G(mg, 'steam'), SP = { S: 'rgba(255,255,255,.7)' };
    new Px(CW, CH).stamp(65, 80, ['.S', 'S.', 'S.', '.S', '.S', 'S.'], SP).draw(st);
    new Px(CW, CH).stamp(68, 78, ['S.', '.S', '.S', 'S.', 'S.', '.S'], SP).draw(st);
    return g;
  }

  // nhân viên ngồi bàn (opts.bare: chỉ người, không ghế / bàn)
  function staff(key, opts) {
    var s = BYKEY[key] || SPECIES[0];
    opts = opts || {};
    var svg = E('svg', { viewBox: '0 0 ' + CW + ' ' + CH, 'aria-hidden': 'true' });
    var parts = {};
    if (!opts.bare) pxChair(svg);
    var who = G(svg, 'who');
    pxBody(who, s);
    parts.arms = pxArms(who, s);
    pxHeadParts(who, s, parts);
    // tay "trước mặt" (ôm đầu, chống cằm, giơ tay, giơ bảng) vẽ lại sau đầu
    ['head', 'chin', 'up', 'sign'].forEach(function (k) { who.appendChild(parts.arms[k]); });
    if (!opts.bare) pxDesk(svg);
    var setMood = makeSetter(svg, parts, s);
    setMood('focus');
    return { svg: svg, setMood: setMood, species: s };
  }

  // Sếp Rồng: đứng, khoanh tay, cánh sau lưng
  function boss() {
    var s = BOSS;
    var svg = E('svg', { viewBox: '0 0 ' + CW + ' ' + BH, 'aria-hidden': 'true' });
    var parts = {};
    var who = G(svg, 'who');
    var wg = new Px(CW, BH, K);
    wg.sym(function (u) {
      u.poly([[26, 43], [30.5, 37], [36, 33.6], [37.6, 38.4], [35.4, 40.4], [36.4, 44], [33, 45], [33.2, 48], [28, 48]], s.wing); // cánh nhỏ
      u.seg([[26.5, 43], [30.5, 37], [36, 33.8]], 1.1, s.fur); // xương cánh
      u.seg([[30.5, 37], [35.4, 40.4]], .5, s.fur); u.seg([[29.6, 40], [33, 45]], .5, s.fur);
    });
    wg.outline().draw(who, 'wings');
    var lg = new Px(CW, BH, K);
    lg.sym(function (u) { u.rect(13, 55, 6, 13, '#221d33'); u.rect(12, 67, 7, 2, '#111018'); u.rect(16.5, 66.5, 1.5, .5, '#111018'); });
    lg.px(28, 112, 1, 20, '#2e2844'); lg.px(51, 112, 1, 20, '#2e2844'); lg.px(26, 135, 4, 1, '#3a3450'); lg.px(50, 135, 4, 1, '#3a3450');
    lg.outline().draw(who);
    // đuôi tròn, đầu đuôi hình trái tim
    new Px(CW, BH, K).seg([[27, 56], [32.5, 58], [36, 55], [35.7, 51]], 2.3, s.fur).ell(34.8, 48.2, 1.25, 1.25, s.spike).ell(36.6, 48.2, 1.25, 1.25, s.spike).poly([[33.6, 48.6], [37.8, 48.6], [35.7, 51.4]], s.spike).outline().draw(who, 'tail');
    pxBody(who, s);
    parts.arms = pxArms(who, s);
    pxHeadParts(who, s, parts);
    var setMood = makeSetter(svg, parts, s);
    setMood('boss');
    return { svg: svg, setMood: setMood, species: s };
  }

  // ảnh đầu nhỏ cho danh sách / màn hình / logo
  function head(key) {
    var c = staff(key, { bare: true }), s = c.species;
    c.setMood(s.dragon ? 'boss' : 'focus');
    if (!s.glasses) c.svg.querySelector('.acc-glasses').style.display = 'none';
    c.svg.querySelectorAll('.arms').forEach(function (a) { a.style.display = 'none'; });
    c.svg.querySelector('.glow').remove();
    c.svg.setAttribute('viewBox', s.ear === 'horn' || s.ear === 'dragon' ? '2 8 76 76' : s.sheep || s.snake || s.ear === 'cow' ? '6 13 68 68' : '8 16 64 64');
    c.svg.setAttribute('class', 'hd px');
    return c.svg;
  }

  // ===== Mèo văn phòng (lưới 32 × 20, hiện × 3): đi, liếm lông, ngủ, vờn cuộn len =====
  function cat() {
    var c = '#e9a95c', d = '#c9853a', pink = '#f5a3b5';
    var svg = E('svg', { viewBox: '0 0 32 20', 'class': 'cat px', 'aria-hidden': 'true' });
    function headAt(t, x, y) {
      t.poly([[x - 3.9, y - .5], [x - 3.3, y - 5.6], [x - .6, y - 3]], c); t.poly([[x + .6, y - 3], [x + 3.3, y - 5.6], [x + 3.9, y - .5]], c);
      t.ell(x, y, 4, 3.6, c);
    }
    function face(t, x, y, closed) { // x: tâm đầu (số nguyên)
      if (closed) { t.rect(x - 3, y, 2, 1, DARK); t.rect(x + 1, y, 2, 1, DARK); }
      else { t.rect(x - 2, y - 1, 1, 2, DARK); t.rect(x + 1, y - 1, 1, 2, DARK); }
      t.rect(x - 1, y + 1, 2, 1, pink);
      t.rect(x - 1, y - 4, 1, 1, d); t.rect(x, y - 4, 1, 1, d);
    }
    function leg(p, x, col, cls) { new Px(32, 20).rect(x, 13, 2, 5, col).outline().draw(p, cls); }
    function tail(p, P) { new Px(32, 20).seg(P, 2, c).outline().draw(p, 'cat-tail'); }
    // đi
    var w = G(svg, 'cp cp-walk');
    leg(w, 10, d, 'leg l2'); leg(w, 20, d, 'leg l4');
    tail(w, [[7, 11], [3, 9.5], [3.5, 4.5]]);
    leg(w, 8, c, 'leg l1'); leg(w, 18, c, 'leg l3');
    var wb = new Px(32, 20); wb.ell(14.5, 11.5, 7.5, 3.8, c); wb.rect(11, 8, 1, 2, d); wb.rect(14, 8, 1, 2, d); wb.rect(17, 8, 1, 2, d); headAt(wb, 24, 8.5); wb.outline(); face(wb, 24, 9); wb.draw(w);
    // ngồi liếm lông
    var l = G(svg, 'cp cp-lick');
    tail(l, [[10, 18], [4, 18.5], [4.5, 13]]);
    var lb = new Px(32, 20); lb.ell(13, 14, 5, 5.2, c); lb.rect(14, 15, 2, 4, d); lb.outline(); lb.draw(l);
    var lh = new Px(32, 20); headAt(lh, 15, 7); lh.outline(); face(lh, 15, 7, true); lh.draw(l, 'cat-head cat-lickhead');
    new Px(32, 20).ell(19, 10, 1.4, 2.2, c).outline().draw(l, 'cat-paw');
    new Px(32, 20).rect(17, 9, 1, 1, pink).draw(l, 'cat-tongue');
    // nằm ngủ cuộn tròn
    var sl = G(svg, 'cp cp-sleep');
    var sb = new Px(32, 20); sb.ell(15, 15.3, 8, 3.8, c); sb.seg([[8, 16.5], [9.5, 18.6], [16, 18.6]], 1.8, d); sb.rect(12, 12, 1, 2, d); sb.rect(15, 12, 1, 2, d);
    headAt(sb, 22, 14.5); sb.outline(); face(sb, 22, 15, true); sb.draw(sl, 'cat-breath');
    // vờn cuộn len
    var pl = G(svg, 'cp cp-play');
    leg(pl, 10, d); leg(pl, 18, d);
    tail(pl, [[7, 11], [2.5, 8], [4, 3]]);
    leg(pl, 8, c);
    new Px(32, 20).rect(21, 10, 2, 5, c).outline().draw(pl, 'cat-swipe');
    var pb = new Px(32, 20); pb.ell(14.5, 11.5, 7.5, 3.8, c); pb.rect(11, 8, 1, 2, d); pb.rect(14, 8, 1, 2, d); headAt(pb, 24, 8.5); pb.outline(); face(pb, 24, 9); pb.draw(pl);
    var yn = new Px(32, 20); yn.ell(28.5, 16.5, 2.4, 2.4, '#e5487d'); yn.outline(); yn.rect(27, 15, 2, 1, '#b8325e'); yn.rect(28, 17, 2, 1, '#b8325e'); yn.draw(pl, 'cat-yarn');
    return svg;
  }

  // ===== Đồ đạc văn phòng (tĩnh), lưới × 2 =====
  var PROPS = {
    shelf: [20, 30, function (t) {
      t.rect(0, 0, 20, 30, '#6b4a3a'); t.rect(1, 1, 18, 28, '#3a2a2a');
      var bc = ['#e5484d', '#4f9cf0', '#e8b23a', '#3fbf7f', '#9b6cf0', '#e0734d', '#2fb5b5', '#d9577a'];
      [9, 19].forEach(function (yb, r) {
        for (var x = 4, i = 0; x < 34; i++) {
          var w = 2 + ((i + r) % 3), h = 10 + ((i * 5 + r * 3) % 6), col = bc[(i * 3 + r) % 8];
          if (x + w > 36) break;
          if (i % 5 === 4) { t.poly([[x / 2, yb], [(x + 2) / 2, yb], [(x + 2 + h * .5) / 2, yb - h / 2 + .5], [(x + h * .5) / 2, yb - h / 2]], col); x += 6; continue; } // sách nghiêng
          t.px(x, yb * 2 - h, w, h, col); t.px(x, yb * 2 - h, w, 1, mix(col, 1.35)); t.px(x, yb * 2 - h + 3, w, 1, mix(col, .75));
          x += w + (i % 4 === 3 ? 2 : 0);
        }
      });
      t.rect(2, 23.5, 6, 5, '#d4ccb7'); t.rect(2, 23.5, 6, .5, '#e8e1cf'); t.rect(10, 25, 7, 3.5, '#cfc6af'); t.px(24, 52, 6, 1, '#b8ad92');
      [9, 19, 28].forEach(function (y) { t.rect(1, y, 18, 1, '#8a6248'); t.px(2, y * 2, 36, 1, '#a87a5c'); });
      t.outline();
    }],
    printer: [20, 22, function (t, p) {
      t.rect(3, 14, 14, 8, '#3a3150'); t.rect(4, 16, 12, .5, '#4a4064');
      t.rect(1, 6, 18, 8, '#d9dce6'); t.rect(1, 6, 18, 2, '#eef0f5'); t.rect(5, 2, 10, 4, '#ffffff'); t.px(12, 6, 14, 1, '#cfd3de'); t.rect(4, 11, 12, 1, '#5b5f70');
      t.px(26, 18, 6, 2, '#9aa0b0');
      t.outline();
      p.later = function (svg) { new Px(40, 44, 2).rect(5, 12, 10, 2, '#ffffff').draw(svg, 'paperout'); new Px(40, 44, 2).px(30, 16, 3, 2, '#3fdc8f').draw(svg, 'led'); };
    }],
    cooler: [12, 30, function (t) {
      t.rect(3, 1, 6, 9, '#8ccfff'); t.rect(4, 2, 1, 6, '#c8ecff'); t.rect(4, 0, 4, 1, '#5aa6e0'); t.px(8, 12, 8, 1, '#6fb8f0');
      t.rect(2, 10, 8, 19, '#e6e9f0'); t.rect(8, 10, 2, 19, '#c9cdd8');
      t.rect(3, 13, 2, 1, '#4f9cf0'); t.rect(7, 13, 2, 1, '#e5484d'); t.rect(3, 18, 6, 1, '#9aa0b0');
      t.outline();
    }],
    plant: [14, 24, function (t) {
      t.seg([[7, 15], [7, 2]], 2.6, '#4fc27a'); t.seg([[7, 15], [3, 5]], 2.6, '#3fae6a'); t.seg([[7, 15], [11, 4]], 2.6, '#3fae6a');
      t.seg([[7, 15], [1.5, 10]], 2.2, '#2e8a52'); t.seg([[7, 15], [12.5, 10]], 2.2, '#2e8a52');
      t.seg([[7, 14], [7, 3]], .5, '#7ad89a'); t.seg([[6.5, 14], [3.4, 6]], .5, '#5cc584'); t.seg([[7.5, 14], [10.6, 5]], .5, '#5cc584');
      t.poly([[3, 16], [11, 16], [10, 23], [4, 23]], '#c8693f'); t.rect(2, 15, 10, 2, '#de8455'); t.rect(9, 17, 1, 5, '#a8552f');
      t.outline();
    }],
    cabinet: [13, 28, function (t) {
      t.rect(2, 1, 9, 2, '#e8e1cf'); t.rect(3, 3, 8, 1, '#d4ccb7');
      t.rect(0, 4, 13, 24, '#6b7286');
      [0, 1, 2].forEach(function (i) { t.rect(1, 5 + i * 8, 11, 7, '#7d859b'); t.px(2, 10 + i * 16, 22, 1, '#9199ae'); t.rect(5, 8 + i * 8, 3, 1, '#cfd5e2'); t.px(4, 13 + i * 16, 4, 2, '#e8e1cf'); });
      t.outline();
    }],
    papers: [17, 13, function (t) {
      for (var i = 0; i < 10; i++) { t.px(2 + (i % 2) * 2, 22 - i * 2, 16, 1, '#f1eee6'); t.px(2 + (i % 2) * 2, 23 - i * 2, 16, 1, '#d4cdb8'); }
      for (var j = 0; j < 6; j++) { t.px(20 + (j % 2) * 2, 22 - j * 2, 12, 1, '#f1eee6'); t.px(20 + (j % 2) * 2, 23 - j * 2, 12, 1, '#d4cdb8'); }
      t.px(6, 4, 6, 1, '#e8b23a');
      t.outline();
    }],
    coffee: [13, 20, function (t, p) {
      t.rect(0, 13, 13, 7, '#3a3150'); t.rect(0, 13, 13, .5, '#4a4064');
      t.rect(1, 1, 11, 12, '#2b2b33'); t.rect(1, 1, 11, .5, '#45454f'); t.rect(3, 3, 7, 2, '#4fb3ff'); t.px(7, 7, 4, 1, '#bfe6ff'); t.rect(5, 6, 3, 1, '#6a6a74'); t.rect(5, 9, 3, 3, '#ffffff'); t.px(10, 18, 6, 1, '#7a4a2a');
      t.outline();
      p.later = function (svg) {
        var st = G(svg, 'steam'), SP = { S: 'rgba(255,255,255,.6)' };
        new Px(26, 40).stamp(11, 10, ['.S', 'S.', 'S.', '.S'], SP).draw(st);
        new Px(26, 40).stamp(14, 9, ['S.', '.S', '.S', 'S.'], SP).draw(st);
      };
    }],
    board: [24, 19, function (t) {
      t.seg([[5, 14], [3, 18.5]], 1.4, '#6d5a8c'); t.seg([[19, 14], [21, 18.5]], 1.4, '#6d5a8c');
      t.rect(0, 0, 24, 15, '#6d5a8c'); t.rect(1, 1, 22, 13, '#f5f3ec');
      [0, 1, 2, 3].forEach(function (i) {
        var y = 5 + i * 6;
        t.px(6, y, 4, 4, '#2a2233'); t.px(7, y + 1, 2, 2, '#f5f3ec');
        if (i === 3) t.stamp(6, y - 1, ['....R', 'R..R.', '.RR..'], PD);
        t.px(13, y + 1, [24, 18, 22, 14][i], 1, '#9a93b0'); t.px(13, y + 3, [16, 20, 10, 18][i], 1, '#c4bfd2');
      });
      t.rect(18, 14, 4, .5, '#e5484d');
      t.outline();
    }],
    // bàn tròn họp của agent con (app.js đặt nhân vật ngồi sau mép bàn)
    rtable: [40, 16, function (t) {
      t.ell(20, 15, 7, 1.3, '#2a1c14'); t.rect(18, 9, 4, 6, '#4a2e1e'); t.rect(18, 9, 1, 6, '#6a4430');
      t.ell(20, 6.3, 19.6, 5.6, '#6e4226'); t.ell(20, 5.2, 19.6, 4.9, '#a8723f'); t.ell(18, 4.3, 14, 3, '#b98250', '#a8723f');
      t.rect(9, 3.5, 5, 2.5, '#f1eee6'); t.px(18, 7, 10, 5, '#d4cdb8'); t.rect(25, 3, 6, 3, '#3a3150'); t.rect(25.5, 3.3, 5, 2, '#4fb3ff'); t.rect(32, 5, 2, 2, '#e5487d');
      t.outline();
    }],
  };
  function prop(kind) {
    var d = PROPS[kind], w = d[0] * K, h = d[1] * K;
    var svg = E('svg', { 'class': 'prop px prop-' + kind, viewBox: '0 0 ' + w + ' ' + h, 'aria-hidden': 'true' });
    var t = new Px(w, h, K), o = {};
    d[2](t, o); t.draw(svg);
    if (o.later) o.later(svg);
    return svg;
  }

  // ===== Tường kính nhìn ra thành phố + sàn thảm (ảnh nền pixel, lưới 192 × 128) =====
  // period: night | dusk | day — app.js chọn theo giờ máy
  var SKY = {
    night: { sky: ['#0b0a22', '#120f30', '#1a1540', '#241c52'], far: '#1e2350', near: '#121731', fwin: '#c9a860', win: ['#ffd98a', '#ffe9b8', '#ffc864'], lit: .3, stars: 1 },
    dusk: { sky: ['#3a2a6a', '#7a4a8a', '#d0708a', '#ffa070'], far: '#4a3a6a', near: '#2a2448', fwin: '#e0a070', win: ['#ffd98a', '#ffe9b8'], lit: .18, stars: 0 },
    day: { sky: ['#5fb0f0', '#7cc4f8', '#9ad4fb', '#bfe4fc'], far: '#a8bcd6', near: '#7a90b0', fwin: '#c8dcf0', win: ['#e0f0ff', '#b8d4f0'], lit: .22, stars: 0 },
  };
  function wall(period) {
    var P = SKY[period] || SKY.night, W = 192, t = new Px(W, 128), seed = 11;
    function rnd() { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
    var top = 6, bot = 108, n = P.sky.length;
    for (var y = top; y < bot; y++) {
      var f = (y - top) / (bot - top) * n, i = Math.floor(f), fr = f - i;
      for (var x = 0; x < W; x++) { var k = i; if ((fr > .82 && (x + y) % 2 === 0) || (fr > .64 && x % 2 === 0 && y % 2 === 0)) k = i + 1; t.set(x, y, P.sky[Math.min(n - 1, k)]); }
    }
    if (P.stars) for (var s = 0; s < 60; s++) { var sx = Math.floor(rnd() * W), sy = top + Math.floor(rnd() * 48), sc = rnd() < .5 ? '#ffffff' : '#b9b4ff'; t.set(sx, sy, sc); if (rnd() < .12) { t.set(sx - 1, sy, '#6a66a0'); t.set(sx + 1, sy, '#6a66a0'); t.set(sx, sy - 1, '#6a66a0'); t.set(sx, sy + 1, '#6a66a0'); } }
    // dãy nhà xa (ít đèn) rồi dãy gần
    [[P.far, 8, 18, 28, 48, 0], [P.near, 12, 22, 12, 40, 1]].forEach(function (L) {
      for (var x = 0; x < W;) {
        var w = L[1] + Math.floor(rnd() * L[2]), h = L[3] + Math.floor(rnd() * L[4]);
        t.px(x, bot - h, w, h, L[0]);
        if (L[5]) {
          t.px(x, bot - h, 1, h, mix(L[0], 1.15)); // cạnh sáng
          if (rnd() < .3) t.px(x + Math.floor(w / 2), bot - h - 6, 1, 6, L[0]); // ăng-ten
          if (rnd() < .25) t.px(x + 2, bot - h - 2, w - 4, 2, L[0]); // mái
          for (var wy = bot - h + 4; wy < bot - 3; wy += 6) for (var wx = x + 2; wx < x + w - 3; wx += 4) if (rnd() < P.lit) { var wc = P.win[Math.floor(rnd() * P.win.length)]; t.px(wx, wy, 2, 3, wc); }
        } else {
          for (var fy = bot - h + 3; fy < bot - 2; fy += 4) for (var fx = x + 2; fx < x + w - 2; fx += 3) if (rnd() < P.lit * .5) t.px(fx, fy, 1, 2, P.fwin);
        }
        x += w + (L[5] ? 2 + Math.floor(rnd() * 5) : 0);
      }
    });
    // khung kính
    var fr1 = '#3a3f5c', fr2 = '#555b7c';
    t.px(0, 0, W, 4, '#16142a'); t.px(0, 4, W, 2, fr1); t.px(0, 4, W, 1, fr2); t.px(0, 44, W, 2, fr1); t.px(0, 44, W, 1, fr2); t.px(0, 46, W, 1, '#2a2e46');
    [0, 96].forEach(function (x) { t.px(x, 4, 4, 104, fr1); t.px(x, 4, 1, 104, fr2); t.px(x + 3, 6, 1, 102, '#2a2e46'); });
    // vệt phản chiếu trên kính
    function shine(x, y, k) { var v = t.at(x, y); if (v && v.charAt(0) === '#') t.set(x, y, mix(v, k)); }
    [[30, 10], [126, 10]].forEach(function (a) { for (var i = 0; i < 26; i++) { shine(a[0] + i, a[1] + 26 - i, 1.1); shine(a[0] + i + 4, a[1] + 26 - i, 1.06); } });
    // bậu cửa, chân tường
    t.px(0, 108, W, 2, '#7a7fa0'); t.px(0, 110, W, 4, '#4a4f6e'); t.px(0, 114, W, 2, '#24263a'); t.px(0, 116, W, 12, '#262440');
    for (var bx = 0; bx < W; bx += 24) t.px(bx, 116, 1, 12, '#2e2c4c');
    return t.url();
  }
  function floor() {
    var t = new Px(32, 32);
    t.px(0, 0, 32, 32, '#262b46'); t.px(0, 0, 16, 16, '#292f4c'); t.px(16, 16, 16, 16, '#292f4c');
    [[3, 5], [22, 9], [10, 24], [27, 27], [18, 2], [6, 18], [13, 11], [29, 19]].forEach(function (a) { t.set(a[0], a[1], '#30375a'); });
    t.px(0, 31, 32, 1, '#20243c'); t.px(31, 0, 1, 32, '#20243c');
    return t.url();
  }

  window.Chars = { SPECIES: SPECIES, BOSS: BOSS, staff: staff, boss: boss, head: head, cat: cat, prop: prop, wall: wall, floor: floor, MOODS: MOODS };
})();
