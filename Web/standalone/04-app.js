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
const grpOf = it => it.Grp ? cs().Items.filter(i => i.Grp === it.Grp) : [it];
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
  if (!it || S.play || S.tool !== 'select') { selbox.style.display = 'none'; return; }
  const hs = 12 / S.scale;
  if (it.Locked || it.Grp) {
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
    if (h && S.sel && !S.play && !S.sel.Locked) {
      const it = S.sel;
      if (it.Grp) {
        const m = grpOf(it), g = gBox(m);
        if (h === 'grot') act = { k: 'grot', cx: (g[0] + g[2]) / 2, cy: (g[1] + g[3]) / 2, a0: Math.atan2(p.y - (g[1] + g[3]) / 2, p.x - (g[0] + g[2]) / 2) * 180 / Math.PI, mem: m.map(i => [i, i.X + i.W / 2, i.Y + i.H / 2, i.Rot]) };
        else act = { k: 'grz', h, g, mem: m.map(i => [i, i.X, i.Y, i.W, i.H]) };
      }
      else
      act = { k: h === 'rot' ? 'rot' : 'rz', h, it, o: { ...it, Pts: it.Pts }, cx: it.X + it.W / 2, cy: it.Y + it.H / 2 };
    } else {
      const it = topHit(p);
      if (it) {
        if (!S.play) { S.sel = it; renderProps(); } else { clk = { it, x: e.clientX, y: e.clientY }; showChip(it); }
        if (!it.Locked) act = { k: 'mv', it, ox: p.x, oy: p.y, x0: it.X, y0: it.Y, moved: false, mem: grpOf(it).map(m => [m, m.X, m.Y]) };
      } else if (!S.play) { S.sel = null; renderProps(); }
      updateSel();
    }
  } else if (tool === 'pen' || tool === 'hl') {
    act = { k: 'draw', pts: [[p.x, p.y]] };
  } else if (tool === 'erase') {
    act = { k: 'erase', changed: false }; eraseAt(p);
  } else if (['text', 'rect', 'ellipse', 'line', 'arrow'].includes(tool)) {
    const it = makeShape(tool, p); cs().Items.push(it); S.sel = it;
    act = { k: 'create', it, sx: p.x, sy: p.y, tool }; refreshOrAppend(it);
  }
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
  const p = pt(e);
  switch (act.k) {
    case 'mv': {
      const dx = p.x - act.ox, dy = p.y - act.oy;
      if (!act.moved && Math.hypot(dx, dy) * S.scale < 3) return;
      act.moved = true;
      for (const [m, mx, my] of act.mem) { m.X = mx + dx; m.Y = my + dy; const n = nodeOf(m); if (n) { n.style.left = m.X + 'px'; n.style.top = m.Y + 'px'; } }
      if (S.play && litem) showChip(litem);
      updateSel(); break;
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
      if (e.shiftKey && hx && hy) { const k = Math.max((r - l) / ow, (b - t) / oh); if (hx === 1) r = l + ow * k; else l = r - ow * k; if (hy === 1) b = t + oh * k; else t = b - oh * k; }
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
      else { it.X = Math.min(act.sx, p.x); it.Y = Math.min(act.sy, p.y); it.W = Math.max(1, Math.abs(dx)); it.H = Math.max(1, Math.abs(dy)); act.dragged = Math.hypot(dx, dy) * S.scale > 6; }
      refreshOrAppend(it); break;
    }
  }
});
addEventListener('pointerup', e => {
  if (clk) { const c = clk; clk = null; if (Math.hypot(e.clientX - c.x, e.clientY - c.y) < 5) playClick(c.it); }
  if (!act) return; const a = act; act = null;
  switch (a.k) {
    case 'mv': if (a.moved) commit(); break;
    case 'rz': case 'rot': case 'grz': case 'grot': commit(); break;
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
      else if (!a.dragged) { it.W = 220; it.H = 140; it.X = a.sx - 110; it.Y = a.sy - 70; refreshOrAppend(it); }
      setTool('select'); commit(); break;
    }
  }
  updateSel(); renderProps();
});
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
  if (!S.play) { S.sel = it; updateSel(); renderProps(); }
  const mk = (t, f) => { const b = document.createElement('button'); b.textContent = t; b.onclick = () => { ctx.style.display = 'none'; f(); }; ctx.appendChild(b); };
  ctx.innerHTML = '';
  if (!S.play) mk('⧉ 複製物件', () => dupItem(it));
  mk(it.Locked ? '🔓 解除鎖定' : '🔒 鎖定（不可移動）', () => { const v = !it.Locked; grpOf(it).forEach(m => m.Locked = v); updateSel(); commit(); });
  if (it.Grp) mk('✂ 拆開成單筆物件', () => { grpOf(it).forEach(m => m.Grp = null); updateSel(); commit(); });
  if (!S.play) mk('🗑 刪除', () => { S.sel = it; delSel(); });
  ctx.style.display = 'block'; ctx.style.left = Math.min(e.clientX, innerWidth - 190) + 'px'; ctx.style.top = Math.min(e.clientY, innerHeight - 170) + 'px';
});
addEventListener('pointerdown', e => { if (!e.target.closest('#ctx')) ctx.style.display = 'none'; }, true);
function dupItem(it) {
  const g = it.Grp ? Math.random().toString(36).slice(2) : null, ni = Math.random().toString(36).slice(2, 10); let last = null;
  for (const m of grpOf(it)) { const c = clone(m); c.X += 24; c.Y += 24; c.Locked = false; c.Grp = g; if (c.Tag) { const q = mparse(c.Tag); if (q) c.Tag = 'math|' + q.id + '|' + ni + '|' + JSON.stringify(q.params); } cs().Items.push(c); if (m === it) last = c; }
  S.sel = last; renderStage(); commit(); renderProps();
}

/* ---------- 文字編輯 ---------- */
stage.addEventListener('dblclick', e => {
  if (S.play || S.tool !== 'select') return;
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
  ['text', '🅰', '文字'], ['rect', '▭', '矩形'], ['ellipse', '◯', '圓形'], ['line', '╱', '直線'], ['arrow', '➔', '箭頭'], ['image', '🖼', '圖片'], ['mask', '◐', '圓形遮罩'], ['math', '📐', '教學工具箱']
];
function buildTools() {
  const box = $('#tools'); box.innerHTML = '';
  for (const t of TOOLS) {
    if (t === '|') { const s = document.createElement('div'); s.className = 'sep'; box.appendChild(s); continue; }
    const b = document.createElement('button'); b.className = 'tool'; b.dataset.t = t[0]; b.innerHTML = `<span>${t[1]}</span><em>${t[2]}</em>`;
    b.onclick = () => { if (t[0] === 'image') $('#imgIn').click(); else if (t[0] === 'mask') insertMask(); else if (t[0] === 'math') toggleMathPanel(b); else setTool(t[0]); };
    box.appendChild(b);
  }
}
function setTool(t) {
  if (S.edit) finishEdit();
  S.tool = t; if (t !== 'select') S.sel = null;
  document.querySelectorAll('.tool').forEach(b => b.classList.toggle('on', b.dataset.t === t));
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
  if (!it) {
    sec('頁面背景');
    p.appendChild(swatches(FILL_PAL, cs().Bg && cs().Bg.Color ? argbToHex(cs().Bg.Color) : null, c => { cs().Bg = { Color: toArgb(c) }; renderStage(); commit(); }));
    sec('小提醒');
    const h = document.createElement('div'); h.id = 'hint';
    h.innerHTML = '點選頁面上的物件，這裡會出現填色、文字等設定。<br>快捷鍵：Ctrl+Z 復原、Ctrl+Y 重做、Ctrl+C/V 複製貼上、Delete 刪除、F5 播放。';
    p.appendChild(h); return;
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
  row(btn('移到最上', () => { const L = cs().Items; L.splice(L.indexOf(it), 1); L.push(it); renderStage(); commit(); }), btn('移到最下', () => { const L = cs().Items; L.splice(L.indexOf(it), 1); L.unshift(it); renderStage(); commit(); }));
  row(btn(it.Locked ? '🔓 解除鎖定' : '🔒 鎖定', () => { const v = !it.Locked; grpOf(it).forEach(m => m.Locked = v); updateSel(); commit(); renderProps(); }, it.Locked ? 'on' : ''), ...(it.Grp ? [btn('✂ 拆開', () => { grpOf(it).forEach(m => m.Grp = null); updateSel(); commit(); renderProps(); })] : []));
  row(btn('⧉ 複製', () => dupSel()), btn('🗑 刪除', () => delSel()));
}
let fontsLoaded = false;
async function loadFonts() {
  if (fontsLoaded || !window.queryLocalFonts) return; fontsLoaded = true;
  try { const l = await queryLocalFonts(); const names = [...new Set(l.map(f => f.family))].sort(); $('#fontlist').innerHTML = names.map(x => `<option value="${x}">`).join(''); } catch (e) { }
}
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
  hideChip(); clearMarks();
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
function membersOf(it) { const m = mparse(it.Tag); return m ? cs().Items.filter(i => { const q = mparse(i.Tag); return q && q.inst === m.inst && i.Grp === it.Grp; }) : [it]; }
function placeMath(id, params, x, y, inst, locked) {
  const r = MT.make(id, params), t = MCAT.find(c => c.id === id); inst = inst || Math.random().toString(36).slice(2, 10);
  const tag = 'math|' + id + '|' + inst + '|' + JSON.stringify(r.params);
  return r.items.map(o => { const it = newItemDefaults(o); it.X += x; it.Y += y; it.Tag = tag; if (t.mode !== 'pieces') it.Grp = inst; if (locked) it.Locked = true; return it; });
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
  cs().Items.splice(Math.min(at, cs().Items.length), 0, ...items); if (m.id === 'symmetry') symRemirror(m.inst); S.sel = items[0]; renderStage(); commit(); renderProps();
}
/* 對稱畫板：在底板內畫的筆跡自動產生鏡射 */
function symBoards() {
  const by = {};
  for (const i of cs().Items) { const m = mparse(i.Tag); if (m && m.id === 'symmetry' && i.Grp === m.inst) { const b = by[m.inst]; if (!b || i.W * i.H > b.it.W * b.it.H) by[m.inst] = { it: i, inst: m.inst, p: m.params }; } }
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
    const body = document.createElement('div'); body.id = 'mbody'; mpanel.appendChild(body);
    const draw = q => {
      body.innerHTML = ''; let lastCat = '';
      for (const t of MCAT) {
        if (q && !(t.name + t.cat + t.desc).includes(q)) continue;
        if (t.cat !== lastCat) { lastCat = t.cat; const h = document.createElement('div'); h.className = 'sec'; h.textContent = t.cat; body.appendChild(h); }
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
  if (!S.play) return; S.play = false; closeMedia(); hideChip(); clearMarks(); document.body.classList.remove('play'); $('#ptools').classList.remove('open');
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
new ResizeObserver(layout).observe(center);
</script>
</body>
</html>
