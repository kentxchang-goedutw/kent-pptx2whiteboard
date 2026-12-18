/* 數學圖表工具箱：桌機版（Jint）與純網頁版共用。每個工具產生一組一般物件（圖形／線／文字／表格）。 */
var MT = (function () {
  var INK = '#FF4A4458', SUB = '#FF8C7FA8', WHITE = '#FFFFFFFF', GLASS = '#66D6EBFF', RED = '#FFE5484D', GOLD = '#FFFFD27F', SILVER = '#FFE3E6EC';
  var PAL = ['#FFFFC8DD', '#FFA2D2FF', '#FFB5EAD7', '#FFFDFFB6', '#FFFFD6A5', '#FFCDB4DB', '#FFFFADAD', '#FFBDE0FE', '#FFCAFFBF', '#FFBDB2FF'];
  var RAD = Math.PI / 180;

  /* ---------- 物件小幫手 ---------- */
  function box(x, y, w, h, fill, stroke, sw, geom) {
    return { Geom: geom || 'rect', X: x, Y: y, W: w, H: h, Fill: fill ? { Color: fill } : null, Stroke: stroke || null, StrokeW: stroke ? (sw || 1.5) : 0 };
  }
  function ell(x, y, w, h, fill, stroke, sw) { return box(x, y, w, h, fill, stroke, sw, 'ellipse'); }
  function circ(cx, cy, r, fill, stroke, sw) { return ell(cx - r, cy - r, 2 * r, 2 * r, fill, stroke, sw); }
  function rrect(x, y, w, h, fill, stroke, sw) { return box(x, y, w, h, fill, stroke, sw, 'roundRect'); }
  function line(x1, y1, x2, y2, col, w, arrow) {
    var dx = Math.abs(x2 - x1), dy = Math.abs(y2 - y1);   // 桌機版零寬度的線會被裁掉，至少給 1 像素
    return { Kind: 'Line', X: Math.min(x1, x2) - (dx < 1 ? 0.5 : 0), Y: Math.min(y1, y2) - (dy < 1 ? 0.5 : 0), W: Math.max(1, dx), H: Math.max(1, dy), FlipH: x2 < x1, FlipV: y2 < y1, Stroke: col || INK, StrokeW: w || 2, TailArrow: !!arrow };
  }
  function bounds(pts) {
    var a = 1e9, b = 1e9, c = -1e9, d = -1e9;
    for (var i = 0; i < pts.length; i++) { a = Math.min(a, pts[i][0]); b = Math.min(b, pts[i][1]); c = Math.max(c, pts[i][0]); d = Math.max(d, pts[i][1]); }
    return [a, b, Math.max(1, c - a), Math.max(1, d - b)];
  }
  function f1(v) { return Math.round(v * 100) / 100; }
  // 多邊形／折線（pts 為絕對座標）
  function poly(pts, fill, stroke, sw, open) {
    var bb = bounds(pts), d = '';
    for (var i = 0; i < pts.length; i++) d += (i ? 'L ' : 'M ') + f1((pts[i][0] - bb[0]) / bb[2] * 100) + ',' + f1((pts[i][1] - bb[1]) / bb[3] * 100) + ' ';
    if (!open) d += 'Z';
    return { Geom: 'rect', PathData: d, X: bb[0], Y: bb[1], W: bb[2], H: bb[3], Fill: fill ? { Color: fill } : null, Stroke: stroke || null, StrokeW: stroke ? (sw || 1.5) : 0 };
  }
  // 許多線段合成一個物件 segs: [[x1,y1,x2,y2],...]
  function multi(segs, col, w) {
    var pts = [], i;
    for (i = 0; i < segs.length; i++) { pts.push([segs[i][0], segs[i][1]]); pts.push([segs[i][2], segs[i][3]]); }
    var bb = bounds(pts), d = '';
    for (i = 0; i < segs.length; i++)
      d += 'M ' + f1((segs[i][0] - bb[0]) / bb[2] * 100) + ',' + f1((segs[i][1] - bb[1]) / bb[3] * 100) + ' L ' + f1((segs[i][2] - bb[0]) / bb[2] * 100) + ',' + f1((segs[i][3] - bb[1]) / bb[3] * 100) + ' ';
    return { Geom: 'rect', PathData: d, X: bb[0], Y: bb[1], W: bb[2], H: bb[3], Fill: null, Stroke: col || INK, StrokeW: w || 1 };
  }
  function text(cx, cy, str, size, col, bold) {
    str = String(str);
    var w = Math.max(size, size * 0.95 * str.length) + 6;
    return { X: cx - w / 2, Y: cy - size * 0.8, W: w, H: size * 1.6, Fill: null, Runs: [{ Text: str, Size: size, Color: col || INK, Bold: !!bold }], Align: 'ctr', Anchor: 'ctr', Insets: [0, 0, 0, 0], Wrap: false };
  }
  function arcPts(cx, cy, r, a0, a1, n) {
    var pts = [];
    for (var i = 0; i <= n; i++) { var a = (a0 + (a1 - a0) * i / n) * RAD; pts.push([cx + r * Math.cos(a), cy - r * Math.sin(a)]); }
    return pts;
  }
  function sector(cx, cy, r, a0, a1, fill, stroke) {   // 角度為數學方向（逆時針、0 度在右）
    var n = Math.max(4, Math.ceil(Math.abs(a1 - a0) / 6)), pts = arcPts(cx, cy, r, a0, a1, n);
    if (Math.abs(a1 - a0) < 359.9) pts.unshift([cx, cy]);
    return poly(pts, fill, stroke || INK, 1.5);
  }
  function table(rows, cols, cw, ch, cellFn) {
    var cells = [], r, c;
    for (r = 0; r < rows; r++) { var row = []; for (c = 0; c < cols; c++) { var o = cellFn(r, c) || {}; row.push({ Text: o.t == null ? '' : String(o.t), Fill: o.f || null, Color: o.c || INK, Size: o.s || 16, Bold: !!o.b }); } cells.push(row); }
    var cwA = [], chA = []; for (c = 0; c < cols; c++) cwA.push(cw); for (r = 0; r < rows; r++) chA.push(ch);
    return { Kind: 'Table', X: 0, Y: 0, W: cw * cols, H: ch * rows, Cells: cells, ColW: cwA, RowH: chA };
  }
  function gcd(a, b) { return b ? gcd(b, a % b) : Math.abs(a); }
  function sel(list) { var o = []; for (var i = 0; i < list.length; i++) o.push(Array.isArray(list[i]) ? list[i] : [list[i], list[i]]); return o; }
  function parseData(s) {
    var out = [], parts = String(s).split(/[,，、;；\s]+/);
    for (var i = 0; i < parts.length; i++) { if (!parts[i]) continue; var kv = parts[i].split(/[:：=]/); var v = parseFloat(kv[kv.length - 1]); out.push([kv.length > 1 ? kv[0] : String(i + 1), isNaN(v) ? 0 : v]); }
    return out.length ? out : [['A', 1]];
  }
  function fracText(n, d) { var g = gcd(n, d) || 1; n /= g; d /= g; return d === 1 ? String(n) : n + '/' + d; }

  var T = [];
  function add(id, cat, name, icon, mode, params, desc, gen) { T.push({ id: id, cat: cat, name: name, icon: icon, mode: mode, params: params, desc: desc, gen: gen }); }
  var P = function (k, label, t, def, min, max, opts) { return { k: k, label: label, t: t, def: def, min: min, max: max, opts: opts }; };

  /* ================= 一、測量與作圖 ================= */
  add('protractor', '測量與作圖', '量角器', '📐', 'rigid', [P('kind', '形式', 'sel', 'half', 0, 0, [['half', '半圓'], ['full', '圓形']]), P('r', '半徑', 'int', 200, 80, 400)],
    '可旋轉、移動；外圈由右往左、內圈由左往右讀數。', function (p) {
      var R = p.r, o = [], full = p.kind === 'full', segs = [], a, len;
      var pts = full ? arcPts(R, R, R, 0, 360, 72) : arcPts(R, R, R, 0, 180, 36).concat([[0, R], [R * 2, R]]).slice(0, 37);
      o.push(poly(full ? pts : arcPts(R, R, R, 0, 180, 60).concat([[0, R + 0]]), GLASS, INK, 1.5));
      var top = full ? 360 : 180;
      for (a = 0; a <= top; a++) { len = a % 10 === 0 ? 16 : (a % 5 === 0 ? 11 : 6); segs.push([R + R * Math.cos(a * RAD), R - R * Math.sin(a * RAD), R + (R - len) * Math.cos(a * RAD), R - (R - len) * Math.sin(a * RAD)]); }
      o.push(multi(segs, INK, 1));
      var fs = Math.max(9, Math.round(R / 17));
      for (a = 0; a <= top; a += 10) {
        o.push(text(R + (R - 28 - fs / 2) * Math.cos(a * RAD), R - (R - 28 - fs / 2) * Math.sin(a * RAD), a, fs, INK));
        if (!full || a % 20 === 0) o.push(text(R + (R - 28 - fs * 2.2) * Math.cos(a * RAD), R - (R - 28 - fs * 2.2) * Math.sin(a * RAD), (top - a) % 360, Math.max(8, fs - 2), SUB));
      }
      o.push(line(R - 14, R, R + 14, R, RED, 1.5)); o.push(line(R, full ? 2 * R - 18 : R, R, 18, RED, 2.5));   // 中央 90° 線
      o.push(line(0, R, 2 * R, R, INK, 1.5));
      return o;
    });
  add('ruler', '測量與作圖', '直尺', '📏', 'rigid', [P('len', '長度 (cm)', 'int', 15, 5, 30)], '真實尺寸刻度（1 cm ≈ 37.8 像素），可旋轉。', function (p) {
    var cm = 37.8, L = p.len * cm, o = [], segs = [], i;
    o.push(box(0, 0, L, 60, GLASS, INK, 1.5));
    for (i = 0; i <= p.len * 10; i++) segs.push([i * cm / 10, 0, i * cm / 10, i % 10 === 0 ? 24 : (i % 5 === 0 ? 17 : 10)]);
    o.push(multi(segs, INK, 1));
    for (i = 0; i <= p.len; i++) o.push(text(i * cm, 38, i, 14, INK));
    o.push(text(L - 22, 50, 'cm', 11, SUB));
    return o;
  });
  add('triangle', '測量與作圖', '三角板', '📐', 'rigid', [P('kind', '種類', 'sel', '45', 0, 0, [['45', '45°-45°-90°'], ['30', '30°-60°-90°']]), P('s', '短邊 (cm)', 'int', 6, 3, 12)], '含邊長刻度與角度標示，可旋轉。', function (p) {
    var cm = 37.8, a = p.s * cm, b = p.kind === '45' ? a : a * Math.sqrt(3), o = [];
    var A = [0, 0], B = [0, b], C = [a, b];
    o.push(poly([A, B, C], GLASS, INK, 1.5));
    var k = 0.28, ia = a * k, ib = b * k;
    o.push(poly([[ia * 0.55, ib * 1.9], [ia * 0.55, b - ib * 0.55], [a - ia * 1.9, b - ib * 0.55]], null, SUB, 1));
    var segs = [], i; for (i = 0; i <= Math.floor(b / cm * 2); i++) segs.push([0, b - i * cm / 2, i % 2 === 0 ? 14 : 8, b - i * cm / 2]);
    for (i = 0; i <= Math.floor(a / cm * 2); i++) segs.push([i * cm / 2, b, i * cm / 2, b - (i % 2 === 0 ? 14 : 8)]);
    o.push(multi(segs, INK, 1));
    o.push(text(14, b - 14, '90°', 11, SUB));
    var angC = Math.atan2(b, a) / RAD;
    o.push(text(a - 34, b - 8, p.kind === '45' ? '45°' : '30°', 11, SUB)); o.push(text(10, 34, p.kind === '45' ? '45°' : '60°', 11, SUB));
    return o;
  });
  add('compass', '測量與作圖', '圓規', '🧭', 'rigid', [P('r', '開口半徑', 'int', 120, 40, 250), P('draw', '畫出圓', 'bool', true)], '兩腳開口可調；勾選「畫出圓」會一併畫出圓。', function (p) {
    var r = p.r, L = Math.max(r / 2 + 40, 220), o = [], hx = r / 2, hy = 0, ny = Math.sqrt(L * L - hx * hx);
    if (p.draw) o.push(circ(0, ny, r, null, SUB, 1.5)); if (p.draw) o[0].Dash = 'dash';
    o.push(line(hx, hy, 0, ny, INK, 7)); o.push(line(hx, hy, r, ny, INK, 7));
    o.push(line(0, ny, -2, ny + 22, RED, 3)); o.push(line(r, ny, r + 2, ny + 22, '#FF2E8BEF', 5));
    o.push(circ(hx, hy, 11, '#FFCDB4DB', INK, 2)); o.push(line(hx, hy - 11, hx, hy - 34, INK, 6));
    return o;
  });
  add('grid', '測量與作圖', '方格紙／點子圖／等角點', '▦', 'rigid', [P('kind', '種類', 'sel', 'square', 0, 0, [['square', '方格紙'], ['dot', '點子圖'], ['iso', '等角點圖']]), P('cols', '直欄數', 'int', 12, 2, 30), P('rows', '橫列數', 'int', 8, 2, 24), P('cell', '格寬', 'int', 40, 15, 100)], '可調整格數與格子大小。', function (p) {
    var o = [], c = p.cell, i, j, segs = [];
    if (p.kind === 'square') {
      for (i = 0; i <= p.cols; i++) segs.push([i * c, 0, i * c, p.rows * c]);
      for (j = 0; j <= p.rows; j++) segs.push([0, j * c, p.cols * c, j * c]);
      o.push(box(0, 0, p.cols * c, p.rows * c, WHITE, null)); o.push(multi(segs, '#FFB8A9E8', 1)); o.push(box(0, 0, p.cols * c, p.rows * c, null, INK, 1.5));
    } else {
      var dots = []; for (j = 0; j <= p.rows; j++) for (i = 0; i <= p.cols; i++) { var x = i * c + (p.kind === 'iso' && j % 2 ? c / 2 : 0), y = j * c * (p.kind === 'iso' ? 0.866 : 1); dots.push([x - 1.8, y, x + 1.8, y]); }
      o.push(box(-c / 2, -c / 2, p.cols * c + c, p.rows * c * (p.kind === 'iso' ? 0.866 : 1) + c, WHITE, null)); o.push(multi(dots, INK, 4));
    }
    return o;
  });
  add('coord', '測量與作圖', '座標平面', '📈', 'rigid', [P('n', '範圍 (±n)', 'int', 6, 2, 12), P('cell', '格寬', 'int', 36, 18, 60), P('quad', '象限', 'sel', 'all', 0, 0, [['all', '四個象限'], ['one', '第一象限']]), P('grid', '顯示格線', 'bool', true), P('nums', '顯示數字', 'bool', true)], '可選一個或四個象限，附 x、y 軸與刻度。', function (p) {
    var n = p.n, c = p.cell, o = [], i, one = p.quad === 'one', x0 = one ? 0 : -n, y0 = one ? 0 : -n, W = (n - x0) * c, H = (n - y0) * c, ox = -x0 * c, oy = n * c;
    var X = function (v) { return ox + v * c; }, Y = function (v) { return oy - v * c; };
    o.push(box(-18, -18, W + 36, H + 36, WHITE, null));
    if (p.grid) { var g = []; for (i = x0; i <= n; i++) g.push([X(i), Y(n), X(i), Y(y0)]); for (i = y0; i <= n; i++) g.push([X(x0), Y(i), X(n), Y(i)]); o.push(multi(g, '#FFDDD6EE', 1)); }
    o.push(line(X(x0) - 10, Y(0), X(n) + 14, Y(0), INK, 2, true)); o.push(line(X(0), Y(y0) + 10, X(0), Y(n) - 14, INK, 2, true));
    var t = []; for (i = x0; i <= n; i++) if (i) t.push([X(i), Y(0) - 4, X(i), Y(0) + 4]); for (i = y0; i <= n; i++) if (i) t.push([X(0) - 4, Y(i), X(0) + 4, Y(i)]);
    o.push(multi(t, INK, 1.2));
    if (p.nums) { for (i = x0; i <= n; i++) if (i) o.push(text(X(i), Y(0) + 15, i, 11, INK)); for (i = y0; i <= n; i++) if (i) o.push(text(X(0) - 14, Y(i), i, 11, INK)); o.push(text(X(0) - 10, Y(0) + 13, 'O', 12, SUB)); }
    o.push(text(X(n) + 8, Y(0) - 14, 'x', 15, INK, true)); o.push(text(X(0) + 14, Y(n) - 10, 'y', 15, INK, true));
    return o;
  });
  add('numline', '測量與作圖', '數線', '↔', 'rigid', [P('min', '起點', 'int', 0, -50, 50), P('max', '終點', 'int', 5, -40, 100), P('den', '每格分母（1=整數）', 'int', 1, 1, 12), P('mark', '標記點（用逗號分隔，可寫 1/2）', 'text', ''), P('cell', '每單位寬度', 'int', 120, 30, 300)], '整數、分數、負數皆可；可標記點。', function (p) {
    var o = [], mn = p.min, mx = Math.max(p.max, mn + 1), d = p.den, c = p.cell, x = function (v) { return (v - mn) * c; }, i;
    o.push(line(-24, 0, x(mx) + 28, 0, INK, 2.5, true)); o.push(line(x(mn) - 0, 0, -24, 0, INK, 2.5, true));
    var segs = [], steps = (mx - mn) * d;
    for (i = 0; i <= steps; i++) { var v = mn + i / d, whole = i % d === 0; segs.push([x(v), whole ? -10 : -6, x(v), whole ? 10 : 6]); }
    o.push(multi(segs, INK, 1.5));
    for (i = 0; i <= steps; i++) { var vv = mn + i / d; if (i % d === 0) o.push(text(x(vv), 28, vv, 16, INK)); else if (d <= 8) o.push(text(x(vv), 24, fracText(Math.round(vv * d), d), 11, SUB)); }
    var ms = String(p.mark).split(/[,，\s]+/);
    for (i = 0; i < ms.length; i++) { if (!ms[i]) continue; var q = ms[i].split('/'), val = q.length > 1 ? parseFloat(q[0]) / parseFloat(q[1]) : parseFloat(ms[i]); if (isNaN(val)) continue; o.push(circ(x(val), 0, 7, RED, WHITE, 1.5)); o.push(text(x(val), -26, ms[i], 14, RED, true)); }
    return o;
  });
  add('clock', '測量與作圖', '時鐘', '🕒', 'interactive', [P('h', '時', 'int', 3, 0, 23), P('m', '分', 'int', 25, 0, 59), P('s', '秒針', 'sel', 'no', 0, 0, [['no', '不顯示'], ['yes', '顯示（0 秒）']]), P('num', '數字', 'sel', 'arabic', 0, 0, [['arabic', '阿拉伯數字'], ['roman', '羅馬數字'], ['none', '不顯示']]), P('digital', '數位時間', 'bool', true)], '設定時、分即可轉動指針。', function (p) {
    var R = 150, o = [], i, segs = [];
    o.push(circ(R, R, R, WHITE, INK, 4));
    for (i = 0; i < 60; i++) { var a = i * 6 * RAD, l = i % 5 === 0 ? 14 : 7; segs.push([R + (R - 4) * Math.sin(a), R - (R - 4) * Math.cos(a), R + (R - 4 - l) * Math.sin(a), R - (R - 4 - l) * Math.cos(a)]); }
    o.push(multi(segs, INK, 1.5));
    var rm = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
    if (p.num !== 'none') for (i = 1; i <= 12; i++) { var an = i * 30 * RAD; o.push(text(R + (R - 36) * Math.sin(an), R - (R - 36) * Math.cos(an), p.num === 'roman' ? rm[i % 12] : i, p.num === 'roman' ? 15 : 22, INK, true)); }
    var ma = p.m * 6 * RAD, ha = ((p.h % 12) * 30 + p.m * 0.5) * RAD;
    o.push(line(R, R, R + 82 * Math.sin(ha), R - 82 * Math.cos(ha), INK, 8)); o.push(line(R, R, R + 118 * Math.sin(ma), R - 118 * Math.cos(ma), '#FF2E8BEF', 5));
    if (p.s === 'yes') o.push(line(R, R + 18, R, R - 124, RED, 2));
    o.push(circ(R, R, 8, RED, WHITE, 2));
    if (p.digital) { var pad = function (v) { return (v < 10 ? '0' : '') + v; }; o.push(rrect(R - 60, 2 * R + 14, 120, 40, '#FF2B2740', null)); o.push(text(R, 2 * R + 34, pad(p.h) + ':' + pad(p.m), 26, '#FFB5EAD7', true)); }
    return o;
  });
  add('thermo', '測量與作圖', '溫度計', '🌡', 'interactive', [P('lv', '溫度 (°C)', 'int', 25, -20, 50)], '設定溫度，紅色液柱會跟著改變。', function (p) {
    var o = [], H = 300, lo = -20, hi = 50, y = function (v) { return 20 + (hi - v) / (hi - lo) * H; }, i, segs = [];
    o.push(rrect(30, 8, 24, H + 40, WHITE, INK, 2)); o.push(circ(42, H + 62, 22, RED, INK, 2));
    o.push(box(37, y(p.lv), 10, H + 50 - y(p.lv) + 20, RED, null));
    for (i = lo; i <= hi; i += 2) segs.push([54, y(i), i % 10 === 0 ? 70 : 62, y(i)]);
    o.push(multi(segs, INK, 1.2));
    for (i = lo; i <= hi; i += 10) o.push(text(90, y(i), i, 13, INK));
    o.push(text(42, 0, '°C', 14, INK, true)); o.push(text(130, y(p.lv), p.lv + '°C', 15, RED, true));
    return o;
  });
  add('cup', '測量與作圖', '量杯', '🥛', 'interactive', [P('max', '容量 (mL)', 'sel', 500, 0, 0, sel([100, 250, 500, 1000, 2000])), P('lv', '液面 (mL)', 'int', 250, 0, 2000)], '設定液面高度。', function (p) {
    var o = [], H = 300, W = 110, mx = Number(p.max), lv = Math.min(p.lv, mx), y = function (v) { return 10 + (mx - v) / mx * H; }, i, segs = [];
    o.push(poly([[0, 0], [W, 0], [W - 12, H + 10], [12, H + 10]], WHITE, INK, 2));
    var gl = function (yy) { return 12 * yy / (H + 10); };
    o.push(poly([[gl(y(lv)), y(lv)], [W - gl(y(lv)), y(lv)], [W - 12, H + 10], [12, H + 10]], '#AA7BC4F2', null));
    for (i = 0; i <= 10; i++) segs.push([W - gl(y(i * mx / 10)), y(i * mx / 10), W + (i % 5 === 0 ? 14 : 8), y(i * mx / 10)]);
    o.push(multi(segs, INK, 1.2));
    for (i = 0; i <= 10; i += 2) o.push(text(W + 38, y(i * mx / 10), i * mx / 10, 12, INK));
    o.push(text(W + 38, -8, 'mL', 12, SUB, true));
    return o;
  });
  add('scale', '測量與作圖', '磅秤', '⚖', 'interactive', [P('max', '最大量 (kg)', 'int', 10, 2, 100), P('w', '重量 (kg)', 'int', 3, 0, 100)], '指針會依重量轉動。', function (p) {
    var R = 130, o = [], i, segs = [], sw = 300, mx = p.max;
    o.push(rrect(R - 100, 2 * R - 20, 200, 60, '#FFCDB4DB', INK, 2));
    o.push(circ(R, R, R, WHITE, INK, 4));
    for (i = 0; i <= mx * 5; i++) { var a = (-150 + sw * i / (mx * 5)) * RAD, l = i % 5 === 0 ? 14 : 7; segs.push([R + (R - 6) * Math.sin(a), R - (R - 6) * Math.cos(a), R + (R - 6 - l) * Math.sin(a), R - (R - 6 - l) * Math.cos(a)]); }
    o.push(multi(segs, INK, 1.3));
    var step = mx > 30 ? 10 : (mx > 12 ? 5 : (mx > 6 ? 2 : 1));
    for (i = 0; i <= mx; i += step) { var b = (-150 + sw * i / mx) * RAD; o.push(text(R + (R - 34) * Math.sin(b), R - (R - 34) * Math.cos(b), i, 14, INK, true)); }
    var na = (-150 + sw * Math.min(p.w, mx) / mx) * RAD;
    o.push(line(R - 24 * Math.sin(na), R + 24 * Math.cos(na), R + (R - 24) * Math.sin(na), R - (R - 24) * Math.cos(na), RED, 4)); o.push(circ(R, R, 9, INK, WHITE, 2));
    o.push(text(R, R + 55, p.w + ' kg', 18, INK, true));
    return o;
  });
  add('balance', '測量與作圖', '天平', '⚖', 'interactive', [P('l', '左盤重量 (g)', 'int', 50, 0, 1000), P('r', '右盤重量 (g)', 'int', 30, 0, 1000)], '較重的一邊會下沉。', function (p) {
    var o = [], cx = 200, cy = 60, L = 150, mx = Math.max(p.l, p.r, 1), th = (p.l - p.r) / mx * 14 * RAD;   // 左重則左端下沉
    var lx = cx - L * Math.cos(th), ly = cy + L * Math.sin(th), rx = cx + L * Math.cos(th), ry = cy - L * Math.sin(th);
    o.push(poly([[cx - 10, cy], [cx + 10, cy], [cx + 24, 300], [cx - 24, 300]], '#FFCDB4DB', INK, 2)); o.push(rrect(cx - 80, 296, 160, 20, '#FFCDB4DB', INK, 2));
    o.push(line(lx, ly, rx, ry, INK, 7)); o.push(circ(cx, cy, 10, RED, WHITE, 2));
    var pan = function (x, y, w) {
      o.push(line(x, y, x - 50, y + 90, INK, 1.5)); o.push(line(x, y, x + 50, y + 90, INK, 1.5));
      o.push(poly([[x - 62, y + 90], [x + 62, y + 90], [x + 44, y + 106], [x - 44, y + 106]], '#FFA2D2FF', INK, 2));
      if (w > 0) { o.push(rrect(x - 26, y + 62, 52, 28, '#FFFFD27F', INK, 1.5)); o.push(text(x, y + 76, w + ' g', 14, INK, true)); }
    };
    pan(lx, ly, p.l); pan(rx, ry, p.r);
    return o;
  });

  /* ================= 二、分數與數的教具 ================= */
  add('fracpie', '分數與數', '分數圓餅', '🥧', 'pieces', [P('n', '等分數', 'int', 4, 1, 12), P('k', '塗色份數', 'int', 1, 0, 12), P('label', '顯示分數', 'bool', true)], '每一片都是獨立物件，可拖開；老師可設定塗色份數。', function (p) {
    var R = 110, o = [], i, per = 360 / p.n;
    for (i = 0; i < p.n; i++) {
      var a0 = 90 - i * per, a1 = a0 - per;
      o.push(sector(R, R, R, a1, a0, i < p.k ? '#FFFFADAD' : WHITE, INK));
      if (p.label) { var m = (a0 + a1) / 2 * RAD, rr = p.n === 1 ? 0 : R * 0.62; o.push(text(R + rr * Math.cos(m), R - rr * Math.sin(m), '1/' + p.n, p.n > 8 ? 12 : 16, INK, true)); }
    }
    return o;
  });
  add('fracbar', '分數與數', '分數長條', '▭', 'pieces', [P('n', '等分數', 'int', 4, 1, 12), P('k', '塗色份數', 'int', 1, 0, 12), P('len', '總長', 'int', 360, 120, 700)], '每一格是獨立物件，可拖開比較。', function (p) {
    var o = [], w = p.len / p.n, i;
    for (i = 0; i < p.n; i++) { var b = box(i * w, 0, w, 56, i < p.k ? '#FFA2D2FF' : WHITE, INK, 2); b.Runs = [{ Text: '1/' + p.n, Size: p.n > 8 ? 12 : 17, Color: INK, Bold: true }]; b.Align = 'ctr'; b.Anchor = 'ctr'; b.Insets = [0, 0, 0, 0]; o.push(b); }
    return o;
  });
  add('fracwall', '分數與數', '分數板（等值分數）', '🧱', 'pieces', [P('rows', '最大等分', 'int', 8, 2, 12), P('len', '總長', 'int', 480, 240, 800)], '1、1/2、1/3…整排分數長條，比較大小與等值分數。', function (p) {
    var o = [], d, i;
    for (d = 1; d <= p.rows; d++) for (i = 0; i < d; i++) { var w = p.len / d, b = box(i * w, (d - 1) * 40, w, 40, PAL[(d - 1) % PAL.length], INK, 1.5); b.Runs = [{ Text: d === 1 ? '1' : '1/' + d, Size: d > 8 ? 11 : 15, Color: INK, Bold: true }]; b.Align = 'ctr'; b.Anchor = 'ctr'; b.Insets = [0, 0, 0, 0]; o.push(b); }
    return o;
  });
  add('pct', '分數與數', '百格板（小數與百分比）', '▩', 'interactive', [P('k', '塗色格數', 'int', 35, 0, 100), P('color', '顏色', 'sel', '#FFFFADAD', 0, 0, [['#FFFFADAD', '粉紅'], ['#FFA2D2FF', '藍'], ['#FFB5EAD7', '綠'], ['#FFFFD6A5', '橘']])], '10×10 方格，設定塗色格數；0.35＝35％。', function (p) {
    return [table(10, 10, 30, 30, function (r, c) { return { f: r * 10 + c < p.k ? p.color : WHITE }; }), text(150, 322, p.k + '％ ＝ ' + (p.k / 100), 18, INK, true)];
  });
  add('base10', '分數與數', '十進位積木', '🧊', 'pieces', [P('th', '千', 'int', 1, 0, 5), P('hu', '百', 'int', 2, 0, 9), P('te', '十', 'int', 3, 0, 9), P('on', '個', 'int', 4, 0, 9)], '個位方塊、十位長條、百位方版、千位大方塊，可拖曳組合。', function (p) {
    var o = [], x = 0, i, y;
    var blk = function (cols, rows, cell, col, x0, y0) { var t = table(rows, cols, cell, cell, function () { return { f: col }; }); t.X = x0; t.Y = y0; return t; };
    for (i = 0; i < p.th; i++) { o.push(blk(10, 10, 9, '#FFFFD6A5', x, 0)); x += 100; }
    for (i = 0; i < p.hu; i++) { o.push(blk(10, 10, 6, '#FFA2D2FF', x, 0)); x += 70; }
    x += 10; for (i = 0; i < p.te; i++) { o.push(blk(1, 10, 6, '#FFB5EAD7', x, 0)); x += 16; }
    x += 24; for (i = 0; i < p.on; i++) { o.push(blk(1, 1, 6, '#FFFFADAD', x, 54)); x += 16; }
    if (!o.length) o.push(blk(1, 1, 6, '#FFFFADAD', 0, 0));
    return o;
  });
  add('dice', '分數與數', '骰子', '🎲', 'interactive', [P('v', '點數', 'int', 3, 1, 6), P('n', '顆數', 'int', 1, 1, 6)], '設定點數；顆數多時會依序顯示（點數相同）。', function (p) {
    var o = [], i, ch = String.fromCharCode(0x267F + p.v);
    for (i = 0; i < p.n; i++) { var d = rrect(i * 96, 0, 84, 84, WHITE, INK, 3); d.Adj = 0.18; d.Runs = [{ Text: ch, Size: 70, Color: INK }]; d.Align = 'ctr'; d.Anchor = 'ctr'; d.Insets = [0, 0, 0, 0]; d.Wrap = false; o.push(d); }
    return o;
  });
  add('money', '分數與數', '錢幣與紙鈔', '💰', 'pieces', [P('kind', '種類', 'sel', 'coin', 0, 0, [['coin', '硬幣'], ['bill', '紙鈔']]), P('v', '面額', 'sel', 10, 0, 0, sel([1, 5, 10, 50, 100, 500, 1000, 2000])), P('n', '數量', 'int', 3, 1, 12)], '台幣；每枚／張是獨立物件。', function (p) {
    var o = [], i, v = Number(p.v), colors = { 100: '#FFFFADAD', 500: '#FFFFD6A5', 1000: '#FFA2D2FF', 2000: '#FFCDB4DB' };
    for (i = 0; i < p.n; i++) {
      var it;
      if (p.kind === 'coin') { var d = v >= 50 ? 74 : (v >= 10 ? 66 : (v >= 5 ? 58 : 50)); it = circ(d / 2 + i * (d + 10), d / 2, d / 2, v >= 10 ? SILVER : GOLD, INK, 2); it.Runs = [{ Text: String(v), Size: d * 0.4, Color: INK, Bold: true }]; }
      else { it = rrect(i * 190, 0, 180, 84, colors[v] || '#FFB5EAD7', INK, 2); it.Runs = [{ Text: v + ' 元', Size: 26, Color: INK, Bold: true }]; }
      it.Align = 'ctr'; it.Anchor = 'ctr'; it.Insets = [0, 0, 0, 0]; it.Wrap = false; o.push(it);
    }
    return o;
  });
  add('array', '分數與數', '乘法方塊（面積模型）', '▦', 'interactive', [P('r', '橫列', 'int', 3, 1, 12), P('c', '直欄', 'int', 4, 1, 12), P('k', '塗色數', 'int', 12, 0, 144)], '顯示乘法陣列與算式。', function (p) {
    var cell = 34, o = [table(p.r, p.c, cell, cell, function (r, c) { return { f: r * p.c + c < p.k ? '#FFA2D2FF' : WHITE }; })];
    o.push(text(p.c * cell / 2, p.r * cell + 20, p.r + ' × ' + p.c + ' ＝ ' + (p.r * p.c), 18, INK, true));
    return o;
  });
  add('vertical', '分數與數', '直式算式', '➕', 'interactive', [P('op', '運算', 'sel', '+', 0, 0, [['+', '加'], ['-', '減'], ['*', '乘'], ['/', '除']]), P('a', '數字 A', 'int', 358, 0, 99999), P('b', '數字 B', 'int', 47, 1, 9999), P('ans', '顯示答案', 'bool', false)], '含進位／借位格；除法為長除法形式。', function (p) {
    var o = [], a = p.a, b = p.b, op = p.op, F = 30;
    if (op === '/') {
      var q = Math.floor(a / b), r = a % b;
      o.push(text(110, 14, p.ans ? (q + (r ? '…' + r : '')) : '', F, RED, true));
      o.push(text(24, 56, b, F, INK, true)); o.push(poly([[52, 28], [52, 80]], null, INK, 2, true));
      o.push(line(52, 28, 220, 28, INK, 2)); o.push(text(136, 56, a, F, INK, true));
      return o;
    }
    var res = op === '+' ? a + b : op === '-' ? a - b : a * b, ds = Math.max(String(a).length, String(b).length, p.ans ? String(res).length : 0) + 1, w = 32;
    var xr = ds * w;
    var digits = function (v, y, col) { var s = String(v); for (var i = 0; i < s.length; i++) o.push(text(xr - (s.length - i - 0.5) * w, y, s[i], F, col || INK, true)); };
    if (op === '+' || op === '-') o.push(rrect(0, 0, xr, 26, '#FFFFF3B8', null));
    digits(a, 44); o.push(text(w * 0.5, 84, op === '*' ? '×' : op === '-' ? '－' : '＋', F, INK, true)); digits(b, 84);
    o.push(line(0, 108, xr, 108, INK, 3)); if (p.ans) digits(res, 140, RED);
    return o;
  });
  add('multtable', '分數與數', '九九乘法表', '✖', 'interactive', [P('n', '到幾的乘法', 'int', 9, 3, 12), P('hl', '標示倍數（0=不標）', 'int', 0, 0, 12)], '可標示某數的倍數。', function (p) {
    var n = p.n;
    return [table(n + 1, n + 1, 44, 36, function (r, c) {
      if (r === 0 && c === 0) return { t: '×', f: '#FFCDB4DB', b: true, s: 18 };
      if (r === 0 || c === 0) return { t: r === 0 ? c : r, f: '#FFFFD6A5', b: true, s: 18 };
      return { t: r * c, f: p.hl && (r === p.hl || c === p.hl) ? '#FFFFADAD' : WHITE, s: 16 };
    })];
  });
  add('hundred', '分數與數', '百數表', '💯', 'interactive', [P('from', '起始數', 'int', 1, 0, 1000), P('hl', '標示倍數（0=不標）', 'int', 0, 0, 20)], '10×10 數字表，可標示倍數找規律。', function (p) {
    return [table(10, 10, 40, 36, function (r, c) { var v = p.from + r * 10 + c; return { t: v, f: p.hl && v % p.hl === 0 ? '#FFFFADAD' : WHITE, s: 16 }; })];
  });
  add('abacus', '分數與數', '算盤', '🧮', 'interactive', [P('cols', '檔數', 'int', 5, 1, 9), P('val', '顯示數字', 'int', 1203, 0, 999999999)], '上珠 1 顆（5）、下珠 4 顆（1）；設定要顯示的數字。', function (p) {
    var o = [], cols = p.cols, w = 54, W = cols * w + 20, H = 230, s = String(p.val), i, j;
    while (s.length < cols) s = '0' + s; s = s.slice(-cols);
    o.push(rrect(0, 0, W, H, '#FFE9C8A0', INK, 4)); o.push(box(8, 86, W - 16, 8, INK, null));
    for (i = 0; i < cols; i++) {
      var x = 10 + w / 2 + i * w, d = Number(s[i]);
      o.push(line(x, 8, x, H - 8, '#FF7A5C3E', 3));
      o.push(ell(x - 20, d >= 5 ? 56 : 18, 40, 24, '#FFFFADAD', INK, 1.5));
      for (j = 0; j < 4; j++) o.push(ell(x - 20, (j < d % 5) ? 100 + j * 26 : 130 + j * 26 + (d % 5 ? 0 : 6), 40, 24, '#FFFFADAD', INK, 1.5));
    }
    return o;
  });

  /* ================= 三、幾何 ================= */
  add('shapes', '幾何', '平面圖形', '△', 'rigid', [P('kind', '圖形', 'sel', 'tri', 0, 0, [['tri', '正三角形'], ['rtri', '直角三角形'], ['isos', '等腰三角形'], ['sq', '正方形'], ['rect', '長方形'], ['para', '平行四邊形'], ['rhom', '菱形'], ['trap', '梯形'], ['reg', '正多邊形'], ['circle', '圓'], ['sector', '扇形']]), P('size', '大小', 'int', 180, 60, 400), P('n', '正多邊形邊數', 'int', 5, 5, 12), P('lab', '標示頂點 A B C…', 'bool', true)], '可標示頂點；之後可再縮放。', function (p) {
    var s = p.size, o = [], pts, k = p.kind, fill = '#FFBDE0FE';
    if (k === 'tri') pts = [[s / 2, 0], [s, s * 0.866], [0, s * 0.866]];
    else if (k === 'rtri') pts = [[0, 0], [0, s], [s * 1.3, s]];
    else if (k === 'isos') pts = [[s / 2, 0], [s, s * 1.2], [0, s * 1.2]];
    else if (k === 'sq') pts = [[0, 0], [s, 0], [s, s], [0, s]];
    else if (k === 'rect') pts = [[0, 0], [s * 1.6, 0], [s * 1.6, s], [0, s]];
    else if (k === 'para') pts = [[s * 0.4, 0], [s * 1.6, 0], [s * 1.2, s * 0.8], [0, s * 0.8]];
    else if (k === 'rhom') pts = [[s / 2, 0], [s, s * 0.7], [s / 2, s * 1.4], [0, s * 0.7]];
    else if (k === 'trap') pts = [[s * 0.4, 0], [s * 1.2, 0], [s * 1.6, s * 0.8], [0, s * 0.8]];
    else if (k === 'reg') { pts = []; for (var i = 0; i < p.n; i++) { var a = (90 - i * 360 / p.n) * RAD; pts.push([s / 2 + s / 2 * Math.cos(a), s / 2 - s / 2 * Math.sin(a)]); } }
    else if (k === 'circle') { o.push(circ(s / 2, s / 2, s / 2, fill, INK, 2)); o.push(circ(s / 2, s / 2, 3, INK)); o.push(line(s / 2, s / 2, s, s / 2, RED, 1.5)); o.push(text(s * 0.75, s / 2 - 12, 'r', 14, RED)); return o; }
    else { o.push(sector(s / 2, s / 2, s / 2, 20, 130, fill, INK)); return o; }
    o.push(poly(pts, fill, INK, 2));
    if (p.lab) { var cx = 0, cy = 0, j; for (j = 0; j < pts.length; j++) { cx += pts[j][0] / pts.length; cy += pts[j][1] / pts.length; } for (j = 0; j < pts.length; j++) { var dx = pts[j][0] - cx, dy = pts[j][1] - cy, dl = Math.hypot(dx, dy) || 1; o.push(text(pts[j][0] + dx / dl * 16, pts[j][1] + dy / dl * 16, String.fromCharCode(65 + j), 16, INK, true)); } }
    return o;
  });
  add('solids', '幾何', '立體圖形', '🧊', 'rigid', [P('kind', '圖形', 'sel', 'cube', 0, 0, [['cube', '正方體'], ['cuboid', '長方體'], ['cyl', '圓柱'], ['cone', '圓錐'], ['sphere', '球'], ['pyr', '角錐']]), P('size', '大小', 'int', 160, 60, 360)], '立體透視圖。', function (p) {
    var s = p.size, o = [], k = p.kind, d = s * 0.4, W = k === 'cuboid' ? s * 1.5 : s;
    if (k === 'cube' || k === 'cuboid') {
      o.push(poly([[0, d], [W, d], [W, d + s], [0, d + s]], '#FFBDE0FE', INK, 2)); o.push(poly([[0, d], [W, d], [W + d, 0], [d, 0]], '#FFE0F2FF', INK, 2)); o.push(poly([[W, d], [W + d, 0], [W + d, s], [W, d + s]], '#FF8EC5F0', INK, 2));
      o.push(poly([[d, 0], [d, s], [0, d + s]], null, SUB, 1.2, true)); o[o.length - 1].Dash = 'dash';
    } else if (k === 'cyl') {
      o.push(box(0, d / 2, s, s * 1.1, '#FFBDE0FE', null)); o.push(line(0, d / 2, 0, d / 2 + s * 1.1, INK, 2)); o.push(line(s, d / 2, s, d / 2 + s * 1.1, INK, 2));
      o.push(poly(arcPts(s / 2, d / 2 + s * 1.1, s / 2, 180, 360, 24).map(function (q) { return [q[0], d / 2 + s * 1.1 + (d / 2) * (q[1] - (d / 2 + s * 1.1)) / (s / 2) * -1]; }), '#FFBDE0FE', INK, 2, true));
      o.push(ell(0, 0, s, d, '#FFE0F2FF', INK, 2));
    } else if (k === 'cone') {
      o.push(poly([[s / 2, 0], [s, s * 1.2], [0, s * 1.2]], '#FFFFD6A5', INK, 2));
      o.push(ell(0, s * 1.2 - d / 2, s, d, '#FFFFE9CF', INK, 2));
      o.push(poly([[0, s * 1.2], [s / 2, 0], [s, s * 1.2], [s * 0.5, s * 1.2 + d / 2]], '#FFFFD6A5', null));
      o.push(line(s / 2, 0, 0, s * 1.2, INK, 2)); o.push(line(s / 2, 0, s, s * 1.2, INK, 2)); o.push(ell(0, s * 1.2 - d / 2, s, d, '#33FFFFFF', INK, 2));
    } else if (k === 'sphere') {
      o.push(circ(s / 2, s / 2, s / 2, '#FFCDB4DB', INK, 2)); var eq = ell(0, s / 2 - d / 2, s, d, null, SUB, 1.2); eq.Dash = 'dash'; o.push(eq); o.push(circ(s * 0.35, s * 0.32, s * 0.12, '#66FFFFFF', null));
    } else {
      o.push(poly([[s / 2, 0], [s, s], [0, s]], '#FFFFADAD', INK, 2)); o.push(poly([[s / 2, 0], [s, s], [s + d, s - d]], '#FFE88989', INK, 2));
      o.push(poly([[0, s], [s, s], [s + d, s - d], [d, s - d]], '#FFFFD9D9', INK, 2));
    }
    return o;
  });
  add('net', '幾何', '展開圖拼圖', '📦', 'pieces', [P('kind', '立體', 'sel', 'cube', 0, 0, [['cube', '正方體'], ['cuboid', '長方體'], ['cyl', '圓柱'], ['cone', '圓錐'], ['pyr', '正四角錐']]), P('size', '邊長', 'int', 90, 40, 200)], '展開成各個面，每個面可單獨移動與旋轉來拼合。', function (p) {
    var s = p.size, o = [], k = p.kind, i, c = ['#FFFFC8DD', '#FFA2D2FF', '#FFB5EAD7', '#FFFDFFB6', '#FFFFD6A5', '#FFCDB4DB'];
    if (k === 'cube') { var pos = [[1, 0], [0, 1], [1, 1], [2, 1], [3, 1], [1, 2]]; for (i = 0; i < 6; i++) o.push(box(pos[i][0] * s, pos[i][1] * s, s, s, c[i], INK, 2)); }
    else if (k === 'cuboid') { var a = s * 1.5, b = s, h = s * 0.8; o.push(box(h, 0, a, b, c[0], INK, 2)); o.push(box(0, b, h, h, c[1], INK, 2)); o.push(box(h, b, a, h, c[2], INK, 2)); o.push(box(h + a, b, h, h, c[3], INK, 2)); o.push(box(h + a + h, b, a, h, c[4], INK, 2)); o.push(box(h, b + h, a, b, c[5], INK, 2)); }
    else if (k === 'cyl') { var r = s * 0.5; o.push(box(0, r * 2, Math.PI * 2 * r, s * 1.4, c[1], INK, 2)); o.push(circ(r + 10, r, r, c[0], INK, 2)); o.push(circ(r + 10, r * 2 + s * 1.4 + r, r, c[0], INK, 2)); }
    else if (k === 'cone') { var R = s * 1.4, rr = s * 0.5, ang = 360 * rr / R; o.push(sector(R, R, R, 90 - ang / 2, 90 + ang / 2, c[4], INK)); o.push(circ(R * 2 + 30, R * 0.5, rr, c[1], INK, 2)); }
    else { o.push(box(s, s, s, s, c[0], INK, 2)); o.push(poly([[s, s], [2 * s, s], [1.5 * s, 0]], c[1], INK, 2)); o.push(poly([[s, 2 * s], [2 * s, 2 * s], [1.5 * s, 3 * s]], c[2], INK, 2)); o.push(poly([[s, s], [s, 2 * s], [0, 1.5 * s]], c[3], INK, 2)); o.push(poly([[2 * s, s], [2 * s, 2 * s], [3 * s, 1.5 * s]], c[4], INK, 2)); }
    return o;
  });
  add('tangram', '幾何', '七巧板', '🧩', 'pieces', [P('size', '邊長', 'int', 320, 120, 600)], '七片可單獨旋轉、翻面、拼組。', function (p) {
    var u = p.size / 4, def = [[[0, 0], [4, 0], [2, 2]], [[0, 0], [2, 2], [0, 4]], [[4, 2], [4, 4], [2, 4]], [[0, 4], [1, 3], [2, 4]], [[2, 2], [3, 1], [3, 3]], [[2, 2], [3, 3], [2, 4], [1, 3]], [[4, 0], [4, 2], [3, 3], [3, 1]]];
    var cols = ['#FFFFADAD', '#FFA2D2FF', '#FFB5EAD7', '#FFFDFFB6', '#FFFFD6A5', '#FFCDB4DB', '#FFBDB2FF'], o = [];
    for (var i = 0; i < 7; i++) o.push(poly(def[i].map(function (q) { return [q[0] * u, q[1] * u]; }), cols[i], INK, 1.5));
    return o;
  });
  add('pattern', '幾何', '圖形拼組積木', '⬡', 'pieces', [P('tri', '正三角形', 'int', 4, 0, 12), P('sq', '正方形', 'int', 3, 0, 12), P('hex', '正六邊形', 'int', 2, 0, 12), P('rho', '菱形', 'int', 2, 0, 12), P('trap', '梯形', 'int', 2, 0, 12)], '邊長相同的積木，可旋轉對齊拼組。', function (p) {
    var o = [], s = 60, x = 0, i, h3 = s * 0.866;
    for (i = 0; i < p.tri; i++) { o.push(poly([[x + s / 2, 0], [x + s, h3], [x, h3]], '#FFB5EAD7', INK, 1.5)); x += s + 8; }
    for (i = 0; i < p.sq; i++) { o.push(poly([[x, 0], [x + s, 0], [x + s, s], [x, s]], '#FFFFD6A5', INK, 1.5)); x += s + 8; }
    for (i = 0; i < p.hex; i++) { o.push(poly([[x + s / 2, 0], [x + s * 1.5, 0], [x + 2 * s, h3], [x + s * 1.5, 2 * h3], [x + s / 2, 2 * h3], [x, h3]], '#FFFDFFB6', INK, 1.5)); x += 2 * s + 8; }
    for (i = 0; i < p.rho; i++) { o.push(poly([[x + s / 2, 0], [x + s * 1.5, 0], [x + s, h3], [x, h3]], '#FFA2D2FF', INK, 1.5)); x += s * 1.5 + 8; }
    for (i = 0; i < p.trap; i++) { o.push(poly([[x + s / 2, 0], [x + s * 1.5, 0], [x + 2 * s, h3], [x, h3]], '#FFFFADAD', INK, 1.5)); x += 2 * s + 8; }
    if (!o.length) o.push(poly([[0, 0], [s, 0], [s, s], [0, s]], '#FFFFD6A5', INK, 1.5));
    return o;
  });
  add('symmetry', '幾何', '線對稱與點對稱（畫圖）', '🦋', 'interactive', [P('kind', '種類', 'sel', 'line', 0, 0, [['line', '線對稱'], ['point', '點對稱']]), P('axis', '對稱軸方向（線對稱）', 'sel', 'v', 0, 0, [['v', '垂直線'], ['h', '水平線'], ['d1', '斜線 ╲'], ['d2', '斜線 ╱']]), P('size', '底板大小', 'int', 360, 200, 640)], '在底板內用「畫筆」畫圖，會自動畫出線對稱／點對稱的圖形；可隨時切換種類。', function (p) {
    var s = p.size, o = [], c = s / 2, dash = function (it) { it.Dash = 'dash'; return it; };
    o.push(box(0, 0, s, s, WHITE, '#FFB8A9E8', 2));
    if (p.kind === 'point') {
      o.push(dash(line(0, c, s, c, '#FFD9CFF5', 1.5))); o.push(dash(line(c, 0, c, s, '#FFD9CFF5', 1.5)));
      o.push(circ(c, c, 6, RED, WHITE, 1.5)); o.push(text(c + 14, c - 12, 'O', 16, RED, true));
    } else {
      var a = { v: [c, 0, c, s], h: [0, c, s, c], d1: [0, 0, s, s], d2: [0, s, s, 0] }[p.axis];
      o.push(dash(line(a[0], a[1], a[2], a[3], RED, 2.5)));
      o.push(text(p.axis === 'h' ? s - 40 : (p.axis === 'v' ? c + 34 : s - 40), p.axis === 'h' ? c - 14 : (p.axis === 'v' ? 14 : 16), '對稱軸', 13, RED, true));
    }
    o.push(text(c, s - 14, '用畫筆在框內畫圖，會自動出現' + (p.kind === 'point' ? '點對稱' : '線對稱') + '的圖形', 13, SUB));
    return o;
  });
  add('angle', '幾何', '角度標記', '∠', 'rigid', [P('deg', '角度', 'int', 60, 1, 359), P('r', '邊長', 'int', 160, 60, 360), P('lab', '顯示度數', 'bool', true)], '兩條邊＋弧線＋度數（90° 顯示直角記號）。', function (p) {
    var r = p.r, o = [], a = p.deg;
    o.push(line(0, 0, r, 0, INK, 3)); o.push(line(0, 0, r * Math.cos(a * RAD), -r * Math.sin(a * RAD), INK, 3));
    if (a === 90) o.push(poly([[24, 0], [24, -24], [0, -24]], null, RED, 2, true));
    else o.push(poly(arcPts(0, 0, r * 0.22, 0, a, Math.max(4, Math.ceil(a / 6))), null, RED, 2, true));
    if (p.lab) o.push(text(r * 0.4 * Math.cos(a / 2 * RAD), -r * 0.4 * Math.sin(a / 2 * RAD), a + '°', 16, RED, true));
    o.push(circ(0, 0, 4, INK));
    return o;
  });
  add('geomarks', '幾何', '幾何標示（平行、垂直、等長…）', '∥', 'rigid', [P('kind', '種類', 'sel', 'para', 0, 0, [['para', '平行線 ∥'], ['perp', '垂直 ⊥'], ['equal', '等長記號'], ['right', '直角記號'], ['arrow', '方向箭頭'], ['dim', '長度標註']])], '常用的標示符號。', function (p) {
    var o = [], k = p.kind;
    if (k === 'para') { o.push(line(0, 0, 180, 0, INK, 3)); o.push(line(0, 50, 180, 50, INK, 3)); o.push(poly([[84, -8], [96, 0], [84, 8]], null, RED, 2, true)); o.push(poly([[84, 42], [96, 50], [84, 58]], null, RED, 2, true)); }
    else if (k === 'perp') { o.push(line(0, 100, 180, 100, INK, 3)); o.push(line(90, 0, 90, 100, INK, 3)); o.push(poly([[90 + 18, 100], [90 + 18, 82], [90, 82]], null, RED, 2, true)); }
    else if (k === 'equal') { o.push(line(0, 0, 120, 0, INK, 3)); o.push(line(0, 40, 120, 40, INK, 3)); o.push(line(58, -8, 62, 8, RED, 2.5)); o.push(line(58, 32, 62, 48, RED, 2.5)); o.push(line(66, -8, 70, 8, RED, 2.5)); o.push(line(66, 32, 70, 48, RED, 2.5)); }
    else if (k === 'right') { o.push(line(0, 100, 120, 100, INK, 3)); o.push(line(0, 0, 0, 100, INK, 3)); o.push(poly([[26, 100], [26, 74], [0, 74]], null, RED, 2, true)); }
    else if (k === 'arrow') { o.push(line(0, 0, 160, 0, RED, 4, true)); }
    else { o.push(line(0, 20, 200, 20, INK, 2.5)); o.push(line(0, 8, 0, 32, INK, 2.5)); o.push(line(200, 8, 200, 32, INK, 2.5)); o.push(text(100, 0, '? cm', 16, RED, true)); }
    return o;
  });

  /* ================= 四、統計、函數與機率 ================= */
  function chartFrame(o, W, H, maxV, title, cats) {
    var i, segs = [];
    o.push(box(-50, -44, W + 80, H + 96, WHITE, null));
    if (title) o.push(text(W / 2, -26, title, 18, INK, true));
    for (i = 0; i <= 5; i++) { var y = H - H * i / 5; segs.push([0, y, W, y]); o.push(text(-24, y, Math.round(maxV * i / 5 * 10) / 10, 12, INK)); }
    o.push(multi(segs, '#FFDDD6EE', 1)); o.push(line(0, 0, 0, H, INK, 2)); o.push(line(0, H, W, H, INK, 2));
  }
  function niceMax(m) { var e = Math.pow(10, Math.floor(Math.log(Math.max(m, 1)) / Math.LN10)), b = m / e; return (b <= 1 ? 1 : b <= 2 ? 2 : b <= 5 ? 5 : 10) * e; }
  add('bar', '統計與機率', '長條圖', '📊', 'interactive', [P('data', '資料（名稱:數值，逗號分隔）', 'text', '蘋果:5,香蕉:3,橘子:7,葡萄:4'), P('title', '標題', 'text', '水果數量'), P('w', '圖寬', 'int', 360, 200, 700)], '輸入資料即自動畫出。', function (p) {
    var d = parseData(p.data), o = [], H = 220, mx = niceMax(Math.max.apply(null, d.map(function (q) { return q[1]; }))), bw = p.w / d.length;
    chartFrame(o, p.w, H, mx, p.title, d);
    d.forEach(function (q, i) { var h = H * q[1] / mx; o.push(box(i * bw + bw * 0.18, H - h, bw * 0.64, h, PAL[i % PAL.length], INK, 1.5)); o.push(text(i * bw + bw / 2, H + 16, q[0], 14, INK)); o.push(text(i * bw + bw / 2, H - h - 10, q[1], 13, INK, true)); });
    return o;
  });
  add('line', '統計與機率', '折線圖', '📈', 'interactive', [P('data', '資料（名稱:數值，逗號分隔）', 'text', '一月:12,二月:18,三月:15,四月:25,五月:22'), P('title', '標題', 'text', '每月變化'), P('w', '圖寬', 'int', 380, 200, 700)], '輸入資料即自動畫出。', function (p) {
    var d = parseData(p.data), o = [], H = 220, mx = niceMax(Math.max.apply(null, d.map(function (q) { return q[1]; }))), step = p.w / d.length, pts = [];
    chartFrame(o, p.w, H, mx, p.title, d);
    d.forEach(function (q, i) { pts.push([i * step + step / 2, H - H * q[1] / mx]); });
    if (pts.length > 1) o.push(poly(pts, null, '#FF2E8BEF', 3, true));
    d.forEach(function (q, i) { o.push(circ(pts[i][0], pts[i][1], 5, RED, WHITE, 1.5)); o.push(text(pts[i][0], H + 16, q[0], 14, INK)); o.push(text(pts[i][0], pts[i][1] - 14, q[1], 13, INK, true)); });
    return o;
  });
  add('pie', '統計與機率', '圓餅圖', '🥧', 'interactive', [P('data', '資料（名稱:數值，逗號分隔）', 'text', '甲:40,乙:30,丙:20,丁:10'), P('title', '標題', 'text', '')], '依比例自動切塊並標示百分比。', function (p) {
    var d = parseData(p.data), o = [], R = 120, tot = d.reduce(function (s, q) { return s + q[1]; }, 0) || 1, a = 90;
    d.forEach(function (q, i) { var sw = q[1] / tot * 360; o.push(sector(R, R, R, a - sw, a, PAL[i % PAL.length], INK)); var m = (a - sw / 2) * RAD; o.push(text(R + R * 0.62 * Math.cos(m), R - R * 0.62 * Math.sin(m), q[0] + ' ' + Math.round(q[1] / tot * 1000) / 10 + '%', 13, INK, true)); a -= sw; });
    if (p.title) o.push(text(R, -20, p.title, 18, INK, true));
    return o;
  });
  add('freq', '統計與機率', '次數分配表', '▤', 'interactive', [P('data', '資料（名稱:次數）', 'text', '甲:5,乙:8,丙:3'), P('tally', '顯示劃記', 'bool', true)], '含正字／劃記欄與總計。', function (p) {
    var d = parseData(p.data), tot = d.reduce(function (s, q) { return s + q[1]; }, 0);
    return [table(d.length + 2, p.tally ? 3 : 2, 110, 36, function (r, c) {
      if (r === 0) return { t: ['項目', '次數', '劃記'][c], f: '#FFCDB4DB', b: true, s: 16 };
      if (r === d.length + 1) return { t: c === 0 ? '合計' : c === 1 ? tot : '', f: '#FFFFF3B8', b: true, s: 16 };
      var q = d[r - 1]; if (c === 0) return { t: q[0], s: 16 }; if (c === 1) return { t: q[1], s: 16 };
      var n = q[1], s = ''; while (n >= 5) { s += '𝍸'; n -= 5; } s += '|'.repeat(n); return { t: s, s: 14 };
    })];
  });
  add('func', '統計與機率', '函數圖形', '〜', 'interactive', [P('type', '函數', 'sel', 'quad', 0, 0, [['lin', 'y = a x + b'], ['quad', 'y = a x² + b x + c'], ['abs', 'y = a|x| + b'], ['sqrt', 'y = a√x + b'], ['inv', 'y = a / x + b']]), P('a', 'a', 'num', 1, -10, 10), P('b', 'b', 'num', 0, -10, 10), P('c', 'c', 'num', -2, -10, 10), P('n', '座標範圍 ±n', 'int', 6, 2, 12)], '輸入係數即時畫出圖形。', function (p) {
    var o = MT_coordOnly(p.n), n = p.n, c = 36, ox = n * c, oy = n * c, f, pts = [], x, segs = [];
    f = { lin: function (x) { return p.a * x + p.b; }, quad: function (x) { return p.a * x * x + p.b * x + p.c; }, abs: function (x) { return p.a * Math.abs(x) + p.b; }, sqrt: function (x) { return x < 0 ? NaN : p.a * Math.sqrt(x) + p.b; }, inv: function (x) { return x === 0 ? NaN : p.a / x + p.b; } }[p.type];
    var curves = [[]];
    for (x = -n; x <= n + 1e-9; x += 0.05) { var y = f(x); if (isNaN(y) || Math.abs(y) > n * 1.05) { if (curves[curves.length - 1].length) curves.push([]); continue; } curves[curves.length - 1].push([ox + x * c, oy - y * c]); }
    curves.forEach(function (cv) { if (cv.length > 1) o.push(poly(cv, null, RED, 3, true)); });
    return o;
  });
  function MT_coordOnly(n) { return T.filter(function (t) { return t.id === 'coord'; })[0].gen({ n: n, cell: 36, quad: 'all', grid: true, nums: true }); }
  add('spinner', '統計與機率', '轉盤', '🎡', 'interactive', [P('n', '分成幾格', 'int', 6, 2, 12), P('labels', '各格文字（逗號，可留空=1..n）', 'text', ''), P('ang', '指針角度', 'int', 30, 0, 359)], '設定指針角度，模擬轉盤結果。', function (p) {
    var R = 130, o = [], per = 360 / p.n, ls = String(p.labels).split(/[,，]/), i;
    for (i = 0; i < p.n; i++) { var a0 = 90 - i * per; o.push(sector(R, R, R, a0 - per, a0, PAL[i % PAL.length], INK)); var m = (a0 - per / 2) * RAD; o.push(text(R + R * 0.66 * Math.cos(m), R - R * 0.66 * Math.sin(m), (ls[i] && ls[i].trim()) || (i + 1), 20, INK, true)); }
    var a = (90 - p.ang) * RAD;
    o.push(line(R, R, R + (R + 14) * Math.cos(a), R - (R + 14) * Math.sin(a), INK, 6, true)); o.push(circ(R, R, 12, RED, WHITE, 2));
    return o;
  });
  add('coinflip', '統計與機率', '硬幣（正反面）', '🪙', 'interactive', [P('face', '面', 'sel', 'h', 0, 0, [['h', '正面'], ['t', '反面']]), P('n', '個數', 'int', 1, 1, 6)], '設定正反面。', function (p) {
    var o = [], i; for (i = 0; i < p.n; i++) { var c = circ(40 + i * 96, 40, 40, p.face === 'h' ? GOLD : SILVER, INK, 3); c.Runs = [{ Text: p.face === 'h' ? '正' : '反', Size: 34, Color: INK, Bold: true }]; c.Align = 'ctr'; c.Anchor = 'ctr'; c.Insets = [0, 0, 0, 0]; c.Wrap = false; o.push(c); }
    return o;
  });
  add('tree', '統計與機率', '機率樹狀圖', '🌳', 'rigid', [P('lv', '層數', 'int', 2, 1, 3), P('br', '每層分支', 'int', 2, 2, 4), P('lab', '分支標籤（逗號，如 正,反）', 'text', '正,反')], '樹狀圖模板，可標示分支文字。', function (p) {
    var o = [], ls = String(p.lab).split(/[,，]/), gx = 150, gy = 46, tot = Math.pow(p.br, p.lv);
    var rec = function (x, y, lv, span) { if (lv === p.lv) return; for (var i = 0; i < p.br; i++) { var cy = y - span / 2 + span / p.br * (i + 0.5), cx = x + gx; o.push(line(x, y, cx, cy, INK, 2)); o.push(text((x + cx) / 2, (y + cy) / 2 - 12, (ls[i] || '').trim(), 14, RED, true)); o.push(circ(cx, cy, 5, INK)); rec(cx, cy, lv + 1, span / p.br); } };
    var H = tot * gy; o.push(circ(0, H / 2, 6, RED)); rec(0, H / 2, 0, H);
    return o;
  });
  add('ratio', '統計與機率', '比例長條', '▰', 'pieces', [P('a', '甲', 'int', 3, 1, 20), P('b', '乙', 'int', 5, 1, 20), P('u', '每份寬', 'int', 44, 20, 80)], '兩列等寬方塊，表示 a ： b。', function (p) {
    var o = [], i; for (i = 0; i < p.a; i++) o.push(box(i * p.u, 0, p.u, 44, '#FFA2D2FF', INK, 2)); for (i = 0; i < p.b; i++) o.push(box(i * p.u, 54, p.u, 44, '#FFFFD6A5', INK, 2));
    o.push(text(-26, 22, '甲', 16, INK, true)); o.push(text(-26, 76, '乙', 16, INK, true)); o.push(text(Math.max(p.a, p.b) * p.u / 2, 124, p.a + ' ： ' + p.b, 20, RED, true));
    return o;
  });
  add('venn', '統計與機率', '文氏圖', '◎', 'rigid', [P('n', '圓數', 'sel', 2, 0, 0, [[2, '兩個圓'], [3, '三個圓']]), P('labs', '標題（逗號）', 'text', 'A,B,C')], '含集合標題，可再加文字物件。', function (p) {
    var o = [], ls = String(p.labs).split(/[,，]/), r = 100;
    var cs = Number(p.n) === 2 ? [[r, r], [r * 1.8, r]] : [[r, r], [r * 1.8, r], [r * 1.4, r * 1.8]], cols = ['#66FFADAD', '#66A2D2FF', '#66B5EAD7'];
    cs.forEach(function (c, i) { o.push(circ(c[0], c[1], r, cols[i], INK, 2)); });
    cs.forEach(function (c, i) { o.push(text(c[0] + (i === 0 ? -r * 0.6 : i === 1 ? r * 0.6 : 0), c[1] + (i === 2 ? r * 0.6 : -r * 0.6), (ls[i] || '').trim(), 20, INK, true)); });
    return o;
  });
  add('symbol', '統計與機率', '數學符號', '±', 'pieces', [P('sym', '符號', 'sel', '＋', 0, 0, sel(['＋', '－', '×', '÷', '＝', '≠', '＜', '＞', '≤', '≥', '≈', '±', '√', 'π', '∞', '°', '％', '²', '³', '∠', '△', '⊥', '∥', '∵', '∴', '½', '⅓', '¼', '→', '∈'])), P('size', '大小', 'int', 60, 20, 200)], '一次插入一個符號（文字物件，可再改字型大小與顏色）。', function (p) {
    var t = text(p.size, p.size, p.sym, p.size, INK, true); return [t];
  });

  /* ===== 擴充：多路徑、小工具 ===== */
  function paths(subs, fill, stroke, sw) {
    var all = [], j; subs.forEach(function (s) { all = all.concat(s.pts); });
    var bb = bounds(all), d = '';
    subs.forEach(function (s) { for (j = 0; j < s.pts.length; j++) d += (j ? 'L ' : 'M ') + f1((s.pts[j][0] - bb[0]) / bb[2] * 100) + ',' + f1((s.pts[j][1] - bb[1]) / bb[3] * 100) + ' '; if (s.closed) d += 'Z '; });
    return { Geom: 'rect', PathData: d, X: bb[0], Y: bb[1], W: bb[2], H: bb[3], Fill: fill ? { Color: fill } : null, Stroke: stroke || null, StrokeW: stroke ? (sw || 1.5) : 0 };
  }
  function lab(it, str, size, col, anchor) { it.Runs = [{ Text: str, Size: size, Color: col || INK, Bold: true }]; it.Align = 'ctr'; it.Anchor = anchor || 'ctr'; it.Insets = [0, 0, 0, 0]; it.Wrap = false; return it; }
  function shuffle(arr, seed) { var a = arr.slice(), s = seed || 7, i, j, t; for (i = a.length - 1; i > 0; i--) { s = (s * 9301 + 49297) % 233280; j = Math.floor(s / 233280 * (i + 1)); t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

  /* ================= 國語 ================= */
  add('zhuyin', '國語', '注音符號表', 'ㄅ', 'rigid', [P('kind', '範圍', 'sel', 'all', 0, 0, [['all', '全部（聲母＋韻母）'], ['init', '聲母'], ['fin', '韻母']]), P('cols', '每列個數', 'int', 11, 4, 21), P('cell', '格子大小', 'int', 56, 36, 90)], '37 個注音符號：聲母（粉紅）、介音（黃）、韻母（藍）。', function (p) {
    var ini = 'ㄅㄆㄇㄈㄉㄊㄋㄌㄍㄎㄏㄐㄑㄒㄓㄔㄕㄖㄗㄘㄙ'.split(''), med = 'ㄧㄨㄩ'.split(''), fin = 'ㄚㄛㄜㄝㄞㄟㄠㄡㄢㄣㄤㄥㄦ'.split('');
    var L = [].concat(p.kind !== 'fin' ? ini.map(function (c) { return [c, '#FFFFC8DD']; }) : [], p.kind !== 'init' ? med.map(function (c) { return [c, '#FFFDFFB6']; }).concat(fin.map(function (c) { return [c, '#FFBDE0FE']; })) : []);
    return [table(Math.ceil(L.length / p.cols), p.cols, p.cell, p.cell, function (r, c) { var q = L[r * p.cols + c]; return q ? { t: q[0], f: q[1], s: p.cell * 0.5, b: true } : { f: WHITE }; })];
  });
  add('strokes', '國語', '基本筆畫表', '㇀', 'rigid', [P('cell', '字體大小', 'int', 30, 18, 60)], '橫、豎、撇、捺、點、提、橫折、豎鉤與例字。', function (p) {
    var d = [['名稱', '筆畫', '例字'], ['橫', '一', '二、土'], ['豎', '丨', '中、十'], ['撇', '丿', '人、千'], ['捺', '㇏', '人、大'], ['點', '丶', '六、不'], ['提', '㇀', '冰、地'], ['橫折', '㇕', '口、日'], ['豎鉤', '亅', '小、水']];
    return [table(d.length, 3, p.cell * 3, p.cell * 1.6, function (r, c) { return { t: d[r][c], f: r === 0 ? '#FFCDB4DB' : (c === 1 ? '#FFFFF3B8' : WHITE), b: r === 0 || c === 1, s: c === 1 && r ? p.cell * 1.2 : p.cell * 0.7 }; })];
  });
  add('tianzi', '國語', '田字格／米字格', '田', 'rigid', [P('kind', '格式', 'sel', 'tian', 0, 0, [['tian', '田字格'], ['mi', '米字格'], ['hui', '回宮格'], ['plain', '空白方格']]), P('cols', '直欄數', 'int', 6, 1, 14), P('rows', '橫列數', 'int', 3, 1, 8), P('cell', '格子大小', 'int', 96, 50, 180), P('chars', '範字（依序放入格中）', 'text', ''), P('guide', '範字顏色', 'sel', '#FFC9C9D1', 0, 0, [['#FFC9C9D1', '淡灰（描寫用）'], ['#FF4A4458', '深色（示範用）']])], '可填入範字當描寫底稿。', function (p) {
    var o = [], c = p.cell, W = p.cols * c, H = p.rows * c, r, k, solid = [], dash = [], ch = p.chars.replace(/\s/g, '').split('');
    o.push(box(0, 0, W, H, WHITE, null));
    for (r = 0; r <= p.rows; r++) solid.push([0, r * c, W, r * c]); for (k = 0; k <= p.cols; k++) solid.push([k * c, 0, k * c, H]);
    for (r = 0; r < p.rows; r++) for (k = 0; k < p.cols; k++) {
      var x = k * c, y = r * c;
      if (p.kind === 'tian' || p.kind === 'mi') { dash.push([x + c / 2, y, x + c / 2, y + c]); dash.push([x, y + c / 2, x + c, y + c / 2]); }
      if (p.kind === 'mi') { dash.push([x, y, x + c, y + c]); dash.push([x + c, y, x, y + c]); }
      if (p.kind === 'hui') { dash.push([x + c * .25, y + c * .25, x + c * .75, y + c * .25]); dash.push([x + c * .25, y + c * .75, x + c * .75, y + c * .75]); dash.push([x + c * .25, y + c * .25, x + c * .25, y + c * .75]); dash.push([x + c * .75, y + c * .25, x + c * .75, y + c * .75]); }
    }
    o.push(multi(solid, '#FFE5484D', 2));
    if (dash.length) { var dd = multi(dash, '#FFE5484D', 1); dd.Dash = 'dash'; o.push(dd); }
    for (r = 0; r < p.rows; r++) for (k = 0; k < p.cols; k++) { var q = ch[r * p.cols + k]; if (q) o.push(text(k * c + c / 2, r * c + c / 2, q, c * 0.7, p.guide, false)); }
    return o;
  });
  add('strokeseq', '國語', '筆順練習格', '✍', 'rigid', [P('ch', '範字', 'text', '永'), P('n', '步驟格數', 'int', 8, 2, 16), P('cell', '格子大小', 'int', 84, 50, 140)], '左邊大範字，右邊依序寫第 1、2、3… 筆的田字格。', function (p) {
    var o = [], c = p.cell, i, dash = [], solid = [];
    o.push(box(0, 0, c * 1.6, c * 1.6, WHITE, '#FFE5484D', 2)); o.push(text(c * 0.8, c * 0.8, p.ch.charAt(0) || '', c * 1.2, INK, true));
    var x0 = c * 1.9; o.push(box(x0, 0, p.n * c, c, WHITE, null));
    for (i = 0; i <= p.n; i++) solid.push([x0 + i * c, 0, x0 + i * c, c]); solid.push([x0, 0, x0 + p.n * c, 0]); solid.push([x0, c, x0 + p.n * c, c]);
    for (i = 0; i < p.n; i++) { dash.push([x0 + i * c + c / 2, 0, x0 + i * c + c / 2, c]); dash.push([x0 + i * c, c / 2, x0 + i * c + c, c / 2]); }
    o.push(multi(solid, '#FFE5484D', 2)); var dd = multi(dash, '#FFE5484D', 1); dd.Dash = 'dash'; o.push(dd);
    for (i = 0; i < p.n; i++) o.push(text(x0 + i * c + 11, 11, i + 1, 13, SUB));
    return o;
  });

  /* ================= 英語 ================= */
  add('fourline', '英語', '四線三格', '𝐀', 'rigid', [P('rows', '行數', 'int', 5, 1, 12), P('w', '寬度', 'int', 640, 240, 1100), P('h', '每行高度', 'int', 72, 40, 130), P('txt', '範例文字（寫在第一行）', 'text', '')], '英文書寫用的四條線三個格。', function (p) {
    var o = [], g = p.h / 3, r, top = [], mid = [], base = [], bot = [];
    for (r = 0; r < p.rows; r++) { var y = r * (p.h + 26); top.push([0, y, p.w, y]); mid.push([0, y + g, p.w, y + g]); base.push([0, y + 2 * g, p.w, y + 2 * g]); bot.push([0, y + 3 * g, p.w, y + 3 * g]); }
    o.push(multi(top, '#FF9AA3B5', 1.5)); var m = multi(mid, '#FF2E8BEF', 1.5); m.Dash = 'dash'; o.push(m); o.push(multi(base, '#FFE5484D', 2)); o.push(multi(bot, '#FF9AA3B5', 1.5));
    if (p.txt) { var t = text(p.w / 2, g, p.txt, g * 1.7, '#FF6B6B7A', false); t.Align = 'l'; t.X = 10; t.W = p.w - 20; t.Y = 2 * g - g * 1.9; t.H = g * 1.9; t.Anchor = 'b'; t.Runs[0].Size = Math.round(g * 1.7); o.push(t); }
    return o;
  });
  add('lettercards', '英語', '字母卡', '🔤', 'pieces', [P('word', '單字／字母', 'text', 'Apple'), P('mode', '大小寫', 'sel', 'asis', 0, 0, [['asis', '照輸入'], ['up', '全大寫'], ['low', '全小寫']]), P('size', '卡片大小', 'int', 84, 50, 160), P('vowel', '母音用不同顏色', 'bool', true)], '每個字母一張卡片，可拖動排列拼字。', function (p) {
    var s = p.word, o = [], i, x = 0; if (p.mode === 'up') s = s.toUpperCase(); if (p.mode === 'low') s = s.toLowerCase();
    for (i = 0; i < s.length; i++) { var ch = s.charAt(i); if (ch === ' ') { x += p.size * 0.5; continue; } var v = p.vowel && 'aeiouAEIOU'.indexOf(ch) >= 0; o.push(lab(rrect(x, 0, p.size, p.size * 1.15, v ? '#FFFFC8DD' : '#FFBDE0FE', INK, 2), ch, p.size * 0.7, INK)); x += p.size + 10; }
    if (!o.length) o.push(lab(rrect(0, 0, p.size, p.size, '#FFBDE0FE', INK, 2), 'A', p.size * .7));
    return o;
  });

  /* ================= 自然 ================= */
  var EL = 'H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og'.split(' ');
  var ECAT = [['alk', '鹼金屬', '#FFFFADAD'], ['alke', '鹼土金屬', '#FFFFD6A5'], ['tm', '過渡金屬', '#FFFDFFB6'], ['ptm', '貧金屬', '#FFCAFFBF'], ['mtl', '類金屬', '#FFB5EAD7'], ['nm', '非金屬', '#FFA2D2FF'], ['hal', '鹵素', '#FFBDB2FF'], ['ng', '惰性氣體', '#FFFFC8DD'], ['lan', '鑭系', '#FFE8D5F5'], ['act', '錒系', '#FFF5D5E8']];
  function ecat(n) {
    var s = EL[n - 1], has = function (l) { return l.split(' ').indexOf(s) >= 0; };
    if (has('Li Na K Rb Cs Fr')) return 'alk'; if (has('Be Mg Ca Sr Ba Ra')) return 'alke';
    if (n >= 57 && n <= 71) return 'lan'; if (n >= 89 && n <= 103) return 'act';
    if ((n >= 21 && n <= 30) || (n >= 39 && n <= 48) || (n >= 72 && n <= 80) || (n >= 104 && n <= 112)) return 'tm';
    if (has('F Cl Br I At Ts')) return 'hal'; if (has('He Ne Ar Kr Xe Rn Og')) return 'ng';
    if (has('B Si Ge As Sb Te Po')) return 'mtl'; if (has('H C N O P S Se')) return 'nm';
    return 'ptm';
  }
  function epos(n) {
    if (n === 1) return [0, 0]; if (n === 2) return [0, 17];
    if (n <= 4) return [1, n - 3]; if (n <= 10) return [1, n + 7]; if (n <= 12) return [2, n - 11]; if (n <= 18) return [2, n - 1];
    if (n <= 36) return [3, n - 19]; if (n <= 54) return [4, n - 37];
    if (n <= 56) return [5, n - 55]; if (n <= 71) return [8, n - 57 + 2]; if (n <= 86) return [5, n - 72 + 3];
    if (n <= 88) return [6, n - 87]; if (n <= 103) return [9, n - 89 + 2]; return [6, n - 104 + 3];
  }
  add('periodic', '自然', '週期表', '⚗', 'interactive', [P('hl', '突顯類別', 'sel', 'all', 0, 0, [['all', '全部上色']].concat(ECAT.map(function (c) { return [c[0], c[1]]; }))), P('cw', '格寬', 'int', 52, 30, 80), P('num', '顯示原子序', 'bool', true)], '118 個元素，依類別上色；可只突顯某一類。', function (p) {
    var grid = [], r, c, n; for (r = 0; r < 10; r++) { grid.push([]); for (c = 0; c < 18; c++) grid[r].push(null); }
    for (n = 1; n <= 118; n++) { var ps = epos(n); grid[ps[0]][ps[1]] = n; }
    var col = {}; ECAT.forEach(function (e) { col[e[0]] = e[2]; });
    return [table(10, 18, p.cw, p.cw * 0.9, function (r, c) {
      var n = grid[r][c]; if (!n) return { f: null };
      var cat = ecat(n), on = p.hl === 'all' || p.hl === cat;
      return { t: (p.num ? n + '\n' : '') + EL[n - 1], f: on ? col[cat] : '#FFF1F1F4', c: on ? INK : '#FFB5B5C0', s: p.cw * 0.28, b: true };
    })];
  });
  add('circuit', '自然', '電路元件', '🔌', 'pieces', [P('battery', '電池', 'bool', true), P('bulb', '燈泡', 'bool', true), P('switch', '開關', 'bool', true), P('resistor', '電阻', 'bool', true), P('ammeter', '電流計 A', 'bool', true), P('voltmeter', '電壓計 V', 'bool', true), P('wire', '導線', 'bool', true), P('size', '元件寬度', 'int', 130, 90, 220)], '每個元件一張可拖動的符號卡，拼成電路圖。', function (p) {
    var o = [], w = p.size, h = w * 0.55, x = 0, cy = h * 0.42, W = function (v) { return v * w / 100; };
    var cc = function (a, b) { return [x + W(a), cy + b]; };
    function card(sub, name, ch) {
      var it = paths(sub, null, INK, 3); var bx = x, by = 0;
      it.X = bx; it.Y = 0; it.W = w; it.H = h + 24;
      sub.forEach(function (s) { s.pts.forEach(function (q) { }); });
      it.Runs = [{ Text: name, Size: 15, Color: SUB, Bold: true }]; it.Align = 'ctr'; it.Anchor = 'b'; it.Insets = [0, 0, 0, 0]; it.Wrap = false;
      // 把路徑座標重新對應到固定的卡片範圍
      var all = []; sub.forEach(function (s) { all = all.concat(s.pts); }); var bb = bounds(all), d = '';
      sub.forEach(function (s) { for (var j = 0; j < s.pts.length; j++) d += (j ? 'L ' : 'M ') + f1((s.pts[j][0] - bx) / w * 100) + ',' + f1((s.pts[j][1]) / (h + 24) * 100) + ' '; if (s.closed) d += 'Z '; });
      it.PathData = d;
      o.push(it); if (ch) o.push(text(bx + w / 2, cy, ch, 24, INK, true));
      x += w + 24;
    }
    function circle(cx0) { return arcPts(x + W(cx0), cy, W(16), 0, 360, 24); }
    if (p.battery) card([{ pts: [cc(0, 0), cc(40, 0)] }, { pts: [cc(40, -22), cc(40, 22)] }, { pts: [cc(52, -12), cc(52, 12)] }, { pts: [cc(52, 0), cc(100, 0)] }], '電池');
    if (p.bulb) card([{ pts: [cc(0, 0), cc(34, 0)] }, { pts: circle(50), closed: true }, { pts: [cc(39, -11), cc(61, 11)] }, { pts: [cc(39, 11), cc(61, -11)] }, { pts: [cc(66, 0), cc(100, 0)] }], '燈泡');
    if (p.switch) card([{ pts: [cc(0, 0), cc(30, 0)] }, { pts: [cc(30, 0), cc(68, -22)] }, { pts: [cc(72, 0), cc(100, 0)] }], '開關');
    if (p.resistor) card([{ pts: [cc(0, 0), cc(25, 0), cc(31, -14), cc(41, 14), cc(51, -14), cc(61, 14), cc(69, 0), cc(100, 0)] }], '電阻');
    if (p.ammeter) card([{ pts: [cc(0, 0), cc(34, 0)] }, { pts: circle(50), closed: true }, { pts: [cc(66, 0), cc(100, 0)] }], '電流計', 'A');
    if (p.voltmeter) card([{ pts: [cc(0, 0), cc(34, 0)] }, { pts: circle(50), closed: true }, { pts: [cc(66, 0), cc(100, 0)] }], '電壓計', 'V');
    if (p.wire) card([{ pts: [cc(0, 0), cc(100, 0)] }], '導線');
    if (!o.length) card([{ pts: [cc(0, 0), cc(100, 0)] }], '導線');
    return o;
  });
  add('solar', '自然', '太陽系', '🪐', 'rigid', [P('orbit', '顯示軌道', 'bool', true), P('names', '顯示名稱', 'bool', true), P('size', '大小', 'int', 520, 300, 900)], '太陽與八大行星（距離與大小為示意）。', function (p) {
    var o = [], R = p.size / 2, pl = [['水星', 0.13, 4, '#FFB0A8A0'], ['金星', 0.2, 7, '#FFFFD6A5'], ['地球', 0.28, 8, '#FF4DA3FF'], ['火星', 0.36, 6, '#FFE5484D'], ['木星', 0.52, 17, '#FFE0B98A'], ['土星', 0.68, 14, '#FFF3D88B'], ['天王星', 0.82, 10, '#FF9FE3E0'], ['海王星', 0.95, 10, '#FF5B7FE8']];
    o.push(circ(R, R, R, '#FF1F1B3A', null));
    if (p.orbit) pl.forEach(function (q) { var e = circ(R, R, R * q[1], null, '#66FFFFFF', 1); e.Dash = 'dash'; o.push(e); });
    o.push(circ(R, R, Math.max(14, R * 0.09), '#FFFFB830', null)); if (p.names) o.push(text(R, R + R * 0.12, '太陽', 12, '#FFFFFFFF', true));
    pl.forEach(function (q, i) { var a = (-30 + i * 47) * RAD, x = R + R * q[1] * Math.cos(a), y = R + R * q[1] * Math.sin(a), rr = Math.max(3, q[2] * R / 260); o.push(circ(x, y, rr, q[3], null)); if (q[0] === '土星') o.push(ell(x - rr * 1.9, y - rr * 0.5, rr * 3.8, rr, null, '#FFE9D9A0', 1.5)); if (p.names) o.push(text(x, y + rr + 11, q[0], 12, '#FFFFFFFF', false)); });
    return o;
  });
  add('moon', '自然', '月相變化', '🌙', 'rigid', [P('names', '顯示名稱', 'bool', true), P('r', '月球大小', 'int', 44, 24, 80)], '新月、眉月、上弦、盈凸、滿月、虧凸、下弦、殘月。', function (p) {
    var o = [], r = p.r, nm = ['新月', '眉月', '上弦月', '盈凸月', '滿月', '虧凸月', '下弦月', '殘月'], i, t;
    for (i = 0; i < 8; i++) {
      var cx = r + i * (r * 2 + 22), cy = r, al = i * 45, wax = al <= 180, a2 = wax ? al : 360 - al, pts = [], s = wax ? 1 : -1;
      o.push(circ(cx, cy, r, '#FF2B2740', INK, 1.5));
      if (a2 > 0) { for (t = 0; t <= 24; t++) { var th = Math.PI * t / 24; pts.push([cx + s * r * Math.sin(th), cy - r * Math.cos(th)]); } for (t = 24; t >= 0; t--) { var th2 = Math.PI * t / 24; pts.push([cx + s * r * Math.cos(a2 * RAD) * Math.sin(th2), cy - r * Math.cos(th2)]); } o.push(poly(pts, '#FFFFF1B8', null)); }
      if (p.names) o.push(text(cx, 2 * r + 16, nm[i], 14, INK, true));
    }
    return o;
  });

  /* ================= 社會（地圖） ================= */
  function projTW(lon, lat) { return [(lon - 118) * 120, (26.6 - lat) * 130]; }
  function clipHalf(poly0, mid, dir) {
    var out = [], n = poly0.length, i, a, b, da, db;
    for (i = 0; i < n; i++) {
      a = poly0[i]; b = poly0[(i + 1) % n];
      da = (a[0] - mid[0]) * dir[0] + (a[1] - mid[1]) * dir[1]; db = (b[0] - mid[0]) * dir[0] + (b[1] - mid[1]) * dir[1];
      if (da <= 0) out.push(a);
      if ((da < 0 && db > 0) || (da > 0 && db < 0)) { var t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    return out;
  }
  var MARKCOL = [['#FFFFADAD', '粉紅'], ['#FFFFD6A5', '橘'], ['#FFFDFFB6', '黃'], ['#FFB5EAD7', '綠'], ['#FFA2D2FF', '藍']];
  add('map_tw', '社會', '台灣地圖', '🗾', 'pieces', [P('names', '顯示縣市名稱', 'bool', true), P('mark', '標示縣市（逗號分隔，如 高雄,台南）', 'text', ''), P('markcolor', '標示顏色', 'sel', '#FFFFADAD', 0, 0, MARKCOL), P('scale', '大小倍率', 'num', 1, 0.5, 2)], '縣市為近似分區（示意圖），每個縣市是獨立物件，可點選後在右側填色；離島另列。', function (p) {
    var out = [[25.30, 121.54], [25.13, 121.75], [25.0, 122.0], [24.6, 121.87], [24.1, 121.62], [23.5, 121.45], [23.1, 121.38], [22.75, 121.15], [22.3, 120.9], [21.9, 120.85], [22.0, 120.7], [22.4, 120.6], [22.6, 120.27], [23.0, 120.1], [23.5, 120.14], [23.85, 120.18], [24.15, 120.45], [24.4, 120.55], [24.6, 120.75], [24.85, 120.95], [25.05, 121.2], [25.18, 121.4]].map(function (q) { return projTW(q[1], q[0]); });
    var sites = [['基隆', 25.12, 121.74], ['台北', 25.07, 121.55], ['新北', 24.92, 121.62], ['桃園', 24.95, 121.2], ['新竹', 24.75, 121.02], ['苗栗', 24.52, 120.88], ['台中', 24.2, 120.85], ['彰化', 23.98, 120.45], ['南投', 23.8, 120.95], ['雲林', 23.7, 120.4], ['嘉義', 23.45, 120.5], ['台南', 23.1, 120.3], ['高雄', 22.8, 120.6], ['屏東', 22.45, 120.65], ['宜蘭', 24.65, 121.65], ['花蓮', 23.8, 121.4], ['台東', 22.95, 121.1]];
    var pj = sites.map(function (s) { return projTW(s[2], s[1]); }), mk = String(p.mark).replace(/臺/g, '台').split(/[,，\s]+/), o = [], k = p.scale;
    sites.forEach(function (s, i) {
      var cell = out.slice(), j; for (j = 0; j < sites.length; j++) { if (j === i) continue; var mid = [(pj[i][0] + pj[j][0]) / 2, (pj[i][1] + pj[j][1]) / 2]; cell = clipHalf(cell, mid, [pj[j][0] - pj[i][0], pj[j][1] - pj[i][1]]); if (cell.length < 3) break; }
      if (cell.length < 3) return;
      var on = mk.indexOf(s[0]) >= 0, it = poly(cell.map(function (q) { return [q[0] * k, q[1] * k]; }), on ? p.markcolor : PAL[i % PAL.length], INK, 1.2);
      if (p.names) lab(it, s[0], 12 * Math.max(0.8, k), INK); o.push(it);
    });
    [['澎湖', 23.57, 119.58, 20], ['金門', 24.45, 118.38, 18], ['馬祖', 26.16, 119.95, 14], ['蘭嶼', 22.05, 121.55, 12]].forEach(function (q) {
      var c = projTW(q[2], q[1]), on = mk.indexOf(q[0]) >= 0, e = ell((c[0] - q[3] / 2) * k, (c[1] - q[3] / 2) * k, q[3] * k * 1.4, q[3] * k, on ? p.markcolor : '#FFB5EAD7', INK, 1.2); o.push(e);
      if (p.names) o.push(text((c[0] + 1) * k, (c[1] + q[3] * 0.9 + 6) * k, q[0], 12, INK, true));
    });
    return o;
  });
  add('map_world', '社會', '世界地圖', '🌍', 'pieces', [P('names', '顯示洲名', 'bool', true), P('mark', '標示（逗號分隔，如 亞洲,非洲）', 'text', ''), P('markcolor', '標示顏色', 'sel', '#FFFFADAD', 0, 0, MARKCOL), P('scale', '大小倍率', 'num', 1, 0.5, 2)], '七大洲簡化輪廓（示意圖），每洲是獨立物件，可在右側填色。', function (p) {
    var C = [
      ['北美洲', '#FFFFC8DD', [[-168, 66], [-156, 71], [-130, 70], [-110, 73], [-95, 68], [-85, 66], [-80, 63], [-65, 60], [-56, 52], [-53, 47], [-66, 44], [-70, 42], [-76, 37], [-81, 31], [-80, 26], [-84, 30], [-90, 29], [-97, 26], [-97, 22], [-94, 18], [-88, 21], [-88, 16], [-84, 10], [-79, 8], [-84, 9], [-87, 13], [-92, 15], [-97, 16], [-105, 20], [-110, 24], [-112, 29], [-115, 31], [-117, 32], [-121, 35], [-124, 40], [-124, 48], [-130, 54], [-140, 60], [-150, 60], [-160, 56], [-165, 54], [-165, 60]]],
      ['', '#FFFFC8DD', [[-73, 78], [-60, 82], [-30, 83], [-20, 75], [-22, 70], [-43, 60], [-52, 65], [-58, 75]]],
      ['南美洲', '#FFFFD6A5', [[-77, 8], [-72, 12], [-62, 10], [-52, 5], [-50, 0], [-45, -2], [-35, -5], [-39, -15], [-41, -22], [-48, -26], [-53, -34], [-58, -38], [-65, -41], [-66, -47], [-69, -52], [-68, -55], [-73, -52], [-75, -45], [-73, -37], [-71, -30], [-70, -18], [-76, -14], [-81, -5], [-80, 0], [-78, 5]]],
      ['歐洲', '#FFFDFFB6', [[-10, 36], [-9, 43], [-2, 43.5], [-4, 48], [2, 51], [8, 55], [10, 57], [16, 56], [18, 60], [22, 65], [26, 70], [40, 68], [60, 69], [60, 50], [48, 46], [40, 44], [30, 46], [29, 41], [26, 40], [23, 37], [20, 40], [18, 42], [14, 45], [12, 44], [16, 38], [10, 44], [3, 43]]],
      ['非洲', '#FFB5EAD7', [[-17, 21], [-16, 29], [-10, 32], [-6, 36], [10, 37], [11, 33], [20, 32], [32, 31], [34, 28], [38, 20], [43, 12], [51, 12], [51, 2], [40, -5], [40, -16], [35, -24], [32, -29], [28, -33], [20, -35], [18, -32], [12, -18], [13, -8], [9, -1], [9, 4], [5, 5], [-8, 4], [-13, 8], [-17, 14]]],
      ['亞洲', '#FFA2D2FF', [[60, 69], [80, 73], [100, 77], [120, 73], [140, 72], [170, 70], [180, 68], [180, 64], [165, 60], [156, 51], [143, 52], [138, 46], [130, 42], [127, 39], [129, 35], [126, 34], [125, 38], [121, 40], [122, 37], [119, 35], [121, 31], [122, 29], [117, 23], [110, 21], [107, 17], [109, 11], [105, 9], [100, 13], [100, 7], [103, 1.5], [98, 8], [98, 16], [94, 17], [91, 22], [87, 21], [80, 15], [77, 8], [73, 17], [70, 21], [67, 25], [60, 25], [57, 26], [50, 30], [48, 29], [51, 25], [56, 26], [58, 22], [52, 16], [43, 13], [39, 22], [35, 28], [34, 31], [36, 36], [30, 36], [27, 37], [26, 40], [29, 41], [36, 42], [41, 41], [40, 45], [48, 46], [60, 50]]],
      ['', '#FFA2D2FF', [[130, 31], [132, 34], [136, 35], [140, 36], [142, 40], [141, 45], [145, 44], [142, 41], [141, 38], [140, 35], [135, 33]]],
      ['大洋洲', '#FFCDB4DB', [[113, -22], [114, -26], [115, -34], [118, -35], [124, -33], [131, -31], [138, -35], [141, -38], [147, -39], [150, -37], [153, -31], [153, -25], [146, -19], [142, -11], [141, -17], [136, -12], [130, -12], [126, -14], [122, -17]]],
      ['', '#FFCDB4DB', [[172, -35], [178, -38], [175, -41]]], ['', '#FFCDB4DB', [[167, -46], [174, -41], [171, -45]]], ['', '#FFFFD6A5', [[44, -25], [49, -15], [50, -12], [47, -16]]],
      ['南極洲', '#FFE8E4EE', [[-180, -72], [-150, -75], [-120, -73], [-90, -73], [-60, -65], [-40, -78], [0, -70], [40, -68], [80, -67], [120, -66], [150, -69], [180, -72], [180, -90], [-180, -90]]]
    ];
    var k = 2.4 * p.scale, mk = String(p.mark).split(/[,，\s]+/), o = [];
    C.forEach(function (c) { var on = c[0] && mk.indexOf(c[0]) >= 0, it = poly(c[2].map(function (q) { return [(q[0] + 180) * k, (90 - q[1]) * k]; }), on ? p.markcolor : c[1], INK, 1.2); if (p.names && c[0]) lab(it, c[0], 15 * Math.max(0.8, p.scale), INK); o.push(it); });
    return o;
  });

  /* ================= 遊戲：分類、排序、配對 ================= */
  function gcard(x, y, w, h, str, ans, col) { var c = lab(rrect(x, y, w, h, col || '#FFFFFFFF', INK, 2), str, Math.min(22, h * 0.45), INK); c.Ans = ans; return c; }
  function gzone(x, y, w, h, i, title) { var z = rrect(x, y, w, h, '#66' + PAL[i % PAL.length].slice(3), '#FF8C7FA8', 2); z.Dash = 'dash'; z.Zone = i; z.Locked = true; if (title) { z.Runs = [{ Text: title, Size: 20, Color: INK, Bold: true }]; z.Align = 'ctr'; z.Anchor = 't'; z.Insets = [4, 6, 4, 4]; z.Wrap = true; } return z; }
  add('classify', '遊戲', '分類遊戲', '🗂', 'pieces', [P('data', '分類：卡片（| 分隔分類，逗號分隔卡片）', 'text', '水果:蘋果,香蕉,橘子|蔬菜:菠菜,白菜,青椒'), P('w', '每個分類區寬度', 'int', 300, 180, 500), P('h', '分類區高度', 'int', 240, 140, 400)], '老師設定分類與卡片，學生拖曳歸類，按「檢查答案」自動對答案。', function (p) {
    var cats = p.data.split('|').map(function (s) { var a = s.split(/[:：]/); return [a[0].trim(), (a[1] || '').split(/[,，、]/).map(function (x) { return x.trim(); }).filter(Boolean)]; }).filter(function (c) { return c[0]; });
    if (!cats.length) cats = [['分類', ['卡片']]];
    var o = [], cards = [], gap = 18; cats.forEach(function (c, i) { o.push(gzone(i * (p.w + gap), 0, p.w, p.h, i, c[0])); c[1].forEach(function (t) { cards.push([t, i]); }); });
    var totalW = cats.length * (p.w + gap) - gap, cw = 120, ch = 46, per = Math.max(1, Math.floor((totalW + 10) / (cw + 10)));
    shuffle(cards, cards.length * 7 + 3).forEach(function (q, j) { o.push(gcard((j % per) * (cw + 10), p.h + 30 + Math.floor(j / per) * (ch + 10), cw, ch, q[0], q[1])); });
    return o;
  });
  add('sortgame', '遊戲', '排序遊戲', '🔢', 'pieces', [P('data', '依正確順序輸入（逗號分隔）', 'text', '種子發芽,長出幼苗,長大開花,結出果實'), P('w', '格子寬', 'int', 190, 100, 300)], '學生把打亂的卡片拖到編號格子，依序排好。', function (p) {
    var items = p.data.split(/[,，、]/).map(function (x) { return x.trim(); }).filter(Boolean), o = [], n = items.length, gap = 14, h = 70, i;
    for (i = 0; i < n; i++) { var z = gzone(i * (p.w + gap), 0, p.w, h + 20, i, ''); z.Runs = [{ Text: String(i + 1), Size: 18, Color: SUB, Bold: true }]; z.Align = 'l'; z.Anchor = 't'; z.Insets = [8, 4, 4, 4]; z.Wrap = false; o.push(z); }
    var cw = p.w - 20, per = Math.max(1, Math.floor((n * (p.w + gap)) / (cw + 10)));
    shuffle(items.map(function (t, k) { return [t, k]; }), n * 5 + 1).forEach(function (q, j) { o.push(gcard((j % per) * (cw + 10) + 8, 130 + Math.floor(j / per) * 62, cw, 48, q[0], q[1])); });
    return o;
  });
  add('matchgame', '遊戲', '配對遊戲（單字配對）', '🔗', 'pieces', [P('data', '配對（左=右，逗號分隔）', 'text', 'dog=狗,cat=貓,bird=鳥,fish=魚'), P('w', '卡片寬', 'int', 160, 100, 260)], '左邊題目、中間空格、右邊打亂的答案卡，學生拖曳配對；英中單字、數學算式皆可。', function (p) {
    var pairs = p.data.split(/[,，、]/).map(function (s) { var a = s.split('='); return [(a[0] || '').trim(), (a[1] || '').trim()]; }).filter(function (q) { return q[0]; }), o = [], h = 52, gap = 14;
    pairs.forEach(function (q, i) {
      var y = i * (h + gap), t = lab(rrect(0, y, p.w, h, '#FFBDE0FE', INK, 2), q[0], 24, INK); t.Locked = true; o.push(t);
      o.push(gzone(p.w + 20, y, p.w, h, i, ''));
    });
    shuffle(pairs.map(function (q, i) { return [q[1], i]; }), pairs.length * 11 + 5).forEach(function (q, j) { o.push(gcard(2 * p.w + 80, j * (h + gap), p.w, h, q[0], q[1], '#FFFFF3B8')); });
    return o;
  });

  /* ================= 填空遮罩、嵌入媒體 ================= */
  add('cover', '互動教學', '填空遮罩（點一下揭曉）', '🙈', 'pieces', [P('txt', '答案文字（藏在遮罩下方）', 'text', '答案'), P('w', '寬度', 'int', 220, 40, 700), P('h', '高度', 'int', 60, 24, 400), P('color', '顏色', 'sel', '#FFFFC8DD', 0, 0, [['#FFFFC8DD', '粉紅'], ['#FFA2D2FF', '藍'], ['#FFFDFFB6', '黃'], ['#FFB5EAD7', '綠'], ['#FF4A4458', '深色']])], '答案文字在下方，上面蓋一個方框；播放時點方框就消失、露出答案（學生端也能點）。', function (p) {
    var ans = lab(rrect(0, 0, p.w, p.h, null, null, 0), p.txt, Math.max(14, Math.min(40, p.h * 0.5)), INK); ans.Locked = true; ans.Stroke = null;
    return [ans, rrect(0, 0, p.w, p.h, p.color, INK, 2)];
  });
  add('media', '互動教學', '嵌入網頁／影片／聲音', '🎬', 'interactive', [P('url', '網址或檔案路徑（YouTube、網頁、mp4、mp3…）', 'text', ''), P('title', '顯示標題', 'text', '點一下播放'), P('w', '寬度', 'int', 360, 160, 800), P('h', '高度', 'int', 202, 90, 500)], '播放時點一下，在畫面內開啟播放視窗（不必跳出程式）。', function (p) {
    var o = [lab(rrect(0, 0, p.w, p.h, '#FF2B2740', INK, 2), '▶  ' + (p.title || '播放'), Math.max(16, Math.min(28, p.h * 0.14)), '#FFFFFFFF')];
    o.push(text(p.w / 2, p.h - 18, p.url ? p.url.slice(0, 48) : '（請在右側設定網址）', 11, '#FFB8A9E8', false)); return o;
  });

  /* ---------- 對外介面 ---------- */
  var out = {};
  out.catalog = function () { return T.map(function (t) { return { id: t.id, cat: t.cat, name: t.name, icon: t.icon, mode: t.mode, desc: t.desc, params: t.params }; }); };
  out.make = function (id, params) {
    var t = T.filter(function (x) { return x.id === id; })[0];
    if (!t) return null;
    var p = {}, i; for (i = 0; i < t.params.length; i++) p[t.params[i].k] = t.params[i].def;
    for (var k in (params || {})) if (params[k] !== undefined && params[k] !== null) p[k] = params[k];
    for (i = 0; i < t.params.length; i++) { var q = t.params[i]; if (q.t === 'int' || q.t === 'num') { var v = Number(p[q.k]); if (isNaN(v)) v = q.def; p[q.k] = Math.min(q.max, Math.max(q.min, q.t === 'int' ? Math.round(v) : v)); } else if (q.t === 'bool') p[q.k] = (p[q.k] === true || p[q.k] === 'true'); }
    var items = t.gen(p), mnx = 1e9, mny = 1e9, mxx = -1e9, mxy = -1e9;
    items.forEach(function (it) { mnx = Math.min(mnx, it.X); mny = Math.min(mny, it.Y); mxx = Math.max(mxx, it.X + it.W); mxy = Math.max(mxy, it.Y + it.H); });
    items.forEach(function (it) { it.X -= mnx; it.Y -= mny; if (it.Kind == null) it.Kind = 'Shape'; if (it.Kind === 'Table') { it.Kind = 'Table'; } });
    (function kai(o) {   // 含國字的文字一律預設標楷體
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) { o.forEach(kai); return; }
      if (typeof o.Text === 'string' && !o.Font && /[\u3000-\u9fff\uff00-\uffef]/.test(o.Text)) o.Font = '標楷體';
      for (var k in o) if (o[k] && typeof o[k] === 'object') kai(o[k]);
    })(items);
    return { items: items, W: mxx - mnx, H: mxy - mny, mode: t.mode, name: t.name, params: p };
  };
  out.makeJson = function (id, paramsJson) { var r = out.make(id, paramsJson ? JSON.parse(paramsJson) : {}); return r ? JSON.stringify(r) : null; };
  out.catalogJson = function () { return JSON.stringify(out.catalog()); };
  return out;
})();
