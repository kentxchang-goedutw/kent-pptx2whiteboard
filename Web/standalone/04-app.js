/* ================= 應用程式 ================= */
const $ = s => document.querySelector(s);
const FILL_PAL = ['#FFC8DD', '#FFAFCC', '#CDB4DB', '#BDB2FF', '#A2D2FF', '#BDE0FE', '#B5EAD7', '#CAFFBF', '#FDFFB6', '#FFD6A5', '#FFADAD', '#FFFFFF', '#E8E4EE', '#4A4458'];
const DEEP_PAL = ['#4A4458', '#E5484D', '#F76B15', '#E9B500', '#2FA66A', '#2E8BEF', '#7B5CE0', '#E255A1', '#FFFFFF'];
const FONTS = ['微軟正黑體', '標楷體', '新細明體', '細明體', '微軟雅黑', '思源黑體', 'Noto Sans TC', 'Arial', 'Calibri', 'Times New Roman', 'Segoe UI', 'Consolas', 'Georgia', 'Verdana'];

const S = {
  deck: { W: 1280, H: 720, Slides: [blankSlide()] }, cur: 0, sel: null, tool: 'select', play: false, scale: 1, zoom: 1,
  pen: { color: '#4A4458', width: 5 }, er: { mode: 'whole', size: 28 }, hist: [], hi: -1, dirty: false, name: '', edit: null, clip: null
};
const cs = () => S.deck.Slides[S.cur];
const stage = $('#stage'), view = $('#view'), center = $('#center');
const selbox = document.createElement('div'); selbox.id = 'selbox';
const live = document.createElementNS(SVGNS, 'svg'); live.id = 'live';
const ering = document.createElement('div'); ering.id = 'ering';
let slideDom = null;

function toast(m, ms = 2600) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), ms); }
const clone = o => JSON.parse(JSON.stringify(o));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ---------- 歷史（復原／重做） ---------- */
function snap() { return JSON.stringify({ c: S.cur, s: S.deck.Slides }); }
function resetHist() { S.hist = [snap()]; S.hi = 0; S.dirty = false; syncUndo(); }
function commit() {
  const s = snap();
  if (s === S.hist[S.hi]) return;
  S.hist.length = S.hi + 1; S.hist.push(s);
  if (S.hist.length > 60) S.hist.shift();
  S.hi = S.hist.length - 1; S.dirty = true; syncUndo(); updateThumb(S.cur); renderProps();
}
function restore() {
  const o = JSON.parse(S.hist[S.hi]); S.deck.Slides = o.s; S.cur = clamp(o.c, 0, o.s.length - 1); S.sel = null;
  S.dirty = true; syncUndo(); renderAll();
}
function undo() { if (S.edit) return; if (S.hi > 0) { S.hi--; restore(); } }
function redo() { if (S.edit) return; if (S.hi < S.hist.length - 1) { S.hi++; restore(); } }
function syncUndo() { $('#bUndo').disabled = S.hi <= 0; $('#bRedo').disabled = S.hi >= S.hist.length - 1; }

/* ---------- 版面／渲染 ---------- */
function layout() {
  const pad = S.play ? 0 : 36;
  if (S.play) S.zoom = 1;
  const s = Math.max(.05, Math.min((center.clientWidth - pad) / S.deck.W, (center.clientHeight - pad) / S.deck.H)) * S.zoom;
  S.scale = s; $('#zTxt').textContent = Math.round(S.zoom * 100) + '%';
  view.style.margin = pad ? Math.max(18, 0) + 'px auto' : '0 auto';
  view.style.width = S.deck.W * s + 'px'; view.style.height = S.deck.H * s + 'px';
  stage.style.transform = `scale(${s})`; stage.style.width = S.deck.W + 'px'; stage.style.height = S.deck.H + 'px';
  updateSel();
}
addEventListener('resize', layout);
function setZoom(z) {
  const c = center, fx = (c.scrollLeft + c.clientWidth / 2) / Math.max(1, c.scrollWidth), fy = (c.scrollTop + c.clientHeight / 2) / Math.max(1, c.scrollHeight);
  S.zoom = clamp(z, .25, 6); layout();
  c.scrollLeft = fx * c.scrollWidth - c.clientWidth / 2; c.scrollTop = fy * c.scrollHeight - c.clientHeight / 2;
}
center.addEventListener('wheel', e => { if (S.play || !e.ctrlKey) return; e.preventDefault(); setZoom(S.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); }, { passive: false });
$('#zIn').onclick = () => setZoom(S.zoom * 1.2); $('#zOut').onclick = () => setZoom(S.zoom / 1.2); $('#zFit').onclick = () => setZoom(1);
/* 多選：S.sel 為主要物件、S.multi 為整組；任何地方改 S.sel 都會清掉多選 */
{ let cur = null; S.multi = []; Object.defineProperty(S, 'sel', { get: () => cur, set: v => { cur = v; S.multi = []; } }); }
const inMulti = it => S.multi.includes(it);
const isSet = it => !!it.Grp || inMulti(it);
const grpOf = it => inMulti(it) ? S.multi.filter(i => cs().Items.includes(i)) : it.Grp ? cs().Items.filter(i => i.Grp === it.Grp) : [it];
function selectMany(L) {
  L = [...new Set(L)];
  S.sel = [...L].reverse().find(i => !i.Locked) || L[L.length - 1] || null;
  if (L.length > 1) S.multi = L;
  updateSel(); renderProps();
}
function groupSel() { if (S.play || S.multi.length < 2) return; const g = Math.random().toString(36).slice(2, 10), it = S.sel; S.multi.forEach(m => m.Grp = g); S.sel = it; updateSel(); commit(); renderProps(); }
function ungroupSel() { if (S.play || !S.sel) return; const L = grpOf(S.sel); if (!L.some(m => m.Grp)) return; L.forEach(m => m.Grp = null); selectMany(L); commit(); }
function gBox(L) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const m of L) { const cx = m.X + m.W / 2, cy = m.Y + m.H / 2, a = m.Rot * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const px = cx + dx * m.W / 2 * c - dy * m.H / 2 * s, py = cy + dx * m.W / 2 * s + dy * m.H / 2 * c; x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py); } }
  return [x0, y0, x1, y1];
}
const nodeOf = it => slideDom && slideDom.children[cs().BgItems.indexOf(it) >= 0 ? cs().BgItems.indexOf(it) : cs().BgItems.length + cs().Items.indexOf(it)];
function renderStage() {
  slideDom = buildSlide(cs(), S.deck.W, S.deck.H);
  stage.replaceChildren(slideDom, selbox, live, ering);
  drawGrid();
  live.setAttribute('width', S.deck.W); live.setAttribute('height', S.deck.H); live.innerHTML = '';
  updateSel();
  postStage();
}
function refreshItem(it) {
  const old = nodeOf(it); if (!old) return;
  const n = buildItem(it); old.replaceWith(n);
}
function renderAll() { layout(); renderStage(); renderThumbs(); renderProps(); renderOpts(); $('#fname').textContent = S.name || '純網頁版・備課用'; }

function renderThumbs() {
  const box = $('#thumbs'); box.innerHTML = '';
  const bar = document.createElement('div'); bar.className = 'tbtns';
  bar.innerHTML = '<button class="pk" id="tAdd">＋ 新增</button><button class="sk" id="tDup">⧉ 複製</button><button class="lm" id="tDel">🗑 刪除</button>';
  box.appendChild(bar);
  bar.querySelector('#tAdd').onclick = () => { S.deck.Slides.splice(S.cur + 1, 0, blankSlide()); S.cur++; S.sel = null; commit(); renderAll(); };
  bar.querySelector('#tDup').onclick = () => { const c = clone(cs()); S.deck.Slides.splice(S.cur + 1, 0, c); S.cur++; S.sel = null; commit(); renderAll(); };
  bar.querySelector('#tDel').onclick = () => {
    if (S.deck.Slides.length <= 1) { S.deck.Slides[0] = blankSlide(); } else { S.deck.Slides.splice(S.cur, 1); S.cur = Math.min(S.cur, S.deck.Slides.length - 1); }
    S.sel = null; commit(); renderAll();
  };
  S.deck.Slides.forEach((sl, i) => {
    const t = document.createElement('div'); t.className = 'th' + (i === S.cur ? ' on' : ''); t.draggable = true; t.dataset.i = i;
    t.innerHTML = '<div class="thv"></div><small>' + (i + 1) + '</small>';
    fillThumb(t.querySelector('.thv'), sl);
    t.onclick = () => { if (S.edit) finishEdit(); S.cur = i; S.sel = null; renderAll(); };
    t.ondragstart = e => { e.dataTransfer.setData('text/plain', 'slide:' + i); };
    t.ondragover = e => { e.preventDefault(); t.classList.add('dragover'); };
    t.ondragleave = () => t.classList.remove('dragover');
    t.ondrop = e => {
      e.preventDefault(); e.stopPropagation(); t.classList.remove('dragover');
      const d = e.dataTransfer.getData('text/plain'); if (!d.startsWith('slide:')) return;
      const from = +d.slice(6); if (from === i) return;
      const [m] = S.deck.Slides.splice(from, 1); S.deck.Slides.splice(i, 0, m); S.cur = i; commit(); renderAll();
    };
    box.appendChild(t);
  });
}
function fillThumb(v, sl) {
  const w = 142, k = w / S.deck.W;
  v.style.width = w + 'px'; v.style.height = S.deck.H * k + 'px'; v.innerHTML = '';
  const d = buildSlide(sl, S.deck.W, S.deck.H); d.style.transformOrigin = '0 0'; d.style.transform = `scale(${k})`; v.appendChild(d);
}
function updateThumb(i) { const t = $('#thumbs').querySelectorAll('.th')[i]; if (t) fillThumb(t.querySelector('.thv'), S.deck.Slides[i]); }

/* ---------- 選取框 ---------- */
const HANDLES = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
function updateSel() {
  const it = S.sel;
  if (!it || S.play || S.tool !== 'select') { selbox.style.display = 'none'; document.querySelectorAll('.mbox').forEach(x => x.remove()); return; }
  const hs = 12 / S.scale;
  document.querySelectorAll('.mbox').forEach(x => x.remove());
  const tri = freeTri();
  if (tri) {
    selbox.style.cssText = 'display:block;left:0;top:0;width:0;height:0;border:0';
    // 沿用同一批圓點：點一下就重建的話，雙擊事件不會發生
    const pts = MT.comp.corners(tri);
    if (selbox.querySelectorAll('[data-h^=v]').length !== pts.length) selbox.innerHTML = '';
    pts.forEach(([x, y], i) => {
      const d = selbox.querySelector(`[data-h=v${i}]`) || selbox.appendChild(document.createElement('div')), s = 16 / S.scale; d.className = 'hd'; d.dataset.h = 'v' + i;
      d.style.cssText = `width:${s}px;height:${s}px;left:${x}px;top:${y}px;margin:${-s / 2}px 0 0 ${-s / 2}px;border-width:${3 / S.scale}px;border-radius:50%;cursor:move`;
    });
    return;
  }
  if (inMulti(it)) for (const m of S.multi) {
    const d = document.createElement('div'); d.className = 'mbox';
    d.style.cssText = `position:absolute;pointer-events:none;z-index:4;left:${m.X}px;top:${m.Y}px;width:${m.W}px;height:${m.H}px;transform:rotate(${m.Rot}deg);border:${1 / S.scale}px solid #8C7AD9`;
    slideDom.parentNode.appendChild(d);
  }
  if (it.Locked || isSet(it)) {
    const [x0, y0, x1, y1] = gBox(grpOf(it));
    selbox.style.cssText = `display:block;left:${x0}px;top:${y0}px;width:${x1 - x0}px;height:${y1 - y0}px;border:${1.5 / S.scale}px dashed ${it.Locked ? '#E5484D' : '#B8A9E8'}`;
    selbox.innerHTML = it.Locked ? `<div style="position:absolute;left:${4 / S.scale}px;top:${2 / S.scale}px;font-size:${18 / S.scale}px">🔒</div>` : '';
    if (!it.Locked) {
      const rd = document.createElement('div'); rd.className = 'hd rot'; rd.dataset.h = 'grot';
      rd.style.cssText = `width:${hs}px;height:${hs}px;left:${(x1 - x0) / 2}px;top:${-28 / S.scale}px;margin:${-hs / 2}px 0 0 ${-hs / 2}px;border-width:${2 / S.scale}px;cursor:grab`;
      selbox.appendChild(rd);
    }
    if (!it.Locked && grpOf(it).every(m => Math.abs(m.Rot) < .01)) for (const [hx, hy] of HANDLES) {
      const d = document.createElement('div'); d.className = 'hd'; d.dataset.h = hx + ',' + hy;
      d.style.cssText = `width:${hs}px;height:${hs}px;left:${(hx + 1) / 2 * (x1 - x0)}px;top:${(hy + 1) / 2 * (y1 - y0)}px;margin:${-hs / 2}px 0 0 ${-hs / 2}px;border-width:${2 / S.scale}px`;
      selbox.appendChild(d);
    }
    return;
  }
  selbox.style.cssText = `display:block;left:${it.X}px;top:${it.Y}px;width:${it.W}px;height:${it.H}px;transform:rotate(${it.Rot}deg);border-width:${1.5 / S.scale}px`;
  selbox.innerHTML = '';
  const mk = (cls, l, t, h) => {
    const d = document.createElement('div'); d.className = 'hd ' + cls; d.dataset.h = h;
    d.style.cssText = `width:${hs}px;height:${hs}px;left:${l}px;top:${t}px;margin:${-hs / 2}px 0 0 ${-hs / 2}px;border-width:${2 / S.scale}px;cursor:${cls === 'rot' ? 'grab' : 'pointer'}`;
    selbox.appendChild(d);
  };
  for (const [hx, hy] of HANDLES) mk('', (hx + 1) / 2 * it.W, (hy + 1) / 2 * it.H, hx + ',' + hy);
  mk('rot', it.W / 2, -28 / S.scale, 'rot');
}

/* ---------- 複合圖形：拼圖格線與吸附、合併外框／挖空、尺寸、面積、切割線（運算在 MT.comp） ---------- */
S.grid = false; S.cm = 40;   // 拼圖格線：1 公分 = S.cm 像素
const isComp = i => !!i.Tag && i.Tag.startsWith('comp|'), isDim = i => !!i.Tag && i.Tag.startsWith('dim|');
const isSolid = i => !isDim(i) && (!i.Kind || i.Kind === 'Shape') && Math.max(i.W, i.H) >= 10 && !i.Fill?.Image && !!(i.Fill || (i.Stroke && i.StrokeW > 0));
const compItems = L => L.map(o => newItemDefaults(o));
let gridDiv = null, cutChip = null, cutNodes = [];
const snapping = e => S.grid && !S.play && !e.altKey;
const toGrid = v => Math.round(v / S.cm) * S.cm;
function toggleGrid() { S.grid = !S.grid; document.querySelector('.tool[data-t=grid]')?.classList.toggle('on', S.grid); renderStage(); renderProps(); }
function drawGrid() {
  gridDiv?.remove(); gridDiv = null;
  if (!S.grid || S.play) return;
  gridDiv = document.createElement('div');
  gridDiv.style.cssText = `position:absolute;left:0;top:0;width:${S.deck.W}px;height:${S.deck.H}px;pointer-events:none;z-index:3;background-image:linear-gradient(to right,rgba(111,143,201,.45) 1px,transparent 1px),linear-gradient(to bottom,rgba(111,143,201,.45) 1px,transparent 1px);background-size:${S.cm}px ${S.cm}px`;
  stage.insertBefore(gridDiv, selbox);
}
function prepareSnap(moving) { return S.grid ? { m: MT.comp.snap(moving), o: MT.comp.snap(cs().Items.filter(i => !moving.includes(i))) } : null; }
function snapDelta(sn, dx, dy) {   // 先吸附頂點，其次貼邊，最後對齊格線
  if (!sn || !sn.m.v.length) return [dx, dy];
  let best = 10 / S.scale, fix = null;
  for (const v of sn.m.v) for (const t of sn.o.v) { const l = Math.hypot(t[0] - v[0] - dx, t[1] - v[1] - dy); if (l < best) { best = l; fix = [t[0] - v[0] - dx, t[1] - v[1] - dy]; } }
  if (!fix) {
    best = 8 / S.scale;
    for (const v of sn.m.v) for (const [ax, ay, bx, by] of sn.o.e) {
      const px = v[0] + dx, py = v[1] + dy, ux = bx - ax, uy = by - ay, l2 = ux * ux + uy * uy, k = l2 < 1e-6 ? 0 : clamp(((px - ax) * ux + (py - ay) * uy) / l2, 0, 1);
      const qx = ax + ux * k - px, qy = ay + uy * k - py, l = Math.hypot(qx, qy); if (l < best) { best = l; fix = [qx, qy]; }
    }
  }
  if (fix) return [dx + fix[0], dy + fix[1]];
  const x = Math.min(...sn.m.v.map(v => v[0])) + dx, y = Math.max(...sn.m.v.map(v => v[1])) + dy;   // 左下角對齊（底邊落在格線上）
  return [dx + toGrid(x) - x, dy + toGrid(y) - y];
}
function snapPoint(p, targets) {
  const t = targets?.v.find(v => Math.hypot(v[0] - p.x, v[1] - p.y) < 9 / S.scale);
  return t ? { x: t[0], y: t[1] } : { x: toGrid(p.x), y: toGrid(p.y) };
}
// 格線模式縮放群組：讓圖形本身（不是含頂點字母的外框）變成整數格
function gridGroupBox(act, p, hx, hy, keep) {
  const v = act.geo; if (!v || !v.length) return null;
  const xs = v.map(q => q[0]), ys = v.map(q => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  if (x1 - x0 < 1 || y1 - y0 < 1) return null;
  const [bl, bt, br, bb] = act.g;
  let nx0 = toGrid(x0), nx1 = toGrid(x1), ny0 = toGrid(y0), ny1 = toGrid(y1);
  if (hx === 1) nx1 = Math.max(nx0 + S.cm, toGrid(p.x - (br - x1))); else if (hx === -1) nx0 = Math.min(nx1 - S.cm, toGrid(p.x + (x0 - bl)));
  if (hy === 1) ny1 = Math.max(ny0 + S.cm, toGrid(p.y - (bb - y1))); else if (hy === -1) ny0 = Math.min(ny1 - S.cm, toGrid(p.y + (y0 - bt)));
  let kx = hx ? (nx1 - nx0) / (x1 - x0) : 1, ky = hy ? (ny1 - ny0) / (y1 - y0) : 1;
  if (hx && hy && keep) kx = ky = Math.max(kx, ky);
  const gl = !hx ? x0 : hx === 1 ? nx0 : nx1 - (x1 - x0) * kx, gt = !hy ? y0 : hy === 1 ? ny0 : ny1 - (y1 - y0) * ky;
  const l = gl - (x0 - bl) * kx, t = gt - (y0 - bt) * ky;
  return [l, t, l + (br - bl) * kx, t + (bb - bt) * ky];
}
function compound(op) {
  if (S.play || !S.sel) return;
  const L = cs().Items, chosen = grpOf(S.sel).slice().sort((a, b) => L.indexOf(a) - L.indexOf(b));
  const r = MT.comp.build(chosen, op, S.cm);
  if (r.error) { toast(r.error, 4000); return; }
  const made = compItems(r.items), remove = r.remove.map(i => chosen[i]), at = Math.min(...remove.map(i => L.indexOf(i)));
  const keep = L.filter(i => !remove.includes(i)); keep.splice(Math.min(at, keep.length), 0, made[0]); keep.push(...made.slice(1));
  cs().Items = keep; S.sel = made[0]; renderStage(); commit(); renderProps();
  if (r.note) toast(r.note, 4000);
}
function removeDims(c) { const tag = 'dim|' + JSON.parse(c.Tag.slice(5)).inst; cs().Items = cs().Items.filter(i => !(i.Tag === tag && i.Grp === c.Grp)); }
function resetDims(c, add) { removeDims(c); if (add) cs().Items.push(...compItems(MT.comp.dims(c))); S.sel = c; renderStage(); commit(); renderProps(); }
function restoreComp(c) {
  const parts = compItems(MT.comp.parts(c)); removeDims(c);
  cs().Items.splice(cs().Items.indexOf(c), 1, ...parts); S.sel = null; renderStage(); commit(); selectMany(parts);
}
function compProps(p, sec, row, btn) {
  if (S.play) return;
  const note = t => { const d = document.createElement('div'); d.style.cssText = 'font-size:12px;color:#8C7FA8;margin:2px 0 8px;white-space:pre-line'; d.textContent = t; p.appendChild(d); };
  if (S.grid) {
    sec('▦ 拼圖格線：1 格＝1 公分');
    row(...[['小格', 30], ['中格', 40], ['大格', 60]].map(([n, v]) => btn(n, () => { S.cm = v; drawGrid(); renderProps(); }, S.cm === v ? 'on' : '')));
    note('拖曳時自動貼齊格線與其他圖形（按住 Alt 暫停）。');
  }
  if (!S.sel) return;
  const group = grpOf(S.sel), comps = group.filter(isComp), n = group.filter(isSolid).length;
  if (n >= 2) { sec('🧩 複合圖形'); row(btn('➕ 合併外框', () => compound('union'))); row(btn('➖ 挖掉（大圖形扣掉其他）', () => compound('cut'))); }
  else if (n === 1 && !comps.length && S.grid) { sec('🧩 複合圖形'); row(btn('📏 加上尺寸與面積', () => compound('union'))); }
  if (comps.length !== 1) return;
  const c = comps[0], m = MT.comp.measure(c); if (!m) return;
  const ap = m.approx ? '約 ' : '';
  sec(`📐 面積 ${ap}${m.area} 平方公分`); sec(`〰 周長 ${ap}${m.peri} 公分`); note('π 取 3.14；只有老師看得到。');
  row(btn('📏 重新標尺寸', () => resetDims(c, true)), btn('🚫 移除全部尺寸', () => resetDims(c, false)));
  row(btn('↩ 拆開還原成原本圖形', () => restoreComp(c)));
  note('雙擊頂點可畫高。單一標示按右鍵可刪除，雙擊數字可改成「？」。\n播放時可按「顯示切割線」。');
}
function addHeight(p) {   // 雙擊三角形或複合圖形的頂點 → 畫高；三角形同一頂點再雙擊一次則收起
  for (const c of cs().Items.filter(i => (!i.Kind || i.Kind === 'Shape') && !isDim(i)).reverse()) {
    const add = compItems(MT.comp.height(c, p.x, p.y, 14 / S.scale, S.cm)); if (!add.length) continue;
    const tag = add[0].Tag, shown = tag.startsWith('dim|h:') && c.Grp ? cs().Items.filter(i => i.Grp === c.Grp && i.Tag === tag) : [];
    if (shown.length) cs().Items = cs().Items.filter(i => !shown.includes(i));
    else { c.Grp = c.Grp || Math.random().toString(36).slice(2, 10); add.forEach(a => a.Grp = c.Grp); cs().Items.push(...add); }
    S.sel = c; renderStage(); commit(); renderProps(); return true;
  }
  return false;
}
const freeTri = () => S.sel ? grpOf(S.sel).find(i => !i.Locked && i.Tag && /^math\|free(tri|trap|quad)\|/.test(i.Tag)) : null;
function dragVertex(a, p) {
  const t = a.it, mates = cs().Items.filter(i => i !== t && isDim(i) && i.Grp === t.Grp);
  const r = MT.comp.reshape(t, a.i, p.x, p.y, mates, S.cm); if (!r) return;
  Object.assign(t, r.item, { Rot: 0, FlipH: false, FlipV: false });
  cs().Items = cs().Items.filter(i => !(mates.includes(i) && i.Tag.startsWith('dim|h:'))).concat(compItems(r.add));
  if (!cs().Items.includes(S.sel)) S.sel = t;
  a.moved = true; renderStage(); updateSel();
}
function clearCuts() { cutNodes.forEach(n => n.remove()); cutNodes = []; if (cutChip) cutChip.textContent = '✂ 顯示切割線'; }
function toggleCuts() {
  if (cutNodes.length) { clearCuts(); return; }
  for (const c of cs().Items.filter(isComp)) for (const it of compItems(MT.comp.cuts(c))) { const n = buildItem(it); n.style.pointerEvents = 'none'; slideDom.appendChild(n); cutNodes.push(n); }
  cutChip.textContent = '✂ 隱藏切割線';
}
function cutButton() {
  clearCuts(); if (cutChip) cutChip.style.display = 'none';
  if (!S.play || !cs().Items.some(isComp)) return;
  if (!cutChip) {
    cutChip = document.createElement('button'); cutChip.id = 'cchip'; cutChip.textContent = '✂ 顯示切割線';
    cutChip.style.cssText = 'position:fixed;right:200px;bottom:18px;z-index:50;border:0;border-radius:22px;padding:10px 20px;background:#8C7AD9;color:#fff;font:700 19px sans-serif;cursor:pointer';
    cutChip.addEventListener('pointerdown', e => e.stopPropagation()); cutChip.onclick = toggleCuts; document.body.appendChild(cutChip);
  }
  cutChip.style.display = 'block';
}

/* ---------- 工具列固定一列：放不下時先收起標題，再整排縮小 ---------- */
{
  const st = document.createElement('style');
  st.textContent = '.tools{flex-wrap:nowrap!important;min-width:0}.tool{padding:5px 4px!important;min-width:40px!important;flex:none}.tool em{white-space:nowrap}header .pill{white-space:nowrap;flex:none}';
  document.head.appendChild(st);
  const fitTools = () => {
    const box = $('#tools'), title = document.querySelector('.logo div'); if (!box || !box.children.length) return;
    box.style.zoom = 1; if (title) title.style.display = innerWidth < 1500 ? 'none' : '';
    const need = [...box.children].reduce((a, c) => a + c.offsetWidth + (c.classList.contains('sep') ? 10 : 2), 0);
    if (need > box.clientWidth) box.style.zoom = Math.max(.6, box.clientWidth / need);
  };
  addEventListener('resize', fitTools); setTimeout(fitTools, 0); setTimeout(fitTools, 400);
}

/* ---------- 指標操作 ---------- */
const pt = e => { const r = view.getBoundingClientRect(); return { x: (e.clientX - r.left) / S.scale, y: (e.clientY - r.top) / S.scale }; };
let act = null, clk = null;
function topHit(p) {
  const L = cs().Items;
  for (let i = L.length - 1; i >= 0; i--) if (L[i].Kind === 'Mask') {
    const [lx, ly] = toLocal(L[i], p.x, p.y), rx = L[i].W / 2, ry = L[i].H / 2, d = Math.hypot((lx - rx) / rx, (ly - ry) / ry);
    if (d > .8 && d < 1.06) return L[i];
  }
  for (let i = L.length - 1; i >= 0; i--) if (L[i].Kind !== 'Mask' && !(S.play && S.cov.has(L[i])) && hitItem(L[i], p.x, p.y)) return L[i];
  for (let i = L.length - 1; i >= 0; i--) if (L[i].Kind === 'Mask' && hitItem(L[i], p.x, p.y)) return L[i];
  return null;
}
function newInk(pts, color, width) {
  const pad = width / 2 + 1;
  const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
  const minX = Math.min(...xs) - pad, minY = Math.min(...ys) - pad, w = Math.max(...xs) + pad - minX, h = Math.max(...ys) + pad - minY;
  const it = newItemDefaults({ Kind: 'Ink', X: minX, Y: minY, W: w, H: h, Stroke: color, StrokeW: width, Pts: [] });
  for (const q of pts) it.Pts.push((q[0] - minX) / w, (q[1] - minY) / h);
  return it;
}
const penColor = () => S.tool === 'hl' ? '#88' + S.pen.color.slice(1) : '#FF' + S.pen.color.slice(1);
const penWidth = () => S.tool === 'hl' ? S.pen.width * 3 : S.pen.width;

stage.addEventListener('pointerdown', e => {
  if (S.edit) { if (!e.target.closest('.txi,.tbl')) finishEdit(); else return; }
  if (e.button > 0) return;
  const p = pt(e), h = e.target.dataset && e.target.dataset.h;
  e.preventDefault();
  const tool = S.tool;
  if (tool === 'select') {
    if (h && h[0] === 'v' && !S.play) {
      const it = freeTri();
      act = { k: 'vtx', it, i: +h[1], x: p.x, y: p.y, moved: false, targets: S.grid ? MT.comp.snap(cs().Items.filter(i => !grpOf(it).includes(i))) : null };
    } else if (h && S.sel && !S.play && !S.sel.Locked) {
      const it = S.sel;
      if (isSet(it)) {
        const m = grpOf(it), g = gBox(m);
        if (h === 'grot') act = { k: 'grot', cx: (g[0] + g[2]) / 2, cy: (g[1] + g[3]) / 2, a0: Math.atan2(p.y - (g[1] + g[3]) / 2, p.x - (g[0] + g[2]) / 2) * 180 / Math.PI, mem: m.map(i => [i, i.X + i.W / 2, i.Y + i.H / 2, i.Rot]) };
        else act = { k: 'grz', h, g, mem: m.map(i => [i, i.X, i.Y, i.W, i.H]) };
      }
      else
      act = { k: h === 'rot' ? 'rot' : 'rz', h, it, o: { ...it, Pts: it.Pts }, cx: it.X + it.W / 2, cy: it.Y + it.H / 2 };
    } else {
      const it = topHit(p);
      const add = !S.play && (e.shiftKey || e.ctrlKey);
      if (!S.play && (!it || add || (it.Locked && !inMulti(it)))) {
        // 空白處、按住 Shift／Ctrl、或鎖定物件（背景）上拖曳 → 框選
        const base = add && S.sel ? grpOf(S.sel) : [];
        if (!add) { S.sel = it; renderProps(); }
        act = { k: 'band', x: p.x, y: p.y, hit: it, base };
      } else if (it) {
        if (!S.play) { if (!inMulti(it)) { S.sel = it; renderProps(); } } else { clk = { it, x: e.clientX, y: e.clientY }; showChip(it); }
        if (!it.Locked) act = { k: 'mv', it, ox: p.x, oy: p.y, x0: it.X, y0: it.Y, moved: false, mem: grpOf(it).map(m => [m, m.X, m.Y]) };
        if (act && act.k === 'mv' && !S.play) act.sn = prepareSnap(act.mem.map(m => m[0]));
      }
      updateSel();
    }
  } else if (tool === 'pen' || tool === 'hl') {
    act = { k: 'draw', pts: [[p.x, p.y]] };
  } else if (tool === 'erase') {
    act = { k: 'erase', changed: false }; eraseAt(p);
  } else if (['text', 'rect', 'ellipse', 'line', 'arrow'].includes(tool)) {
    const targets = S.grid ? MT.comp.snap(cs().Items) : null, q = S.grid && (tool === 'rect' || tool === 'ellipse') ? snapPoint(p, targets) : p;
    const it = makeShape(tool, q); cs().Items.push(it); S.sel = it;
    if (S.grid && tool === 'rect') it.Geom = 'rect';
    act = { k: 'create', it, sx: q.x, sy: q.y, tool, targets }; refreshOrAppend(it);
  }
  if (act && (act.k === 'rz' || act.k === 'grz') && S.grid) act.targets = MT.comp.snap(cs().Items.filter(i => !grpOf(S.sel).includes(i)));
  if (act && act.k === 'grz' && S.grid) act.geo = MT.comp.snap(grpOf(S.sel)).v;
  if (act) { try { stage.setPointerCapture(e.pointerId); } catch (_) { } }
});

function refreshOrAppend(it) {
  const n = buildItem(it), old = slideDom.children[cs().BgItems.length + cs().Items.indexOf(it)];
  if (old && old._it === it) old.replaceWith(n); else slideDom.appendChild(n);
}
function makeShape(tool, p) {
  const base = { X: p.x, Y: p.y, W: 1, H: 1 };
  if (tool === 'text') return newItemDefaults({ ...base, W: 300, H: 60, Runs: [{ Text: '文字', Size: 28, Bold: false, Italic: false, Underline: false, Color: '#FF4A4458', Font: null }] });
  if (tool === 'rect') return newItemDefaults({ ...base, Geom: 'roundRect', Fill: { Color: '#FFCDB4DB' }, Stroke: '#FF8C7FA8', StrokeW: 2, Anchor: 'ctr', Align: 'ctr' });
  if (tool === 'ellipse') return newItemDefaults({ ...base, Geom: 'ellipse', Fill: { Color: '#FFA2D2FF' }, Stroke: '#FF5B8DB8', StrokeW: 2, Anchor: 'ctr', Align: 'ctr' });
  return newItemDefaults({ ...base, Kind: 'Line', Stroke: '#FF4A4458', StrokeW: 4, TailArrow: tool === 'arrow' });
}

addEventListener('pointermove', e => {
  if (S.tool === 'erase' && !S.edit) moveRing(e);
  if (!act) return;
  let p = pt(e);
  if (snapping(e) && (act.k === 'rz' || (act.k === 'grz' && !act.geo?.length) || act.k === 'create')) p = snapPoint(p, act.targets);
  switch (act.k) {
    case 'vtx': if (act.moved || Math.hypot(p.x - act.x, p.y - act.y) > 3) dragVertex(act, snapping(e) ? snapPoint(p, act.targets) : p); break;
    case 'mv': {
      const dx = p.x - act.ox, dy = p.y - act.oy;
      if (!act.moved && Math.hypot(dx, dy) * S.scale < 3) return;
      act.moved = true;
      if (S.play && cutNodes.length) clearCuts();
      const [sdx, sdy] = snapping(e) ? snapDelta(act.sn, dx, dy) : [dx, dy];
      for (const [m, mx, my] of act.mem) { m.X = mx + sdx; m.Y = my + sdy; const n = nodeOf(m); if (n) { n.style.left = m.X + 'px'; n.style.top = m.Y + 'px'; } }
      if (S.play && litem) showChip(litem);
      updateSel(); break;
    }
    case 'band': {
      if (Math.hypot(p.x - act.x, p.y - act.y) * S.scale < 4 && !act.box) return;
      if (!act.box) { act.box = document.createElement('div'); slideDom.parentNode.appendChild(act.box); }
      act.box.style.cssText = `position:absolute;pointer-events:none;z-index:6;left:${Math.min(act.x, p.x)}px;top:${Math.min(act.y, p.y)}px;width:${Math.abs(p.x - act.x)}px;height:${Math.abs(p.y - act.y)}px;border:${1.5 / S.scale}px dashed #8C7AD9;background:rgba(140,122,217,.16)`;
      break;
    }
    case 'rz': resizeTo(act, p, e.shiftKey); break;
    case 'grot': {
      let d = Math.atan2(p.y - act.cy, p.x - act.cx) * 180 / Math.PI - act.a0; const sn = Math.round(d / 15) * 15; if (e.shiftKey || Math.abs(d - sn) < 2) d = sn;
      const c = Math.cos(d * Math.PI / 180), s = Math.sin(d * Math.PI / 180);
      for (const [m, mx, my, r] of act.mem) { const dx = mx - act.cx, dy = my - act.cy; m.X = act.cx + dx * c - dy * s - m.W / 2; m.Y = act.cy + dx * s + dy * c - m.H / 2; m.Rot = Math.round(((r + d) % 360 + 360) % 360 * 10) / 10; refreshItem(m); }
      updateSel(); break;
    }
    case 'grz': {
      const [hx, hy] = act.h.split(',').map(Number); let [l, t, r, b] = act.g; const ow = r - l, oh = b - t;
      if (hx === -1) l = Math.min(p.x, r - 12); else if (hx === 1) r = Math.max(p.x, l + 12);
      if (hy === -1) t = Math.min(p.y, b - 12); else if (hy === 1) b = Math.max(p.y, t + 12);
      const gb = snapping(e) && gridGroupBox(act, p, hx, hy, e.shiftKey);
      if (gb) [l, t, r, b] = gb;
      else if (e.shiftKey && hx && hy) { const k = Math.max((r - l) / ow, (b - t) / oh); if (hx === 1) r = l + ow * k; else l = r - ow * k; if (hy === 1) b = t + oh * k; else t = b - oh * k; }
      const kx = ow ? (r - l) / ow : 1, ky = oh ? (b - t) / oh : 1;
      for (const [m, x, y, w, h] of act.mem) { m.X = l + (x - act.g[0]) * kx; m.Y = t + (y - act.g[1]) * ky; m.W = Math.max(1, w * kx); m.H = Math.max(1, h * ky); refreshItem(m); }
      updateSel(); break;
    }
    case 'rot': {
      let a = Math.atan2(p.y - act.cy, p.x - act.cx) * 180 / Math.PI + 90; a = ((a % 360) + 360) % 360;
      const sn = Math.round(a / 15) * 15; if (e.shiftKey || Math.abs(a - sn) < 3) a = sn % 360;
      act.it.Rot = Math.round(a * 10) / 10; refreshItem(act.it); updateSel(); break;
    }
    case 'draw': {
      const l = act.pts[act.pts.length - 1]; if (Math.hypot(p.x - l[0], p.y - l[1]) < 1.5) return;
      act.pts.push([p.x, p.y]); drawLive(act.pts); break;
    }
    case 'erase': eraseAt(p); break;
    case 'create': {
      const it = act.it, dx = p.x - act.sx, dy = p.y - act.sy;
      if (act.tool === 'line' || act.tool === 'arrow') { it.X = Math.min(act.sx, p.x); it.Y = Math.min(act.sy, p.y); it.W = Math.abs(dx); it.H = Math.abs(dy); it.FlipH = dx < 0; it.FlipV = dy < 0; }
      else {
        it.X = Math.min(act.sx, p.x); it.Y = Math.min(act.sy, p.y); it.W = Math.max(1, Math.abs(dx)); it.H = Math.max(1, Math.abs(dy)); act.dragged = Math.hypot(dx, dy) * S.scale > 6;
        if (S.grid && act.tool === 'ellipse') { it.W = it.H = Math.max(it.W, it.H); if (dx < 0) it.X = act.sx - it.W; if (dy < 0) it.Y = act.sy - it.H; }   // 格線模式畫正圓
      }
      refreshOrAppend(it); break;
    }
  }
});
addEventListener('pointerup', e => {
  if (clk) { const c = clk; clk = null; if (Math.hypot(e.clientX - c.x, e.clientY - c.y) < 5) playClick(c.it); }
  if (!act) return; const a = act; act = null;
  switch (a.k) {
    case 'mv': if (a.moved) commit(); else if (!S.play && inMulti(a.it)) S.sel = a.it; break;
    case 'band': finishBand(a, pt(e)); break;
    case 'rz': case 'rot': case 'grz': case 'grot': commit(); break;
    case 'vtx': if (a.moved) commit(); break;
    case 'draw': {
      live.innerHTML = '';
      const pts = a.pts.length === 1 ? [a.pts[0], [a.pts[0][0] + .01, a.pts[0][1]]] : a.pts;
      cs().Items.push(newInk(pts, penColor(), penWidth())); refreshOrAppend(cs().Items[cs().Items.length - 1]); symAfterInk(cs().Items[cs().Items.length - 1]); commit(); break;
    }
    case 'erase': if (a.changed) commit(); break;
    case 'create': {
      const it = a.it;
      if (a.tool === 'text') { if (!a.dragged) { it.W = 300; it.H = 60; } refreshOrAppend(it); setTool('select'); commit(); startEdit(it, true); break; }
      if (a.tool === 'line' || a.tool === 'arrow') { if (it.W < 4 && it.H < 4) { it.W = 220; it.H = 0; refreshOrAppend(it); } }
      else if (!a.dragged && S.grid) { it.W = S.cm * 4; it.H = a.tool === 'ellipse' ? S.cm * 4 : S.cm * 3; it.X = a.sx; it.Y = a.sy; refreshOrAppend(it); }
      else if (!a.dragged) { it.W = 220; it.H = 140; it.X = a.sx - 110; it.Y = a.sy - 70; refreshOrAppend(it); }
      setTool('select'); commit(); break;
    }
  }
  updateSel(); renderProps();
});
function finishBand(a, p) {
  if (!a.box) {   // 只是點一下：Shift／Ctrl 點物件 = 加入或移出選取
    if (a.hit && a.base.length) { const g = grpOf(a.hit); selectMany(a.base.includes(a.hit) ? a.base.filter(i => !g.includes(i)) : a.base.concat(g)); }
    else if (a.hit) S.sel = a.hit;
    return;
  }
  a.box.remove();
  const x0 = Math.min(a.x, p.x), y0 = Math.min(a.y, p.y), x1 = Math.max(a.x, p.x), y1 = Math.max(a.y, p.y);
  const inside = i => { const b = gBox([i]); return b[0] >= x0 && b[1] >= y0 && b[2] <= x1 && b[3] <= y1; };
  // 整個被框住才算；鎖定的背景不選（遊戲分類區除外）；群組要整組都在框內
  const L = cs().Items;
  selectMany(a.base.concat(L.filter(i => (!i.Locked || i.Zone != null) && (i.Grp ? L.filter(m => m.Grp === i.Grp).every(inside) : inside(i)))));
}
function resizeTo(a, p, keepAspect) {
  const [hx, hy] = a.h.split(',').map(Number), o = a.o, it = a.it;
  const [qx, qy] = toLocal(o, p.x, p.y);
  let w = o.W, h = o.H, l = 0, t = 0;
  if (hx) { const ax = hx === 1 ? 0 : o.W; w = Math.max(10, hx * (qx - ax)); l = hx === 1 ? ax : ax - w; }
  if (hy) { const ay = hy === 1 ? 0 : o.H; h = Math.max(10, hy * (qy - ay)); t = hy === 1 ? ay : ay - h; }
  if (it.Kind === 'Mask' || (keepAspect && hx && hy)) {
    const r = o.W / o.H;
    if (it.Kind === 'Mask') { w = h = Math.max(w, h); }
    else { if (w / h > r) h = w / r; else w = h * r; }
    if (hx) l = hx === 1 ? 0 : o.W - w; if (hy) t = hy === 1 ? 0 : o.H - h;
  }
  const ox = l + w / 2 - o.W / 2, oy = t + h / 2 - o.H / 2, ra = o.Rot * Math.PI / 180;
  const cx = o.X + o.W / 2 + ox * Math.cos(ra) - oy * Math.sin(ra), cy = o.Y + o.H / 2 + ox * Math.sin(ra) + oy * Math.cos(ra);
  it.W = w; it.H = h; it.X = cx - w / 2; it.Y = cy - h / 2;
  refreshItem(it); updateSel();
}
function drawLive(pts) {
  const w = penWidth(), col = css(penColor());
  let d = 'M' + pts[0][0] + ',' + pts[0][1];
  for (let i = 1; i < pts.length - 1; i++) d += ` Q${pts[i][0]},${pts[i][1]} ${(pts[i][0] + pts[i + 1][0]) / 2},${(pts[i][1] + pts[i + 1][1]) / 2}`;
  d += ` L${pts[pts.length - 1][0]},${pts[pts.length - 1][1]}`;
  live.innerHTML = `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
}
function moveRing(e) {
  const p = pt(e), d = S.er.size;
  ering.style.cssText = `display:block;width:${d}px;height:${d}px;left:${p.x - d / 2}px;top:${p.y - d / 2}px;border-width:${1.6 / S.scale}px`;
}
stage.addEventListener('pointerleave', () => { ering.style.display = 'none'; });
function eraseAt(p) {
  const r = S.er.size / 2, L = cs().Items;
  for (let i = L.length - 1; i >= 0; i--) {
    const it = L[i]; if (it.Kind !== 'Ink') continue;
    if (S.er.mode === 'whole') { if (hitItem(it, p.x, p.y, r)) { L.splice(i, 1); act.changed = true; } continue; }
    if (!hitItem(it, p.x, p.y, r)) continue;
    const a = -it.Rot * Math.PI / 180, cx = it.X + it.W / 2, cy = it.Y + it.H / 2, ca = Math.cos(it.Rot * Math.PI / 180), sa = Math.sin(it.Rot * Math.PI / 180);
    const abs = []; for (let k = 0; k + 1 < it.Pts.length; k += 2) { const lx = it.Pts[k] * it.W - it.W / 2, ly = it.Pts[k + 1] * it.H - it.H / 2; abs.push([cx + lx * ca - ly * sa, cy + lx * sa + ly * ca]); }
    const rr = r + it.StrokeW / 2, segs = []; let curSeg = [];
    const step = Math.max(2, rr / 3), dense = [];
    abs.forEach((q, k) => { if (k) { const q0 = abs[k - 1], n = Math.ceil(Math.hypot(q[0] - q0[0], q[1] - q0[1]) / step); for (let j = 1; j < n; j++) dense.push([q0[0] + (q[0] - q0[0]) * j / n, q0[1] + (q[1] - q0[1]) * j / n]); } dense.push(q); });
    for (const q of dense) { if (Math.hypot(q[0] - p.x, q[1] - p.y) <= rr) { if (curSeg.length) segs.push(curSeg); curSeg = []; } else curSeg.push(q); }
    if (curSeg.length) segs.push(curSeg);
    const parts = segs.map(sg => sg.length === 1 ? [sg[0], [sg[0][0] + .01, sg[0][1]]] : sg).map(sg => { const n = newInk(sg, it.Stroke, it.StrokeW); return n; });
    L.splice(i, 1, ...parts); act.changed = true;
  }
  if (act.changed) { const sel = S.sel; renderStage(); if (sel && L.includes(sel)) S.sel = sel; else S.sel = null; if (S.er.mode === 'part') moveRingAt(p); }
}
function moveRingAt(p) { const d = S.er.size; ering.style.cssText = `display:block;width:${d}px;height:${d}px;left:${p.x - d / 2}px;top:${p.y - d / 2}px;border-width:${1.6 / S.scale}px`; }

/* 播放時用滾輪調整遮罩大小 */
stage.addEventListener('wheel', e => {
  if (e.ctrlKey) return;
  const m = cs().Items.find(i => i.Kind === 'Mask'); if (!m) return;
  e.preventDefault();
  const k = e.deltaY < 0 ? 1.08 : 1 / 1.08, cx = m.X + m.W / 2, cy = m.Y + m.H / 2;
  m.W = m.H = clamp(m.W * k, 80, 3000); m.X = cx - m.W / 2; m.Y = cy - m.H / 2; refreshItem(m); updateSel();
  clearTimeout(wheelT); wheelT = setTimeout(commit, 400);
}, { passive: false });
let wheelT = 0;

/* ---------- 右鍵選單 ---------- */
const ctx = $('#ctx');
stage.addEventListener('contextmenu', e => {
  e.preventDefault();
  if (S.edit) return;
  const it = topHit(pt(e)); if (!it) { ctx.style.display = 'none'; return; }
  if (!S.play && !inMulti(it)) { S.sel = it; updateSel(); renderProps(); }
  const mk = (t, f) => { const b = document.createElement('button'); b.textContent = t; b.onclick = () => { ctx.style.display = 'none'; f(); }; ctx.appendChild(b); };
  ctx.innerHTML = '';
  if (!S.play) mk('⧉ 複製物件', () => dupItem(it));
  mk('🖼 下載 PNG 去背圖', () => downloadPng(grpOf(it)));
  mk(it.Locked ? '🔓 解除鎖定' : '🔒 鎖定（不可移動）', () => { const v = !it.Locked; grpOf(it).forEach(m => m.Locked = v); updateSel(); commit(); });
  if (!S.play && S.multi.length > 1) mk('🔗 組成群組 (Ctrl+G)', groupSel);
  if (grpOf(it).some(m => m.Grp)) mk('✂ 拆開群組', () => { if (!S.play) ungroupSel(); else { grpOf(it).forEach(m => m.Grp = null); commit(); } });
  if (!S.play && isDim(it)) mk('🗑 刪除這個標示', () => { cs().Items.splice(cs().Items.indexOf(it), 1); S.sel = null; renderStage(); commit(); renderProps(); });
  if (!S.play) mk('🗑 刪除', () => { S.sel = it; delSel(); });
  ctx.style.display = 'block'; ctx.style.left = Math.min(e.clientX, innerWidth - 190) + 'px'; ctx.style.top = Math.min(e.clientY, innerHeight - 170) + 'px';
});
addEventListener('pointerdown', e => { if (!e.target.closest('#ctx')) ctx.style.display = 'none'; }, true);
function dupItem(it) {
  const map = {}, id = k => map[k] || (map[k] = Math.random().toString(36).slice(2, 10)), src = grpOf(it), many = inMulti(it), copies = []; let last = null;
  for (const m of src) { const c = clone(m); c.X += 24; c.Y += 24; c.Locked = c.Zone != null; if (c.Grp) c.Grp = id(c.Grp); if (c.Tag) { const q = mparse(c.Tag); if (q) c.Tag = 'math|' + q.id + '|' + id(q.inst) + '|' + JSON.stringify(q.params); } cs().Items.push(c); copies.push(c); if (m === it) last = c; }
  S.sel = last; renderStage(); commit(); if (many) selectMany(copies); else renderProps();
}

/* ---------- 下載 PNG 去背圖 ---------- */
// 只畫指定物件（不含頁面背景）：包成 SVG 再畫到 canvas，最後裁掉四周的透明部分
async function renderPng(items) {
  const L = cs().Items, list = items.slice().sort((a, b) => L.indexOf(a) - L.indexOf(b)), pad = 60, g = gBox(list);
  const x0 = g[0] - pad, y0 = g[1] - pad, w = Math.ceil(g[2] - g[0] + 2 * pad), h = Math.ceil(g[3] - g[1] + 2 * pad), k = Math.min(3, 6000 / Math.max(w, h));
  const box = document.createElement('div'); box.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
  box.style.cssText = `position:relative;width:${w}px;height:${h}px;font-family:"Microsoft JhengHei UI","PingFang TC",sans-serif`;
  const css = document.createElement('style'); css.textContent = [...document.querySelectorAll('style')].map(s => s.textContent).join('\n') + 'html,body{background:none}'; box.appendChild(css);
  for (const it of list) box.appendChild(buildItem({ ...it, X: it.X - x0, Y: it.Y - y0 }));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * k}" height="${h * k}" viewBox="0 0 ${w} ${h}"><foreignObject width="${w}" height="${h}">${new XMLSerializer().serializeToString(box)}</foreignObject></svg>`;
  const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await img.decode();
  const cv = document.createElement('canvas'); cv.width = Math.ceil(w * k); cv.height = Math.ceil(h * k);
  const c = cv.getContext('2d'); c.drawImage(img, 0, 0, cv.width, cv.height);
  const d = c.getImageData(0, 0, cv.width, cv.height).data;
  let l = cv.width, t = cv.height, r = -1, b = -1;
  for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) if (d[(y * cv.width + x) * 4 + 3]) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y; }
  if (r < 0) return null;
  l = Math.max(0, l - 6); t = Math.max(0, t - 6); r = Math.min(cv.width - 1, r + 6); b = Math.min(cv.height - 1, b + 6);
  const out = document.createElement('canvas'); out.width = r - l + 1; out.height = b - t + 1;
  out.getContext('2d').drawImage(cv, l, t, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}
async function downloadPng(items) {
  try {
    const cv = await renderPng(items); if (!cv) { toast('選取的物件沒有可以輸出的內容'); return; }
    const n = new Date(), z = v => String(v).padStart(2, '0');
    cv.toBlob(bl => download(`題目圖_${z(n.getMonth() + 1)}${z(n.getDate())}_${z(n.getHours())}${z(n.getMinutes())}${z(n.getSeconds())}.png`, bl), 'image/png');
  } catch (e) { toast('這個瀏覽器無法輸出 PNG，請改用 Chrome 或 Edge', 4000); }
}

/* ---------- 文字編輯 ---------- */
stage.addEventListener('dblclick', e => {
  if (S.play || S.tool !== 'select') return;
  if (addHeight(pt(e))) return;
  const it = topHit(pt(e)); if (!it) return;
  if (it.Kind === 'Table') {
    const p = pt(e), [lx, ly] = toLocal(it, p.x, p.y), cw = it.ColW || [], rh = it.RowH || [];
    const tw = cw.reduce((a, b) => a + b, 0) || 1, th = rh.reduce((a, b) => a + b, 0) || 1;
    let x = lx * tw / it.W, y = ly * th / it.H, c = 0, r = 0;
    while (c < cw.length - 1 && x > cw[c]) { x -= cw[c]; c++; } while (r < rh.length - 1 && y > rh[r]) { y -= rh[r]; r++; }
    const cell = nodeOf(it)?.querySelector(`[data-r="${r}"][data-c="${c}"]`); if (cell) editCell(it, cell); return;
  }
  if (it.Kind === 'Shape') startEdit(it, false);
});
function startEdit(it, selectAll) {
  if (it.Kind !== 'Shape') return;
  if (!hasText(it)) { it.Runs = [{ Text: '', Size: 28, Bold: false, Italic: false, Underline: false, Color: '#FF4A4458', Font: null }]; if (it.Anchor === 't' && (it.Fill || it.Stroke)) it.Anchor = 'ctr'; }
  if (!nodeOf(it)) return;
  refreshItem(it);
  const n = nodeOf(it); let inner = n.querySelector('.txi');
  if (!inner) { const t = textDiv(it); n.appendChild(t); inner = t.querySelector('.txi'); }
  inner.contentEditable = 'true'; S.edit = { it, inner };
  inner.focus();
  const r = document.createRange(); r.selectNodeContents(inner); if (!selectAll) r.collapse(false);
  const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
  inner.onkeydown = ev => { if (ev.key === 'Escape') { ev.preventDefault(); finishEdit(); } ev.stopPropagation(); };
  inner.onblur = () => setTimeout(() => { if (S.edit && S.edit.inner === inner) finishEdit(); }, 0);
}
function finishEdit() {
  const ed = S.edit; if (!ed) return; S.edit = null;
  if (ed.cell) { ed.it.Cells[ed.r][ed.c].Text = ed.cell.innerText.replace(/\n$/, ''); ed.cell.contentEditable = 'false'; refreshItem(ed.it); commit(); return; }
  const it = ed.it, text = ed.inner.innerText.replace(/\u00a0/g, ' ').replace(/\n$/, '');
  ed.inner.contentEditable = 'false';
  const old = it.Runs.map(r => r.Text).join('');
  if (text !== old) {
    if (!text.length) { if (!it.Fill && !it.Stroke && !it.PathData) { cs().Items.splice(cs().Items.indexOf(it), 1); if (S.sel === it) S.sel = null; renderStage(); commit(); return; } it.Runs = []; }
    else { const f = it.Runs[0] || { Size: 28, Bold: false, Italic: false, Underline: false, Color: '#FF4A4458', Font: null }; it.Runs = [{ ...f, Text: text }]; }
  }
  refreshItem(it); commit();
}
function editCell(it, c) {
  c.contentEditable = 'true'; c.style.pointerEvents = 'auto'; c.style.userSelect = 'text'; c.focus();
  S.edit = { it, cell: c, r: +c.dataset.r, c: +c.dataset.c, inner: c };
  const r = document.createRange(); r.selectNodeContents(c); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  c.onkeydown = ev => { if (ev.key === 'Escape') finishEdit(); ev.stopPropagation(); };
  c.onblur = () => setTimeout(() => { if (S.edit && S.edit.cell === c) finishEdit(); }, 0);
}

/* ---------- 工具列 ---------- */
const TOOLS = [
  ['select', '✋', '選取'], ['pen', '🖊', '畫筆'], ['hl', '🖍', '螢光筆'], ['erase', '🧽', '橡皮擦'], '|',
  ['text', '🅰', '文字'], ['rect', '▭', '矩形'], ['ellipse', '◯', '圓形'], ['line', '╱', '直線'], ['arrow', '➔', '箭頭'], ['image', '🖼', '圖片'], ['mask', '◐', '圓形遮罩'], ['math', '📐', '教學工具箱'], ['grid', '▦', '拼圖格線'], ['quick', '📝', '快速出題']
];
function buildTools() {
  const box = $('#tools'); box.innerHTML = '';
  for (const t of TOOLS) {
    if (t === '|') { const s = document.createElement('div'); s.className = 'sep'; box.appendChild(s); continue; }
    const b = document.createElement('button'); b.className = 'tool'; b.dataset.t = t[0]; b.innerHTML = `<span>${t[1]}</span><em>${t[2]}</em>`;
    b.onclick = () => { if (t[0] === 'image') $('#imgIn').click(); else if (t[0] === 'mask') insertMask(); else if (t[0] === 'math') toggleMathPanel(b); else if (t[0] === 'quick') quickDialog(); else if (t[0] === 'grid') toggleGrid(); else setTool(t[0]); };
    box.appendChild(b);
  }
}
function setTool(t) {
  if (S.edit) finishEdit();
  S.tool = t; if (t !== 'select') S.sel = null;
  document.querySelectorAll('.tool').forEach(b => b.classList.toggle('on', b.dataset.t === t || (b.dataset.t === 'grid' && !!S.grid)));
  stage.style.cursor = t === 'select' ? 'default' : t === 'erase' ? 'none' : 'crosshair';
  ering.style.display = 'none'; updateSel(); renderOpts(); renderProps();
}
function insertMask() {
  const ex = cs().Items.find(i => i.Kind === 'Mask');
  if (ex) { cs().Items.splice(cs().Items.indexOf(ex), 1); S.sel = null; }
  else { const m = newItemDefaults({ Kind: 'Mask', W: 360, H: 360, X: (S.deck.W - 360) / 2, Y: (S.deck.H - 360) / 2, Fill: { Color: '#CC2B2740' }, Stroke: '#FFFFFFFF', StrokeW: 3 }); cs().Items.push(m); if (!S.play) { S.sel = m; setTool('select'); } }
  renderStage(); commit();
}

function swatches(list, cur, onPick, none) {
  const d = document.createElement('div'); d.className = 'row';
  if (none) { const n = document.createElement('span'); n.className = 'sw none' + (!cur ? ' on' : ''); n.title = '無'; n.onclick = () => onPick(null); d.appendChild(n); }
  for (const c of list) { const s = document.createElement('span'); s.className = 'sw' + (cur && cur.toUpperCase() === c ? ' on' : ''); s.style.background = c; s.onclick = () => onPick(c); d.appendChild(s); }
  const ci = document.createElement('input'); ci.type = 'color'; ci.value = cur || '#ffffff'; ci.style.cssText = 'width:26px;height:26px;border:0;padding:0;background:none'; ci.title = '自訂顏色';
  ci.onchange = () => onPick(ci.value.toUpperCase()); d.appendChild(ci);
  return d;
}
function renderOpts() {
  const o = $('#opts'); o.innerHTML = '';
  if (S.tool === 'pen' || S.tool === 'hl') {
    o.append('顏色：', swatches(DEEP_PAL, S.pen.color, c => { S.pen.color = c; renderOpts(); }));
    const l = document.createElement('label'); l.innerHTML = `粗細 <input type="range" min="1" max="30" value="${S.pen.width}" style="width:140px"><b>${S.pen.width}</b>`;
    l.querySelector('input').oninput = e => { S.pen.width = +e.target.value; l.querySelector('b').textContent = S.pen.width; };
    o.appendChild(l);
  } else if (S.tool === 'erase') {
    const mk = (m, t) => { const b = document.createElement('button'); b.className = 'mini' + (S.er.mode === m ? ' on' : ''); b.textContent = t; b.onclick = () => { S.er.mode = m; renderOpts(); }; return b; };
    o.append('模式：', mk('whole', '整條筆跡'), mk('part', '點到哪擦到哪'));
    const l = document.createElement('label'); l.innerHTML = `大小 <input type="range" min="8" max="120" value="${S.er.size}" style="width:140px"><b>${S.er.size}</b>`;
    l.querySelector('input').oninput = e => { S.er.size = +e.target.value; l.querySelector('b').textContent = S.er.size; }; o.appendChild(l);
  } else {
    const h = document.createElement('span'); h.id = 'hint';
    h.textContent = S.tool === 'select' ? '點選物件可移動、縮放、旋轉；雙擊文字或表格儲存格可編輯文字。' : '在頁面上拖曳即可建立；按「✋ 選取」回到選取模式。';
    o.appendChild(h);
  }
}

/* ---------- 右側屬性 ---------- */
function applyRuns(f) { const it = S.sel; if (!it) return; it.Runs.forEach(f); refreshItem(it); commit(); }
function renderProps() {
  const p = $('#props'); p.innerHTML = '';
  const sec = t => { const d = document.createElement('div'); d.className = 'sec'; d.textContent = t; p.appendChild(d); };
  const btn = (t, f, cls = '') => { const b = document.createElement('button'); b.className = 'mini ' + cls; b.textContent = t; b.onclick = f; return b; };
  const row = (...c) => { const d = document.createElement('div'); d.className = 'row'; d.append(...c); p.appendChild(d); return d; };
  const it = S.sel;
  compProps(p, sec, row, btn);
  if (!it) {
    sec('頁面背景');
    p.appendChild(swatches(FILL_PAL, cs().Bg && cs().Bg.Color ? argbToHex(cs().Bg.Color) : null, c => { cs().Bg = { Color: toArgb(c) }; renderStage(); commit(); }));
    sec('小提醒');
    const h = document.createElement('div'); h.id = 'hint';
    h.innerHTML = '點選頁面上的物件，這裡會出現填色、文字等設定。<br>快捷鍵：Ctrl+Z 復原、Ctrl+Y 重做、Ctrl+C/V 複製貼上、Delete 刪除、F5 播放。';
    p.appendChild(h); return;
  }
  if (S.multi.length > 1) {   // 多選：只做整批操作
    sec(`已選取 ${S.multi.length} 個物件`);
    const texts = S.multi.filter(i => (!i.Kind || i.Kind === 'Shape') && hasText(i));
    if (texts.length) row(...['l', 'ctr', 'r'].map((a, i) => btn(['靠左', '置中', '靠右'][i], () => { texts.forEach(t => { t.Align = a; refreshItem(t); }); commit(); renderProps(); }, texts.every(t => t.Align === a) ? 'on' : '')));
    row(btn('🔗 組成群組', groupSel), ...(S.multi.some(m => m.Grp) ? [btn('✂ 拆開群組', ungroupSel)] : []));
    row(btn('⧉ 複製', () => dupSel()), btn('🗑 刪除', () => delSel()));
    return;
  }
  mathProps(p, it, sec);
  sec('🔗 超連結');
  { const li = document.createElement('input'); li.type = 'text'; li.placeholder = 'https://…（播放時浮出小圖示）'; li.value = it.Link || '';
    li.style.cssText = 'width:100%;border:1px solid var(--div);border-radius:9px;padding:6px 8px;box-sizing:border-box';
    li.onkeydown = e => e.stopPropagation(); li.onchange = () => { const v = li.value.trim(); if (v) it.Link = v; else delete it.Link; commit(); };
    p.appendChild(li); }
  const kind = it.Kind;
  if (kind === 'Shape' || kind === 'Mask') {
    sec(kind === 'Mask' ? '遮罩暗部顏色' : '填色');
    p.appendChild(swatches(FILL_PAL, it.Fill?.Color ? argbToHex(it.Fill.Color) : null, c => {
      if (kind === 'Mask') { it.Fill = { Color: '#CC' + c.slice(1) }; } else it.Fill = c ? { Color: toArgb(c) } : null;
      refreshItem(it); commit();
    }, kind !== 'Mask'));
  }
  if (kind !== 'Table') {
    sec(kind === 'Ink' || kind === 'Line' ? '顏色' : '框線');
    p.appendChild(swatches(DEEP_PAL.concat(FILL_PAL.slice(0, 3)), it.Stroke ? argbToHex(it.Stroke) : null, c => { it.Stroke = c ? toArgb(c) : null; if (c && !it.StrokeW) it.StrokeW = 2; refreshItem(it); commit(); renderProps(); }, kind === 'Shape'));
    const l = document.createElement('div'); l.innerHTML = `<div class="sec">粗細：<b>${it.StrokeW}</b></div><input type="range" min="0" max="30" step="0.5" value="${it.StrokeW}">`;
    l.querySelector('input').oninput = e => { it.StrokeW = +e.target.value; l.querySelector('b').textContent = it.StrokeW; refreshItem(it); };
    l.querySelector('input').onchange = () => commit(); p.appendChild(l);
  }
  if (kind === 'Line' || (kind === 'Shape' && it.Stroke && it.StrokeW > 0)) row(...[['── 實線', 'solid'], ['╌╌ 虛線', 'dash'], ['┈┈ 點線', 'dot']].map(([n, v]) => btn(n, () => { grpOf(it).filter(i => i.Kind === it.Kind && !isDim(i) && (i.Kind === 'Line' || (i.Stroke && i.StrokeW > 0))).forEach(i => { i.Dash = v; refreshItem(i); }); commit(); renderProps(); }, (it.Dash || 'solid') === v ? 'on' : '')));
  if (kind === 'Line') { row(btn('起點箭頭', () => { it.HeadArrow = !it.HeadArrow; refreshItem(it); commit(); renderProps(); }, it.HeadArrow ? 'on' : ''), btn('終點箭頭', () => { it.TailArrow = !it.TailArrow; refreshItem(it); commit(); renderProps(); }, it.TailArrow ? 'on' : '')); }
  if (kind === 'Shape') {
    sec('文字');
    const r0 = it.Runs[0] || { Size: 28, Color: '#FF4A4458', Bold: false, Italic: false, Underline: false, Font: null };
    const sz = document.createElement('input'); sz.type = 'number'; sz.min = 6; sz.max = 300; sz.value = Math.round(r0.Size); sz.style.cssText = 'width:70px;border:1px solid var(--div);border-radius:9px;padding:5px';
    sz.onchange = () => { const v = clamp(+sz.value || 28, 6, 300); if (!it.Runs.length) it.Runs = [{ Text: '', Size: v, Bold: false, Italic: false, Underline: false, Color: '#FF4A4458', Font: null }]; applyRuns(r => r.Size = v); };
    row('字級', sz,
      btn('B', () => applyRuns(r => r.Bold = !r0.Bold), r0.Bold ? 'on' : ''), btn('I', () => applyRuns(r => r.Italic = !r0.Italic), r0.Italic ? 'on' : ''), btn('U', () => applyRuns(r => r.Underline = !r0.Underline), r0.Underline ? 'on' : ''));
    row(...['l', 'ctr', 'r'].map((a, i) => btn(['靠左', '置中', '靠右'][i], () => { it.Align = a; refreshItem(it); commit(); renderProps(); }, it.Align === a ? 'on' : '')));
    sec('文字顏色'); p.appendChild(swatches(DEEP_PAL, argbToHex(r0.Color), c => applyRuns(r => r.Color = toArgb(c))));
    sec('字型');
    const f = document.createElement('input'); f.type = 'text'; f.setAttribute('list', 'fontlist'); f.value = r0.Font || ''; f.placeholder = '輸入或選擇字型名稱';
    f.onchange = () => applyRuns(r => r.Font = f.value.trim() || null);
    f.onfocus = loadFonts; p.appendChild(f);
    if (!$('#fontlist')) { const dl = document.createElement('datalist'); dl.id = 'fontlist'; dl.innerHTML = FONTS.map(x => `<option value="${x}">`).join(''); document.body.appendChild(dl); }
  }
  sec('位置與層次');
  const rot = document.createElement('input'); rot.type = 'number'; rot.value = Math.round(it.Rot); rot.style.cssText = 'width:70px;border:1px solid var(--div);border-radius:9px;padding:5px';
  rot.onchange = () => { it.Rot = +rot.value || 0; refreshItem(it); updateSel(); commit(); };
  row('旋轉°', rot);
  row(btn('移到最上', () => zOrder(it, true)), btn('移到最下', () => zOrder(it, false)));
  row(btn(it.Locked ? '🔓 解除鎖定' : '🔒 鎖定', () => { const v = !it.Locked; grpOf(it).forEach(m => m.Locked = v); updateSel(); commit(); renderProps(); }, it.Locked ? 'on' : ''), ...(it.Grp ? [btn('✂ 拆開群組', ungroupSel)] : []));
  row(btn('⧉ 複製', () => dupSel()), btn('🗑 刪除', () => delSel()));
}
let fontsLoaded = false;
async function loadFonts() {
  if (fontsLoaded || !window.queryLocalFonts) return; fontsLoaded = true;
  try { const l = await queryLocalFonts(); const names = [...new Set(l.map(f => f.family))].sort(); $('#fontlist').innerHTML = names.map(x => `<option value="${x}">`).join(''); } catch (e) { }
}
function zOrder(it, top) { const g = grpOf(it), rest = cs().Items.filter(i => !g.includes(i)), mem = cs().Items.filter(i => g.includes(i)); cs().Items = top ? rest.concat(mem) : mem.concat(rest); renderStage(); commit(); }
function delSel() { const it = S.sel; if (!it) return; grpOf(it).forEach(m => cs().Items.splice(cs().Items.indexOf(m), 1)); S.sel = null; renderStage(); commit(); renderProps(); }
function dupSel() { if (S.sel) dupItem(S.sel); }

/* ---------- 播放：超連結小圖示、填空遮罩、遊戲檢查、嵌入媒體 ---------- */
S.cov = new Set();
let lchip = null, ltimer = null, litem = null;
const normUrl = u => { u = (u || '').trim(); if (!u) return null; if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(u)) u = (u.includes('@') && !u.includes('/') ? 'mailto:' : 'https://') + u; return /^(https?|mailto):/i.test(u) ? u : null; };
function showChip(it) {
  if (!S.play || !it.Link) return; litem = it;
  if (!lchip) { lchip = document.createElement('a'); lchip.id = 'lchip'; lchip.textContent = '🔗'; lchip.target = '_blank'; lchip.rel = 'noopener noreferrer'; lchip.addEventListener('pointerdown', e => e.stopPropagation()); lchip.addEventListener('click', e => { if (!normUrl(litem && litem.Link)) { e.preventDefault(); toast('這個超連結不是有效的網址'); } }); document.body.appendChild(lchip); }
  lchip.href = normUrl(it.Link) || '#'; lchip.title = it.Link; posChip(); lchip.style.display = 'flex';
  clearTimeout(ltimer); ltimer = setTimeout(hideChip, 2000);
}
function posChip() { const n = litem && nodeOf(litem); if (!n || !lchip) return; const r = n.getBoundingClientRect(); lchip.style.left = Math.min(innerWidth - 40, r.right - 6) + 'px'; lchip.style.top = Math.max(4, r.top - 32) + 'px'; }
function hideChip() { clearTimeout(ltimer); if (lchip) lchip.style.display = 'none'; litem = null; }
let gchip = null, marks = [], mtimer = null;
function clearMarks() { clearTimeout(mtimer); marks.forEach(m => m.remove()); marks = []; }
function postStage() {
  hideChip(); clearMarks(); cutButton();
  if (gchip) gchip.style.display = 'none';
  if (!S.play) return;
  for (const it of S.cov) { const n = nodeOf(it); if (n) n.style.display = 'none'; }
  if (cs().Items.some(i => i.Zone != null)) {
    if (!gchip) { gchip = document.createElement('button'); gchip.id = 'gchip'; gchip.textContent = '✔ 檢查答案'; gchip.addEventListener('pointerdown', e => e.stopPropagation()); gchip.onclick = checkGame; document.body.appendChild(gchip); }
    gchip.style.display = 'block';
  }
}
function mark(txt, ok, x, y, big) {
  const d = document.createElement('div'); d.className = 'gmark' + (big ? ' big' : ''); d.textContent = txt; if (!big) d.style.background = ok ? '#2BB673' : '#E5484D';
  d.style.left = x + 'px'; d.style.top = y + 'px'; document.body.appendChild(d); marks.push(d);
}
function checkGame() {
  clearMarks(); const L = cs().Items, zones = L.filter(i => i.Zone != null); let ok = 0, n = 0;
  for (const c of L.filter(i => i.Ans != null)) {
    n++; const cx = c.X + c.W / 2, cy = c.Y + c.H / 2;
    const good = zones.some(z => z.Zone === c.Ans && cx >= z.X && cx <= z.X + z.W && cy >= z.Y && cy <= z.Y + z.H); if (good) ok++;
    const node = nodeOf(c); if (node) { const r = node.getBoundingClientRect(); mark(good ? '✔' : '✖', good, r.right - 14, r.top - 14); }
  }
  mark(n === 0 ? '沒有可檢查的卡片' : ok === n ? '🎉 全部答對了！（' + n + '/' + n + '）' : '答對 ' + ok + ' / ' + n + '，再調整看看', true, innerWidth / 2 - 130, 16, true);
  mtimer = setTimeout(clearMarks, 6000);
}
function playClick(it) {
  const m = mparse(it.Tag); if (!m) return;
  if (m.id === 'cover') { if (!it.Fill) return; S.cov.add(it); const n = nodeOf(it); if (n) n.style.display = 'none'; hideChip(); }
  else if (m.id === 'media') openMedia(m.params.url || '');
}
function resolveMedia(u) {
  u = (u || '').trim(); if (!u) return null;
  const y = u.match(/(?:youtube\.com\/watch\?(?:[^#]*&)?v=|youtu\.be\/|youtube\.com\/shorts\/|youtube\.com\/live\/)([\w-]{6,})/);
  if (y) return { t: 'frame', u: 'https://www.youtube.com/embed/' + y[1] + '?autoplay=1&rel=0' };
  if (/^blob:/.test(u) || /\.(mp4|webm|ogv|mov|m4v)(\?|$)/i.test(u)) return { t: 'video', u };
  if (/\.(mp3|wav|m4a|ogg|flac|aac)(\?|$)/i.test(u)) return { t: 'audio', u };
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(u)) u = 'https://' + u;
  return /^https?:/i.test(u) ? { t: 'frame', u } : null;
}
let mover = null;
function openMedia(url) {
  const r = resolveMedia(url); if (!r) { toast('這個媒體物件還沒有設定網址，請在編輯模式選取它並於右側設定'); return; }
  if (!mover) { mover = document.createElement('div'); mover.id = 'mover'; mover.innerHTML = '<button id="mclose" title="關閉">✕</button><div id="mbox"></div>'; document.body.appendChild(mover); mover.querySelector('#mclose').onclick = closeMedia; mover.addEventListener('pointerdown', e => e.stopPropagation()); }
  const box = mover.querySelector('#mbox'); box.innerHTML = '';
  const el = document.createElement(r.t === 'frame' ? 'iframe' : r.t);
  el.src = r.u; if (r.t === 'frame') { el.allow = 'autoplay; fullscreen; encrypted-media; picture-in-picture'; el.allowFullscreen = true; } else { el.controls = true; el.autoplay = true; }
  box.appendChild(el); mover.style.display = 'block';
}
function closeMedia() { if (!mover) return; mover.querySelector('#mbox').innerHTML = ''; mover.style.display = 'none'; }

/* ---------- 教學工具箱 ---------- */
const MCAT = MT.catalog();
const MODE_TXT = { rigid: '', pieces: '（零件可分開移動）', interactive: '（設定參數）' };
function mparse(tag) { if (!tag || !tag.startsWith('math|')) return null; const a = tag.split('|'); try { return { id: a[1], inst: a[2], params: JSON.parse(a.slice(3).join('|') || '{}') }; } catch (e) { return null; } }
function membersOf(it) { const m = mparse(it.Tag); return m ? cs().Items.filter(i => { const q = mparse(i.Tag); return q && q.inst === m.inst; }) : [it]; }
function placeMath(id, params, x, y, inst, locked) {
  const r = MT.make(id, params), t = MCAT.find(c => c.id === id); inst = inst || Math.random().toString(36).slice(2, 10);
  const tag = 'math|' + id + '|' + inst + '|' + JSON.stringify(r.params);
  const list = r.items.map(o => { const it = newItemDefaults(o); it.X += x; it.Y += y; it.Tag = tag; if (t.mode !== 'pieces') it.Grp = inst; if (locked) it.Locked = true; return it; });
  return S.grid && /^(shapes|freetri|freetrap|freequad)$/.test(id) ? MT.comp.fit(list, S.cm, r.params.kind || 'rect') : list;
}
function insertMath(id) {
  const r = MT.make(id, {});
  const items = placeMath(id, {}, Math.max(10, (S.deck.W - r.W) / 2), Math.max(10, (S.deck.H - r.H) / 2));
  cs().Items.push(...items); S.sel = items[0]; setTool('select'); renderStage(); commit(); renderProps(); closeMathPanel();
}
function regenMath(sel, params) {
  const m = mparse(sel.Tag), mem = membersOf(sel), x0 = Math.min(...mem.map(i => i.X)), y0 = Math.min(...mem.map(i => i.Y)), locked = sel.Locked && (MCAT.find(c => c.id === m.id) || {}).mode !== 'pieces';
  const at = cs().Items.indexOf(mem[0]);
  cs().Items = cs().Items.filter(i => !mem.includes(i));
  const items = placeMath(m.id, params, x0, y0, m.inst, locked);
  if (sel.Grp && sel.Grp !== m.inst) items.forEach(i => i.Grp = sel.Grp);
  cs().Items.splice(Math.min(at, cs().Items.length), 0, ...items); if (m.id === 'symmetry') symRemirror(m.inst); S.sel = items[0]; renderStage(); commit(); renderProps();
}
/* 快速出題：一行一個 → 排序題或文字框 */
function quickDialog() {
  if (S.edit) finishEdit();
  const d = document.createElement('dialog'); d.style.cssText = 'border:0;border-radius:16px;padding:18px;width:min(520px,90vw);box-shadow:0 10px 40px rgba(0,0,0,.25)';
  d.innerHTML = '<div style="margin-bottom:8px">📝 快速出題</div><div style="display:flex;gap:16px;flex-wrap:wrap">' +
    QKINDS.map((k, i) => `<label style="cursor:pointer"><input type="radio" name="qk" value="${i}" ${i ? '' : 'checked'}> ${k[1]}</label>`).join('') +
    '</div><div class="qh" style="white-space:pre-line;font-size:13px;margin:10px 0 8px;min-height:60px"></div><textarea rows="8" style="width:100%;box-sizing:border-box;font:18px sans-serif;padding:8px;white-space:pre"></textarea><div style="display:flex;gap:8px;align-items:center;margin-top:12px"><span class="qe" style="color:#E5484D;flex:1;font-size:13px"></span></div>';
  const ta = d.querySelector('textarea'), bar = d.lastChild;
  const mk = (t, f) => { const b = document.createElement('button'); b.textContent = t; b.style.cssText = 'border:0;border-radius:14px;padding:9px 18px;cursor:pointer;background:#E8E3F8'; b.onclick = f; bar.appendChild(b); return b; };
  mk('取消', () => d.close());
  const kind = () => QKINDS[+d.querySelector('input[name=qk]:checked').value][0];
  const ok = mk('插入到頁面', () => { const data = quickLines(ta.value).join('\n'), k = kind(); d.close(); insertQuick(data, k); });
  ok.style.background = '#CFF2E3';
  const check = () => { const msg = quickError(ta.value, kind()); ok.disabled = !!msg; ok.style.opacity = msg ? .5 : 1; d.querySelector('.qe').textContent = ta.value.trim() ? msg || '' : ''; d.querySelector('.qh').textContent = QKINDS.find(k => k[0] === kind())[2]; };
  ta.oninput = check; d.querySelectorAll('input[name=qk]').forEach(r => r.onchange = check); check();
  ta.addEventListener('keydown', e => { if (e.key === 'Tab') { e.preventDefault(); ta.setRangeText('\t', ta.selectionStart, ta.selectionEnd, 'end'); check(); } });
  d.onkeydown = e => e.stopPropagation(); d.onclose = () => d.remove();
  document.body.appendChild(d); d.showModal(); ta.focus();
}
const QKINDS = [
  ['sortgame', '🔢 排序', '一行一個，照「正確順序」寫，插入後自動打亂。\n例：1624年，荷蘭人占領臺南'],
  ['classify', '🗂 分類', '一行一類，寫成「分類名：項目、項目」。\n例：水果：蘋果、香蕉、橘子\n（項目是長句子時，分類名加冒號後，下面一行寫一個）'],
  ['matchgame', '🔗 配對', '一行一組，寫成「題目=答案」。\n例：dog=狗\n（也可以直接貼上 Word／Excel 的兩欄表格）'],
  ['text', '🔤 文字框', '一行一個文字框，不出題。']
];
const quickLines = t => t.split('\n').map(x => x.trim()).filter(Boolean);
function quickError(text, kind) {   // 格式不對時回傳說明
  const L = quickLines(text);
  if (!L.length) return '請輸入內容';
  if (kind === 'classify') {
    if (!/^[^:：]+[:：]/.test(L[0])) return '第一行要寫「分類名：」';
    if (!L.some(l => !/[:：]/.test(l)) && !L.some(l => /[:：].*\S/.test(l))) return '分類裡還沒有項目';
  }
  if (kind === 'matchgame') { const i = L.findIndex(l => !/^[^\t=＝:：]+[\t=＝:：]\s*\S/.test(l)); if (i >= 0) return `第 ${i + 1} 行要寫成「題目=答案」`; }
  return null;
}
function insertQuick(data, kind) {
  const only = kind === 'text';
  const items = placeMath(only ? 'sortgame' : kind, { data, quick: true, textonly: only }, 0, 0, Math.random().toString(36).slice(2, 10), false);
  const b = gBox(items), dx = Math.max(10, (S.deck.W - (b[2] - b[0])) / 2), dy = Math.max(10, (S.deck.H - (b[3] - b[1])) / 2);
  items.forEach(i => { i.X += dx; i.Y += dy; if (only) delete i.Tag; });
  cs().Items.push(...items); setTool('select'); renderStage(); commit(); selectMany(items);
}
/* 對稱畫板：在底板內畫的筆跡自動產生鏡射 */
function symBoards() {
  const by = {};
  for (const i of cs().Items) { const m = mparse(i.Tag); if (m && m.id === 'symmetry' && i.Grp) { const b = by[m.inst]; if (!b || i.W * i.H > b.it.W * b.it.H) by[m.inst] = { it: i, inst: m.inst, p: m.params }; } }
  return Object.values(by);
}
function symPt(b, x, y) {
  const cx = b.it.X + b.it.W / 2, cy = b.it.Y + b.it.H / 2, dx = x - cx, dy = y - cy; let r;
  if (b.p.kind === 'point') r = [-dx, -dy]; else r = { h: [dx, -dy], d1: [dy, dx], d2: [-dy, -dx] }[b.p.axis] || [-dx, dy];
  return [cx + r[0], cy + r[1]];
}
const inkWorld = it => { const o = []; for (let i = 0; i < it.Pts.length; i += 2) o.push([it.X + it.Pts[i] * it.W, it.Y + it.Pts[i + 1] * it.H]); return o; };
function symMirror(it, b) { const n = newInk(inkWorld(it).map(q => symPt(b, q[0], q[1])), it.Stroke, it.StrokeW); n.Tag = 'symmir|' + b.inst; return n; }
function symAfterInk(it) {
  const w = inkWorld(it)[0], b = symBoards().find(b => w[0] >= b.it.X && w[0] <= b.it.X + b.it.W && w[1] >= b.it.Y && w[1] <= b.it.Y + b.it.H);
  if (!b) return;
  it.Tag = 'symink|' + b.inst; const m = symMirror(it, b); cs().Items.push(m); refreshOrAppend(m);
}
function symRemirror(inst) {
  const b = symBoards().find(x => x.inst === inst); if (!b) return;
  const L = cs().Items.filter(i => i.Tag !== 'symmir|' + inst);
  cs().Items = L.concat(L.filter(i => i.Tag === 'symink|' + inst).map(i => symMirror(i, b)));
}
let mpanel = null;
function closeMathPanel() { if (mpanel) mpanel.style.display = 'none'; }
function toggleMathPanel(btn) {
  if (!mpanel) {
    mpanel = document.createElement('div'); mpanel.id = 'mpanel';
    mpanel.innerHTML = '<input type="text" id="msearch" placeholder="🔍 搜尋工具（例如：量角器、分數、時鐘）">';
    const tabs = document.createElement('div'); tabs.id = 'mtabs'; tabs.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;margin:8px 0';
    const body = document.createElement('div'); body.id = 'mbody'; body.style.cssText = 'min-height:250px'; mpanel.append(tabs, body);
    let cat = MCAT[0].cat;
    for (const c of new Set(MCAT.map(t => t.cat))) {
      const tb = document.createElement('button'); tb.textContent = c; tb.style.cssText = 'border:0;border-radius:12px;padding:5px 10px;cursor:pointer;font-weight:600;font-size:13px';
      tb.onclick = () => { cat = c; mpanel.querySelector('#msearch').value = ''; draw(''); }; tabs.appendChild(tb);
    }
    const draw = q => {
      body.innerHTML = '';
      for (const tb of tabs.children) tb.style.background = !q && tb.textContent === cat ? 'var(--lav)' : 'var(--lavs)';   // 搜尋中跨分類顯示
      for (const t of MCAT) {
        if (q ? !(t.name + t.cat + t.desc).includes(q) : t.cat !== cat) continue;
        const b = document.createElement('button'); b.className = 'mt'; b.title = t.desc;
        b.innerHTML = `<span>${t.icon}</span><em>${t.name}</em>${t.mode === 'interactive' ? '<i title="派送給學生時為圖片，學生無法操作">⚙</i>' : ''}`;
        b.onclick = () => insertMath(t.id); body.appendChild(b);
      }
    };
    draw(''); mpanel.querySelector('#msearch').oninput = e => draw(e.target.value.trim());
    mpanel.addEventListener('pointerdown', e => e.stopPropagation());
    document.body.appendChild(mpanel);
    document.addEventListener('pointerdown', e => { if (!e.target.closest('#mpanel') && !e.target.closest('.tool[data-t=math]')) closeMathPanel(); });
  }
  const r = btn.getBoundingClientRect();
  mpanel.style.left = Math.max(8, Math.min(innerWidth - 560, r.left - 260)) + 'px'; mpanel.style.top = r.bottom + 8 + 'px';
  mpanel.style.display = mpanel.style.display === 'block' ? 'none' : 'block';
}
function mathProps(p, it, sec) {
  const m = mparse(it.Tag); if (!m) return;
  const t = MCAT.find(c => c.id === m.id); if (!t) return;
  sec('🧮 ' + t.name + ' 設定');
  const vals = Object.assign({}, m.params);
  const apply = () => regenMath(it, vals);
  if (m.id === 'media') {
    const f = document.createElement('input'); f.type = 'file'; f.accept = 'video/*,audio/*'; f.style.display = 'none';
    f.onchange = () => { if (f.files[0]) { vals.url = URL.createObjectURL(f.files[0]); vals.title = vals.title === '點一下播放' ? f.files[0].name : vals.title; apply(); toast('本機檔案只在這次開啟網頁期間有效，存檔後再開需重新選擇'); } };
    const b = document.createElement('button'); b.className = 'mini'; b.textContent = '📂 選擇本機影片／聲音…'; b.onclick = () => f.click(); p.appendChild(b); p.appendChild(f);
  }
  if (m.id === 'symmetry') {
    const bar = document.createElement('div'); bar.style.cssText = 'display:flex;gap:6px;margin:6px 0;flex-wrap:wrap';
    const mk = (t, f) => { const b = document.createElement('button'); b.className = 'mini'; b.textContent = t; b.onclick = f; bar.appendChild(b); };
    mk('🔄 重新鏡射', () => { symRemirror(m.inst); S.sel = it; renderStage(); commit(); });
    mk('🧹 清除所畫的圖', () => { cs().Items = cs().Items.filter(i => i.Tag !== 'symink|' + m.inst && i.Tag !== 'symmir|' + m.inst); S.sel = it; renderStage(); commit(); });
    p.appendChild(bar);
  }
  for (const q of t.params) {
    const lab = document.createElement('label'); lab.style.cssText = 'display:block;margin:4px 0;font-size:12px;color:var(--sub)'; lab.textContent = q.label;
    let c;
    if (q.t === 'sel') { c = document.createElement('select'); for (const [v, l] of q.opts) { const o = document.createElement('option'); o.value = v; o.textContent = l; if (String(vals[q.k]) === String(v)) o.selected = true; c.appendChild(o); } c.onchange = () => { vals[q.k] = c.value; apply(); }; }
    else if (q.t === 'bool') { c = document.createElement('input'); c.type = 'checkbox'; c.checked = !!vals[q.k]; c.style.marginLeft = '8px'; c.onchange = () => { vals[q.k] = c.checked; apply(); }; }
    else if (q.t === 'text' && String(vals[q.k]).includes('\n')) { c = document.createElement('textarea'); c.rows = 5; c.style.width = '100%'; c.value = vals[q.k]; c.onchange = () => { vals[q.k] = c.value; apply(); }; c.onkeydown = e => e.stopPropagation(); }
    else { c = document.createElement('input'); c.type = q.t === 'text' ? 'text' : 'number'; if (q.t !== 'text') { c.min = q.min; c.max = q.max; } c.value = vals[q.k]; c.onchange = () => { vals[q.k] = q.t === 'text' ? c.value : Number(c.value); apply(); }; c.onkeydown = e => e.stopPropagation(); }
    lab.appendChild(document.createElement('br')); lab.appendChild(c); p.appendChild(lab);
  }
}

/* ---------- 檔案 ---------- */
function normalizeDeck(d) {
  if (!d || !Array.isArray(d.Slides)) throw new Error('這不是有效的白板專案檔。');
  const fixFill = f => { if (f && typeof f.Image === 'string' && f.Image && !f.Image.startsWith('§')) f.Image = imgKey(f.Image); return f || null; };
  const fixItem = it => { const n = newItemDefaults(it); n.Fill = fixFill(n.Fill); n.Runs = (n.Runs || []).map(r => Object.assign({ Size: 28, Bold: false, Italic: false, Underline: false, Color: '#FF4A4458', Font: null }, r)); return n; };
  d.W = d.W || 1280; d.H = d.H || 720;
  d.Slides = d.Slides.map(s => ({ Bg: fixFill(s.Bg) || { Color: '#FFFFFFFF' }, BgItems: (s.BgItems || []).map(fixItem), Items: (s.Items || []).map(fixItem) }));
  if (!d.Slides.length) d.Slides.push(blankSlide());
  return d;
}
function loadDeck(deck, name) { S.deck = deck; S.cur = 0; S.sel = null; S.name = name; resetHist(); setTool('select'); renderAll(); }
function confirmDiscard() { return !S.dirty || confirm('目前的白板有尚未儲存的變更，確定要放棄嗎？'); }
async function openFile(f) {
  const ext = (f.name.split('.').pop() || '').toLowerCase();
  try {
    if (ext === 'pptx') { if (!confirmDiscard()) return; toast('正在讀取簡報…', 8000); const d = await PptxImport(await f.arrayBuffer()); loadDeck(d, f.name); toast('已開啟：' + f.name + '（' + d.Slides.length + ' 頁）'); }
    else if (ext === 'mboard' || ext === 'json') { if (!confirmDiscard()) return; const d = normalizeDeck(JSON.parse(await f.text())); loadDeck(d, f.name); toast('已開啟：' + f.name); }
    else if (f.type.startsWith('image/')) await insertImage(f);
    else if (ext === 'pdf') { if (!confirmDiscard()) return; await importPdf(f); }
    else toast('不支援的檔案格式：' + f.name);
  } catch (e) { toast('開啟失敗：' + e.message, 5000); console.error(e); }
}
async function insertImage(f) {
  const buf = new Uint8Array(await f.arrayBuffer()), b64 = u8ToB64(buf);
  const bmp = await createImageBitmap(f);
  const k = Math.min(1, S.deck.W * .7 / bmp.width, S.deck.H * .7 / bmp.height), w = bmp.width * k, h = bmp.height * k;
  const it = newItemDefaults({ X: (S.deck.W - w) / 2, Y: (S.deck.H - h) / 2, W: w, H: h, Fill: { Image: imgKey(b64) } });
  cs().Items.push(it); S.sel = it; setTool('select'); renderStage(); commit(); renderProps();
}
async function importPdf(f) {
  toast('正在讀取 PDF…', 60000);
  if (!importPdf.ready) { pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([$('#pdfWorker').textContent], { type: 'text/javascript' })); importPdf.ready = true; }
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
  const deck = { W: 1280, H: 720, Slides: [] };
  for (let i = 1; i <= doc.numPages; i++) {
    toast(`正在轉換 PDF 第 ${i} / ${doc.numPages} 頁…`, 60000);
    const pg = await doc.getPage(i), v1 = pg.getViewport({ scale: 1 });
    if (i === 1) { const k0 = 1280 / Math.max(v1.width, v1.height); deck.W = Math.round(v1.width * k0); deck.H = Math.round(v1.height * k0); }
    const k = Math.min(deck.W / v1.width, deck.H / v1.height), w = v1.width * k, h = v1.height * k;
    const vp = pg.getViewport({ scale: w * 2 / v1.width }), c = document.createElement('canvas');
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    await pg.render({ canvasContext: x, viewport: vp }).promise;
    const b64 = c.toDataURL('image/jpeg', .9).split(',')[1];
    const sl = blankSlide(); sl.Items.push(newItemDefaults({ X: (deck.W - w) / 2, Y: (deck.H - h) / 2, W: w, H: h, Fill: { Image: imgKey(b64) } }));
    deck.Slides.push(sl); c.width = c.height = 0;
  }
  if (!deck.Slides.length) throw new Error('這份 PDF 沒有任何頁面。');
  loadDeck(deck, f.name); toast('已匯入 PDF：' + f.name + '（' + deck.Slides.length + ' 頁，每頁為可移動、縮放的圖片）', 4000);
}
function exportDeck() {
  return JSON.stringify(S.deck, (k, v) => v === null ? undefined : (k === 'Image' && typeof v === 'string' && v.startsWith('§') ? IMGS[v] : v), 0);
}
function download(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
function saveFile() {
  if (S.edit) finishEdit();
  const base = (S.name || '未命名').replace(/\.(pptx|mboard|json)$/i, '');
  download(base + '.mboard', new Blob([exportDeck()], { type: 'application/json' }));
  S.dirty = false; S.name = base + '.mboard'; $('#fname').textContent = S.name; toast('已儲存 ' + S.name + '，可在桌機版用「開啟專案」匯入。');
}
function printPdf() {
  if (S.edit) finishEdit();
  const pa = $('#printarea'); pa.innerHTML = '';
  for (const sl of S.deck.Slides) { const pg = document.createElement('div'); pg.className = 'pg'; pg.style.cssText = `width:${S.deck.W}px;height:${S.deck.H}px`; pg.appendChild(buildSlide(sl, S.deck.W, S.deck.H)); pa.appendChild(pg); }
  let st = $('#pstyle'); if (!st) { st = document.createElement('style'); st.id = 'pstyle'; document.head.appendChild(st); }
  st.textContent = `@page{size:${S.deck.W}px ${S.deck.H}px;margin:0}`;
  toast('在列印視窗把「目的地」選為「另存為 PDF」，邊界選「無」。', 5000);
  setTimeout(() => { print(); }, 300);
}
/* ---------- 自動儲存與復原（存在瀏覽器裡） ---------- */
let autoHi = null, autoWrote = false;
function autoStore(f) {
  return new Promise((ok, no) => {
    const q = indexedDB.open('mboard-auto', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('s');
    q.onerror = () => no(q.error);
    q.onsuccess = () => { const db = q.result, t = db.transaction('s', 'readwrite'), r = f(t.objectStore('s')); t.oncomplete = () => { db.close(); ok(r.result); }; t.onerror = () => { db.close(); no(t.error); }; };
  });
}
async function autoSave() {
  if (S.play || S.edit) return;
  try {
    if (!S.dirty) { if (autoWrote) { autoWrote = false; autoHi = null; await autoStore(s => s.delete('last')); } return; }
    const key = S.hist[S.hi]; if (key === autoHi) return;
    await autoStore(s => s.put({ json: exportDeck(), name: S.name, t: Date.now() }, 'last'));
    autoHi = key; autoWrote = true;
  } catch (e) { console.warn(e); }
}
async function offerRecovery() {
  try {
    const rec = await autoStore(s => s.get('last')); if (!rec) return;
    const when = new Date(rec.t).toLocaleString('zh-TW', { hour12: false });
    if (confirm(`上次「${rec.name || '未命名'}」還沒儲存就關閉了（自動儲存於 ${when}）。\n要復原嗎？\n\n按「取消」會刪除這份自動儲存。`)) {
      loadDeck(normalizeDeck(JSON.parse(rec.json)), rec.name); S.dirty = true; autoWrote = true;
    } else await autoStore(s => s.delete('last'));
  } catch (e) { console.warn(e); }
}
setInterval(autoSave, 20000);

/* ---------- 倒數計時器 ---------- */
const CD = { left: 180, preset: 180, end: 0, run: 0, el: null };
function beep() {
  try { const a = new (window.AudioContext || window.webkitAudioContext)(); for (let i = 0; i < 4; i++) { const o = a.createOscillator(), g = a.createGain(); o.frequency.value = 1200; g.gain.value = .25; o.connect(g).connect(a.destination); o.start(a.currentTime + i * .37); o.stop(a.currentTime + i * .37 + .25); } setTimeout(() => a.close(), 2500); } catch (e) { }
}
function showLeft() {
  const s = Math.ceil(CD.left), t = CD.el.querySelector('b');
  t.textContent = String(s / 60 | 0).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  t.style.color = s === 0 ? '#E5484D' : s <= 10 ? '#FF9F68' : '#4A4458';
  CD.el.querySelector('[data-go]').textContent = CD.run ? '⏸ 暫停' : CD.left > 0 && CD.left < CD.preset ? '▶ 繼續' : '▶ 開始';
}
function stopCd() { clearInterval(CD.run); CD.run = 0; }
function closeTimer() { stopCd(); if (CD.el) CD.el.style.display = 'none'; }
function toggleTimer() {
  if (CD.el && CD.el.style.display !== 'none') return closeTimer();
  if (!CD.el) {
    const d = CD.el = document.createElement('div'); d.id = 'cdown';
    d.style.cssText = 'position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:60;background:rgba(255,255,255,.97);border-radius:22px;box-shadow:0 4px 18px rgba(90,70,140,.25);padding:6px 18px 12px;text-align:center;white-space:nowrap';
    d.innerHTML = '<b style="display:block;font-size:64px;line-height:1.15"></b><div></div><div></div>';
    const [r1, r2] = d.querySelectorAll('div');
    const mk = (row, text, f) => { const b = document.createElement('button'); b.className = 'pill'; b.textContent = text; b.style.margin = '3px'; b.onclick = () => { f(); showLeft(); }; row.appendChild(b); return b; };
    for (const m of [1, 3, 5, 10]) mk(r1, m + ' 分', () => { stopCd(); CD.left = CD.preset = m * 60; });
    mk(r1, '＋30秒', () => { CD.left += 30; CD.end += 30000; });
    mk(r2, '', () => {
      if (CD.run) { stopCd(); CD.left = Math.max(0, (CD.end - Date.now()) / 1000); return; }
      if (CD.left <= 0) CD.left = CD.preset;
      CD.end = Date.now() + CD.left * 1000;
      CD.run = setInterval(() => { CD.left = Math.max(0, (CD.end - Date.now()) / 1000); if (CD.left <= 0) { stopCd(); beep(); } showLeft(); }, 200);
    }).dataset.go = 1;
    mk(r2, '↺ 重設', () => { stopCd(); CD.left = CD.preset; });
    mk(r2, '✕', closeTimer);
    document.body.appendChild(d);
  }
  CD.el.style.display = ''; showLeft();
}
{ const b = document.createElement('button'); b.id = 'pTimer'; b.textContent = '⏱'; b.title = '倒數計時器'; b.onclick = toggleTimer; $('#pnav').appendChild(b); }

function newBoard() { if (!confirmDiscard()) return; loadDeck({ W: 1280, H: 720, Slides: [blankSlide()] }, ''); }

/* ---------- 播放 ---------- */
const PTOOLS = [['select', '✋', '移動'], ['pen', '🖊', '畫筆'], ['hl', '🖍', '螢光筆'], ['erase', '🧽', '橡皮擦'], ['mask', '◐', '遮罩']];
function startPlay() {
  if (S.edit) finishEdit();
  S.play = true; S.sel = null; S.cov = new Set(); document.body.classList.add('play'); setTool('select');
  const pt = $('#ptools'); pt.innerHTML = '';
  for (const t of PTOOLS) {
    const b = document.createElement('button'); b.className = 'tool' + (t[0] === 'select' ? ' on' : ''); b.dataset.t = t[0]; b.innerHTML = `<span>${t[1]}</span><em>${t[2]}</em>`;
    b.onclick = () => { if (t[0] === 'mask') insertMask(); else { setTool(t[0]); pt.querySelectorAll('.tool').forEach(x => x.classList.toggle('on', x.dataset.t === t[0])); } };
    pt.appendChild(b);
  }
  const op = document.createElement('div'); op.id = 'popts'; pt.appendChild(op); renderPlayOpts();
  document.documentElement.requestFullscreen?.().catch(() => { });
  setTimeout(() => { layout(); renderStage(); }, 150);
}
function renderPlayOpts() {
  const o = $('#popts'); if (!o) return; o.innerHTML = '';
  o.appendChild(swatches(DEEP_PAL, S.pen.color, c => { S.pen.color = c; renderPlayOpts(); }));
  const r = document.createElement('input'); r.type = 'range'; r.min = 1; r.max = 30; r.value = S.pen.width; r.oninput = () => S.pen.width = +r.value; o.appendChild(r);
}
function endPlay() {
  if (!S.play) return; S.play = false; closeMedia(); hideChip(); clearMarks(); closeTimer(); document.body.classList.remove('play'); $('#ptools').classList.remove('open');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
  setTool('select'); setTimeout(() => { layout(); renderAll(); }, 100);
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && S.play) endPlay(); });
function go(d) { const n = clamp(S.cur + d, 0, S.deck.Slides.length - 1); if (n === S.cur) return; S.cur = n; S.sel = null; if (S.play) { renderStage(); } else renderAll(); }
$('#pPrev').onclick = () => go(-1); $('#pNext').onclick = () => go(1); $('#pexit').onclick = endPlay;
$('#ptab').onclick = () => { $('#ptools').classList.toggle('open'); $('#ptab').textContent = $('#ptools').classList.contains('open') ? '›' : '‹'; };
$('#bPlay').onclick = startPlay;

/* ---------- 鍵盤 ---------- */
addEventListener('keydown', e => {
  if (S.edit) return;
  if (e.target.matches && e.target.matches('input[type=text],input[type=number],select')) return;
  const ctrl = e.ctrlKey || e.metaKey, k = e.key;
  if (S.play) {
    if (k === 'Escape') endPlay();
    else if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(k)) { e.preventDefault(); go(1); }
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(k)) { e.preventDefault(); go(-1); }
    else if (ctrl && k.toLowerCase() === 'z') { e.preventDefault(); undo(); }
    return;
  }
  if (ctrl && k.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if (ctrl && k.toLowerCase() === 'y') { e.preventDefault(); redo(); }
  else if (ctrl && k.toLowerCase() === 's') { e.preventDefault(); saveFile(); }
  else if (ctrl && (k === '=' || k === '+')) { e.preventDefault(); setZoom(S.zoom * 1.2); }
  else if (ctrl && k === '-') { e.preventDefault(); setZoom(S.zoom / 1.2); }
  else if (ctrl && k === '0') { e.preventDefault(); setZoom(1); }
  else if (ctrl && k.toLowerCase() === 'o') { e.preventDefault(); $('#fileIn').click(); }
  else if (ctrl && k.toLowerCase() === 'c' && S.sel) { S.clip = clone(S.sel); }
  else if (ctrl && k.toLowerCase() === 'x' && S.sel) { S.clip = clone(S.sel); delSel(); }
  else if (ctrl && k.toLowerCase() === 'g') { e.preventDefault(); e.shiftKey ? ungroupSel() : groupSel(); }
  else if (ctrl && k.toLowerCase() === 'd') { e.preventDefault(); dupSel(); }
  else if (ctrl && k.toLowerCase() === 'v' && S.clip) { const c = clone(S.clip); c.X += 24; c.Y += 24; S.clip = clone(c); cs().Items.push(c); S.sel = c; renderStage(); commit(); renderProps(); }
  else if ((k === 'Delete' || k === 'Backspace') && S.sel) { e.preventDefault(); delSel(); }
  else if (k === 'F5') { e.preventDefault(); startPlay(); }
  else if (k === 'Escape') { if (S.tool !== 'select') setTool('select'); else { S.sel = null; updateSel(); renderProps(); } }
  else if (k === 'PageDown') go(1); else if (k === 'PageUp') go(-1);
  else if (S.sel && !S.sel.Locked && k.startsWith('Arrow')) {
    e.preventDefault(); const d = e.shiftKey ? 10 : 1, it = S.sel;
    if (k === 'ArrowLeft') it.X -= d; else if (k === 'ArrowRight') it.X += d; else if (k === 'ArrowUp') it.Y -= d; else it.Y += d;
    const n = nodeOf(it); if (n) { n.style.left = it.X + 'px'; n.style.top = it.Y + 'px'; } updateSel();
    clearTimeout(nudgeT); nudgeT = setTimeout(commit, 400);
  }
});
let nudgeT = 0;
addEventListener('paste', e => {
  if (S.edit || S.play) return;
  const f = [...(e.clipboardData?.files || [])].find(x => x.type.startsWith('image/')); if (f) { e.preventDefault(); insertImage(f); }
});
addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); openFile(f); } });
addEventListener('beforeunload', e => { if (S.dirty) { e.preventDefault(); e.returnValue = ''; } });

/* ---------- 選單與初始化 ---------- */
$('#bFile').onclick = e => { e.stopPropagation(); $('#mFile').classList.toggle('show'); };
document.addEventListener('click', () => $('#mFile').classList.remove('show'));
$('#mOpen').onclick = () => $('#fileIn').click(); $('#mSave').onclick = saveFile; $('#mPdf').onclick = printPdf; $('#mNew').onclick = newBoard;
$('#fileIn').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) openFile(f); };
$('#imgIn').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) insertImage(f).catch(x => toast('無法讀取圖片')); };
$('#bUndo').onclick = undo; $('#bRedo').onclick = redo;
buildTools(); setTool('select'); resetHist(); renderAll();
offerRecovery();
new ResizeObserver(layout).observe(center);
</script>
</body>
</html>
