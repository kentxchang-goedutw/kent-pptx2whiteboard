/* ================= 資料模型（與桌機版 .mboard 欄位完全相同） ================= */
function newItemDefaults(o) {
  return Object.assign({
    Kind: 'Shape', Geom: 'rect', PathData: null, Adj: 0.16667, X: 0, Y: 0, W: 100, H: 100, Rot: 0, Locked: false, Grp: null, FlipH: false, FlipV: false,
    Fill: null, Crop: null, Stroke: null, StrokeW: 0, Dash: 'solid', HeadArrow: false, TailArrow: false,
    Runs: [], Align: 'l', Anchor: 't', Insets: [9.6, 4.8, 9.6, 4.8], Wrap: true, Pts: null, Cells: null, ColW: null, RowH: null
  }, o || {});
}
function blankSlide() { return { Bg: { Color: '#FFFFFFFF' }, BgItems: [], Items: [] }; }
const hasText = it => it.Runs.some(r => r.Text.length > 0);
const itemVisible = it => it.Kind !== 'Shape' || it.Fill || (it.Stroke && it.StrokeW > 0) || hasText(it) || it.PathData;

/* ================= 顏色 ================= */
function css(c) {
  if (!c) return 'transparent';
  c = c.replace('#', '');
  if (c.length === 6) return '#' + c;
  const a = parseInt(c.slice(0, 2), 16) / 255;
  return `rgba(${parseInt(c.slice(2, 4), 16)},${parseInt(c.slice(4, 6), 16)},${parseInt(c.slice(6, 8), 16)},${+a.toFixed(3)})`;
}
const toArgb = h => '#FF' + h.replace('#', '').toUpperCase();
const argbToHex = c => '#' + (c || '#FF000000').replace('#', '').slice(-6);

/* ================= 渲染 ================= */
const SVGNS = 'http://www.w3.org/2000/svg';
const PRESETS = {
  triangle: 'M50,0 L100,100 L0,100 Z', rtTriangle: 'M0,0 L100,100 L0,100 Z', diamond: 'M50,0 L100,50 L50,100 L0,50 Z', flowChartDecision: 'M50,0 L100,50 L50,100 L0,50 Z',
  parallelogram: 'M25,0 L100,0 L75,100 L0,100 Z', trapezoid: 'M25,0 L75,0 L100,100 L0,100 Z', pentagon: 'M50,0 L100,38 L81,100 L19,100 L0,38 Z',
  hexagon: 'M25,0 L75,0 L100,50 L75,100 L25,100 L0,50 Z', homePlate: 'M0,0 L75,0 L100,50 L75,100 L0,100 Z', chevron: 'M0,0 L70,0 L100,50 L70,100 L0,100 L30,50 Z',
  rightArrow: 'M0,30 L60,30 L60,0 L100,50 L60,100 L60,70 L0,70 Z', leftArrow: 'M100,30 L40,30 L40,0 L0,50 L40,100 L40,70 L100,70 Z',
  upArrow: 'M30,100 L30,40 L0,40 L50,0 L100,40 L70,40 L70,100 Z', downArrow: 'M30,0 L70,0 L70,60 L100,60 L50,100 L0,60 L30,60 Z',
  star5: 'M50,0 L61,35 L98,35 L68,57 L79,91 L50,70 L21,91 L32,57 L2,35 L39,35 Z',
  plus: 'M33,0 L67,0 L67,33 L100,33 L100,67 L67,67 L67,100 L33,100 L33,67 L0,67 L0,33 L33,33 Z',
  mathPlus: 'M33,0 L67,0 L67,33 L100,33 L100,67 L67,67 L67,100 L33,100 L33,67 L0,67 L0,33 L33,33 Z',
  heart: 'M50,95 C-30,40 20,-10 50,25 C80,-10 130,40 50,95 Z',
  bentConnector2: 'M0,0 L100,0 L100,100', bentConnector3: 'M0,0 L50,0 L50,100 L100,100', bentConnector4: 'M0,0 L50,0 L50,100 L100,100', bentConnector5: 'M0,0 L50,0 L50,100 L100,100',
  curvedConnector2: 'M0,0 C60,0 100,40 100,100', curvedConnector3: 'M0,0 C50,0 50,100 100,100', curvedConnector4: 'M0,0 C50,0 50,100 100,100', curvedConnector5: 'M0,0 C50,0 50,100 100,100'
};
const DASH = { dash: '4 3', sysDash: '4 3', lgDash: '8 3', dot: '1 2', sysDot: '1 2', dashDot: '4 2 1 2' };
const el = (tag, attrs, parent) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };
let defSeq = 0;

function fontStack(f) { if (f === '標楷體') f = '標楷體,DFKai-SB,BiauKai,Kaiti TC,KaiTi'; return (f ? f.split(',').map(x => `"${x.trim()}"`).join(',') + ',' : '') + '"Microsoft JhengHei UI","PingFang TC","Noto Sans TC",sans-serif'; }

/** 把填色（純色/漸層/圖片）寫入 svg 的 defs，回傳 fill 屬性值 */
function svgFill(svg, f, crop) {
  if (!f) return 'none';
  const id = 'f' + (++defSeq);
  if (f.Image) {
    const pat = el('pattern', { id, width: 1, height: 1, patternContentUnits: 'objectBoundingBox' }, svg);
    let l = 0, t = 0, r = 0, b = 0;
    if (crop) { [l, t, r, b] = crop.map(v => Math.max(0, v)); }
    const kw = Math.max(.01, 1 - l - r), kh = Math.max(.01, 1 - t - b);
    const im = el('image', { x: -l / kw, y: -t / kh, width: 1 / kw, height: 1 / kh, preserveAspectRatio: 'none' }, pat);
    im.setAttribute('href', imgUri(f.Image));
    return `url(#${id})`;
  }
  if (f.Stops && f.Stops.length >= 2) {
    let g;
    if (f.Radial) g = el('radialGradient', { id }, svg);
    else {
      const a = f.Angle * Math.PI / 180, cs = Math.cos(a) / 2, sn = Math.sin(a) / 2;
      g = el('linearGradient', { id, x1: .5 - cs, y1: .5 - sn, x2: .5 + cs, y2: .5 + sn }, svg);
    }
    for (const s of f.Stops) { const c = css(s.Color); const st = el('stop', { offset: s.Pos }, g); st.style.stopColor = c; }
    return `url(#${id})`;
  }
  return f.Color ? css(f.Color) : 'none';
}

function shapeSvg(it) {
  const w = Math.max(0, it.W), h = Math.max(0, it.H);
  const svg = el('svg', { width: w, height: h, viewBox: `0 0 ${w} ${h}` });
  svg.style.cssText = 'position:absolute;left:0;top:0;overflow:visible;pointer-events:none';
  const fill = svgFill(svg, it.Fill, it.Crop);
  const sw = it.Stroke && it.StrokeW > 0 ? it.StrokeW : 0;
  let s;
  const dPath = it.PathData || (!['rect', 'ellipse', 'roundRect', 'flowChartTerminator', 'round2SameRect', 'snipRoundRect'].includes(it.Geom) ? PRESETS[it.Geom] : null);
  if (dPath) {
    s = el('path', { d: dPath, transform: `scale(${w / 100},${h / 100})`, 'vector-effect': 'non-scaling-stroke' }, svg);
  } else if (it.Geom === 'ellipse') s = el('ellipse', { cx: w / 2, cy: h / 2, rx: w / 2, ry: h / 2 }, svg);
  else if (['roundRect', 'flowChartTerminator', 'round2SameRect', 'snipRoundRect'].includes(it.Geom)) {
    const r = Math.min(w, h) * (it.Geom === 'flowChartTerminator' ? .5 : it.Adj);
    s = el('rect', { width: w, height: h, rx: r, ry: r }, svg);
  } else s = el('rect', { width: w, height: h }, svg);
  s.setAttribute('fill', fill);
  if (sw) {
    s.setAttribute('stroke', css(it.Stroke)); s.setAttribute('stroke-width', sw); s.setAttribute('stroke-linejoin', 'round');
    if (DASH[it.Dash]) s.setAttribute('stroke-dasharray', DASH[it.Dash].split(' ').map(v => v * sw).join(' '));
    if (dPath) s.setAttribute('vector-effect', 'non-scaling-stroke');
  }
  if (it.FlipH || it.FlipV) svg.style.transform = `scale(${it.FlipH ? -1 : 1},${it.FlipV ? -1 : 1})`;
  return svg;
}

function lineSvg(it) {
  const w = it.W, h = it.H;
  const svg = el('svg', { width: Math.max(1, w), height: Math.max(1, h), viewBox: `0 0 ${Math.max(1, w)} ${Math.max(1, h)}` });
  svg.style.cssText = 'position:absolute;left:0;top:0;overflow:visible;pointer-events:none';
  const sx = it.FlipH ? w : 0, sy = it.FlipV ? h : 0, ex = it.FlipH ? 0 : w, ey = it.FlipV ? 0 : h;
  const sw = Math.max(1, it.StrokeW), col = css(it.Stroke || '#FF4A4458');
  const len = Math.hypot(ex - sx, ey - sy), head = Math.min(Math.max(10, sw * 3.5), Math.max(10, len * .6));
  const dx = len ? (ex - sx) / len : 1, dy = len ? (ey - sy) / len : 0;
  const ls = it.HeadArrow ? [sx + dx * head * .8, sy + dy * head * .8] : [sx, sy];
  const le = it.TailArrow ? [ex - dx * head * .8, ey - dy * head * .8] : [ex, ey];
  const ln = el('line', { x1: ls[0], y1: ls[1], x2: le[0], y2: le[1], stroke: col, 'stroke-width': sw, 'stroke-linecap': 'round' }, svg);
  if (DASH[it.Dash]) ln.setAttribute('stroke-dasharray', DASH[it.Dash].split(' ').map(v => v * sw).join(' '));
  const arrow = (tx, ty, ux, uy) => {
    const bx = tx - ux * head, by = ty - uy * head, nx = -uy * head * .45, ny = ux * head * .45;
    el('polygon', { points: `${tx},${ty} ${bx + nx},${by + ny} ${bx - nx},${by - ny}`, fill: col }, svg);
  };
  if (it.TailArrow) arrow(ex, ey, dx, dy);
  if (it.HeadArrow) arrow(sx, sy, -dx, -dy);
  return svg;
}

function inkSvg(it) {
  const w = Math.max(1, it.W), h = Math.max(1, it.H);
  const svg = el('svg', { width: w, height: h, viewBox: `0 0 ${w} ${h}` });
  svg.style.cssText = 'position:absolute;left:0;top:0;overflow:visible;pointer-events:none';
  const p = it.Pts || [], pts = [];
  for (let i = 0; i + 1 < p.length; i += 2) pts.push([p[i] * it.W, p[i + 1] * it.H]);
  let d = '';
  if (pts.length) {
    d = `M${pts[0][0]},${pts[0][1]}`;
    if (pts.length === 1) d += ` L${pts[0][0] + .01},${pts[0][1]}`;
    else if (pts.length === 2) d += ` L${pts[1][0]},${pts[1][1]}`;
    else {
      for (let i = 1; i < pts.length - 1; i++) d += ` Q${pts[i][0]},${pts[i][1]} ${(pts[i][0] + pts[i + 1][0]) / 2},${(pts[i][1] + pts[i + 1][1]) / 2}`;
      d += ` L${pts[pts.length - 1][0]},${pts[pts.length - 1][1]}`;
    }
  }
  el('path', { d, fill: 'none', stroke: css(it.Stroke || '#FF4A4458'), 'stroke-width': it.StrokeW, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, svg);
  return svg;
}

function textDiv(it) {
  const d = document.createElement('div');
  d.className = 'txt';
  const ins = it.Insets;
  d.style.cssText = `position:absolute;inset:0;padding:${ins[1]}px ${ins[2]}px ${ins[3]}px ${ins[0]}px;box-sizing:border-box;display:flex;flex-direction:column;justify-content:${it.Anchor === 'ctr' ? 'center' : it.Anchor === 'b' ? 'flex-end' : 'flex-start'};pointer-events:none;overflow:visible`;
  const inner = document.createElement('div');
  inner.className = 'txi';
  inner.style.cssText = `text-align:${it.Align === 'ctr' ? 'center' : it.Align === 'r' ? 'right' : it.Align === 'just' || it.Align === 'dist' ? 'justify' : 'left'};white-space:${it.Wrap ? 'pre-wrap' : 'pre'};word-break:break-word;outline:none`;
  for (const r of it.Runs) {
    const s = document.createElement('span');
    s.textContent = r.Text;
    s.style.cssText = `font-size:${r.Size}px;font-family:${fontStack(r.Font)};font-weight:${r.Bold ? 700 : 400};font-style:${r.Italic ? 'italic' : 'normal'};color:${css(r.Color)};${r.Underline ? 'text-decoration:underline;' : ''}`;
    inner.appendChild(s);
  }
  d.appendChild(inner);
  return d;
}

function tableDiv(it) {
  const cols = it.ColW || [], rows = it.RowH || [];
  const tw = cols.reduce((a, b) => a + b, 0) || 1, th = rows.reduce((a, b) => a + b, 0) || 1;
  const t = document.createElement('div');
  t.className = 'tbl';
  t.style.cssText = `position:absolute;left:0;top:0;width:${tw}px;height:${th}px;transform-origin:0 0;transform:scale(${it.W / tw},${it.H / th});display:grid;grid-template-columns:${cols.map(c => c + 'px').join(' ')};grid-template-rows:${rows.map(r => r + 'px').join(' ')};pointer-events:none`;
  (it.Cells || []).forEach((row, r) => row.forEach((c, ci) => {
    if (ci >= cols.length) return;
    const d = document.createElement('div');
    d.dataset.r = r; d.dataset.c = ci;
    d.textContent = c.Text;
    d.style.cssText = `background:${c.Fill ? css(c.Fill) : 'transparent'};border:.8px solid #D9D2E6;box-sizing:border-box;padding:4px 8px;font-size:${c.Size}px;color:${css(c.Color)};font-weight:${c.Bold ? 700 : 400};white-space:pre-wrap;overflow:hidden;display:flex;align-items:center;font-family:${fontStack(null)}`;
    t.appendChild(d);
  }));
  return t;
}

function maskDiv(it) {
  const d = document.createElement('div');
  d.className = 'maskc';
  d.style.cssText = `position:absolute;inset:0;border-radius:50%;box-shadow:0 0 0 20000px ${css(it.Fill?.Color || '#CC2B2740')};border:${Math.max(0, it.StrokeW)}px solid ${css(it.Stroke || '#FFFFFFFF')};box-sizing:border-box;pointer-events:none`;
  return d;
}

function buildItem(it) {
  const d = document.createElement('div');
  d.className = 'it';
  d.style.cssText = `position:absolute;left:${it.X}px;top:${it.Y}px;width:${Math.max(0, it.W)}px;height:${Math.max(0, it.H)}px;${Math.abs(it.Rot) > .01 ? `transform:rotate(${it.Rot}deg);` : ''}`;
  switch (it.Kind) {
    case 'Line': d.appendChild(lineSvg(it)); break;
    case 'Ink': d.appendChild(inkSvg(it)); break;
    case 'Table': d.appendChild(tableDiv(it)); break;
    case 'Mask': d.appendChild(maskDiv(it)); break;
    default:
      if (it.Fill || (it.Stroke && it.StrokeW > 0) || it.PathData) d.appendChild(shapeSvg(it));
      if (hasText(it)) d.appendChild(textDiv(it));
  }
  d._it = it;
  return d;
}

function bgFillCss(f) {
  if (!f) return '#fff';
  if (f.Image) return `center/cover no-repeat url(${imgUri(f.Image)})`;
  if (f.Stops && f.Stops.length >= 2) {
    const st = f.Stops.map(s => `${css(s.Color)} ${s.Pos * 100}%`).join(',');
    return f.Radial ? `radial-gradient(${st})` : `linear-gradient(${90 + f.Angle}deg,${st})`;
  }
  return css(f.Color || '#FFFFFFFF');
}

/** 把一頁畫成 DOM（編輯、縮圖、列印共用） */
function buildSlide(sl, W, H, withItems = true) {
  const d = document.createElement('div');
  d.className = 'slide';
  d.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${H}px;overflow:hidden;background:${bgFillCss(sl.Bg)};`;
  for (const it of sl.BgItems) d.appendChild(buildItem(it));
  if (withItems) for (const it of sl.Items) d.appendChild(buildItem(it));
  return d;
}

/* ================= 點選判斷（與桌機版相同） ================= */
function distSeg(px, py, x1, y1, x2, y2) {
  const vx = x2 - x1, vy = y2 - y1, l2 = vx * vx + vy * vy, t = l2 ? Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / l2)) : 0;
  return Math.hypot(px - x1 - t * vx, py - y1 - t * vy);
}
function toLocal(it, px, py) {
  const cx = it.X + it.W / 2, cy = it.Y + it.H / 2, a = -it.Rot * Math.PI / 180, dx = px - cx, dy = py - cy;
  return [dx * Math.cos(a) - dy * Math.sin(a) + it.W / 2, dx * Math.sin(a) + dy * Math.cos(a) + it.H / 2];
}
function hitItem(it, px, py, tol = 0) {
  const [lx, ly] = toLocal(it, px, py);
  switch (it.Kind) {
    case 'Line': {
      const sx = it.FlipH ? it.W : 0, sy = it.FlipV ? it.H : 0, ex = it.FlipH ? 0 : it.W, ey = it.FlipV ? 0 : it.H;
      return distSeg(lx, ly, sx, sy, ex, ey) <= Math.max(8, it.StrokeW / 2 + 5) + tol;
    }
    case 'Ink': {
      const p = it.Pts; if (!p || p.length < 2) return false;
      const r = it.StrokeW / 2 + 9 + tol;
      for (let i = 0; i + 1 < p.length; i += 2) {
        const x1 = p[i] * it.W, y1 = p[i + 1] * it.H, has = i + 3 < p.length;
        if (distSeg(lx, ly, x1, y1, has ? p[i + 2] * it.W : x1, has ? p[i + 3] * it.H : y1) <= r) return true;
      }
      return false;
    }
    case 'Mask': {
      const rx = it.W / 2, ry = it.H / 2; if (rx <= 0 || ry <= 0) return false;
      const ux = (lx - rx) / rx, uy = (ly - ry) / ry; return ux * ux + uy * uy <= 1;
    }
    default:
      if (!itemVisible(it)) return false;
      return lx >= -tol && lx <= it.W + tol && ly >= -tol && ly <= it.H + tol;
  }
}
