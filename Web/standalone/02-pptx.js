/* ================= ZIP 讀取（瀏覽器內建 DecompressionStream） ================= */
async function readZip(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  let e = u8.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('不是有效的壓縮檔');
  const n = dv.getUint16(e + 10, true);
  let p = dv.getUint32(e + 16, true);
  const dec = new TextDecoder();
  const files = new Map();
  const jobs = [];
  for (let i = 0; i < n; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    const off = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + el + cl;
    if (name.endsWith('/')) continue;
    const lnl = dv.getUint16(off + 26, true), lel = dv.getUint16(off + 28, true);
    const data = u8.subarray(off + 30 + lnl + lel, off + 30 + lnl + lel + csize);
    if (method === 0) files.set(name, data);
    else if (method === 8) jobs.push(inflate(data).then(d => files.set(name, d)));
  }
  await Promise.all(jobs);
  return files;
}
async function inflate(data) {
  const ds = new DecompressionStream('deflate-raw');
  const w = ds.writable.getWriter(); w.write(data); w.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}
const CRC = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } return t; })();
function crc32(d) { let c = ~0; for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 255] ^ (c >>> 8); return ~c >>> 0; }

/* ================= 圖片：以短代號保存，匯出時還原為 base64 ================= */
const IMGS = {};           // '§n' -> base64
let imgSeq = 0;
function u8ToB64(u) { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
function imgKey(b64) { for (const k in IMGS) if (IMGS[k] === b64) return k; const k = '§' + (++imgSeq); IMGS[k] = b64; return k; }
function mimeOf(b64) {
  const h = atob(b64.slice(0, 16));
  if (h.startsWith('\x89PNG')) return 'image/png';
  if (h.startsWith('\xFF\xD8')) return 'image/jpeg';
  if (h.startsWith('GIF')) return 'image/gif';
  if (h.startsWith('RIFF')) return 'image/webp';
  if (h.startsWith('BM')) return 'image/bmp';
  if (h.startsWith('<')) return 'image/svg+xml';
  return 'image/png';
}
const uriCache = {};
function imgUri(key) { return uriCache[key] ??= 'data:' + mimeOf(IMGS[key]) + ';base64,' + IMGS[key]; }

/* ================= PPTX 匯入（OpenXML） ================= */
const PptxImport = (() => {
  const E = 9525;
  const dec = new TextDecoder();
  const D = s => { const v = parseFloat(s); return isNaN(v) ? 0 : v; };
  const kids = (e, n) => e ? [...e.children].filter(c => c.localName === n) : [];
  const kid = (e, n) => e ? ([...e.children].find(c => c.localName === n) || null) : null;
  const at = (e, n) => e ? e.getAttribute(n) : null;
  const rattr = (e, n) => e ? (e.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', n) || e.getAttribute('r:' + n)) : null;
  const hex2 = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0').toUpperCase();
  const Hex = c => '#' + hex2(c.a) + hex2(c.r) + hex2(c.g) + hex2(c.b);

  function resolve(part, target) {
    if (target.startsWith('/')) return target.replace(/^\/+/, '');
    const segs = part.split('/').slice(0, -1);
    for (const s of target.split('/')) { if (s === '..') segs.pop(); else if (s !== '.' && s !== '') segs.push(s); }
    return segs.join('/');
  }
  const toHsl = c => {
    const r = c.r / 255, g = c.g / 255, b = c.b / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    let h = 0, s = 0;
    if (mx !== mn) {
      const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = (g - b) / d + (g < b ? 6 : 0); else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
      h /= 6;
    }
    return [h, s, l];
  };
  const hueTo = (p, q, t) => { if (t < 0) t += 1; if (t > 1) t -= 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < .5) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; };
  function fromHsl(h, s, l, a) {
    let r, g, b;
    if (s === 0) r = g = b = l; else { const q = l < .5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q; r = hueTo(p, q, h + 1 / 3); g = hueTo(p, q, h); b = hueTo(p, q, h - 1 / 3); }
    return { r: r * 255, g: g * 255, b: b * 255, a };
  }
  const hexColor = (h, a = 255) => { h = h.replace('#', ''); return h.length !== 6 ? { r: 0, g: 0, b: 0, a } : { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4), 16), a }; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const PRST = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080', grey: '808080', orange: 'FFA500' };

  return async function (buf) {
    const files = await readZip(buf);
    const xmlCache = new Map();
    const readXml = path => {
      if (xmlCache.has(path)) return xmlCache.get(path);
      const d = files.get(path); let doc = null;
      if (d) { doc = new DOMParser().parseFromString(dec.decode(d), 'application/xml'); if (doc.getElementsByTagName('parsererror').length) doc = null; }
      xmlCache.set(path, doc); return doc;
    };
    const readB64 = path => { const d = files.get(path); return d ? u8ToB64(d) : null; };
    function loadPart(path) {
      const doc = readXml(path); if (!doc) return null;
      const part = { path, doc, root: doc.documentElement, rels: {}, ext: {} };
      const i = path.lastIndexOf('/');
      const rels = readXml((i < 0 ? '' : path.slice(0, i + 1)) + '_rels/' + path.slice(i + 1) + '.rels');
      if (rels) for (const r of rels.documentElement.children) {
        if (r.getAttribute('TargetMode') === 'External') { part.ext[r.getAttribute('Id')] = r.getAttribute('Target') || ''; continue; }
        part.rels[r.getAttribute('Id')] = { type: r.getAttribute('Type') || '', target: resolve(path, r.getAttribute('Target') || '') };
      }
      return part;
    }
    const linkOf = (el, cur) => { for (const h of el.getElementsByTagNameNS('*', 'hlinkClick')) { const rid = rattr(h, 'id'), u = rid && cur.ext && cur.ext[rid]; if (u) return u; } return null; };
    const relOf = (p, suf) => { const r = Object.values(p.rels).find(x => x.type.endsWith(suf)); return r ? r.target : null; };

    const pres = loadPart('ppt/presentation.xml');
    if (!pres) throw new Error('找不到 presentation.xml，這可能不是有效的 PPTX。');
    const deck = { W: 1280, H: 720, Slides: [] };
    const sz = kid(pres.root, 'sldSz');
    if (sz && D(at(sz, 'cx')) > 0) { deck.W = D(at(sz, 'cx')) / E; deck.H = D(at(sz, 'cy')) / E; }
    const presDefault = kid(pres.root, 'defaultTextStyle');
    const themes = {};

    function loadTheme(path) {
      const th = { Colors: {}, MajLat: 'Calibri', MinLat: 'Calibri', MajEa: '', MinEa: '' };
      const root = kid(readXml(path)?.documentElement, 'themeElements'); if (!root) return th;
      const cs = kid(root, 'clrScheme');
      if (cs) for (const e of cs.children) { const v = e.children[0]; const h = at(v, 'lastClr') || at(v, 'val'); if (h && h.length === 6) th.Colors[e.localName] = h; }
      const fs = kid(root, 'fontScheme');
      th.MajLat = at(kid(kid(fs, 'majorFont'), 'latin'), 'typeface') || 'Calibri';
      th.MinLat = at(kid(kid(fs, 'minorFont'), 'latin'), 'typeface') || 'Calibri';
      th.MajEa = at(kid(kid(fs, 'majorFont'), 'ea'), 'typeface') || '';
      th.MinEa = at(kid(kid(fs, 'minorFont'), 'ea'), 'typeface') || '';
      return th;
    }
    const Tree = p => kid(kid(p.root, 'cSld'), 'spTree');

    function scheme(name, c, ph) {
      if (name === 'phClr') return ph || { r: 0, g: 0, b: 0, a: 255 };
      if (c.ClrMap[name]) name = c.ClrMap[name];
      if (c.Theme.Colors[name]) return hexColor(c.Theme.Colors[name]);
      return name === 'lt1' || name === 'bg1' ? { r: 255, g: 255, b: 255, a: 255 } : { r: 0, g: 0, b: 0, a: 255 };
    }
    function parseColor(holder, c, ph) {
      const e = holder && [...holder.children].find(x => ['srgbClr', 'schemeClr', 'sysClr', 'prstClr', 'hslClr', 'scrgbClr'].includes(x.localName));
      if (!e) return null;
      const val = at(e, 'val') || ''; let col;
      switch (e.localName) {
        case 'srgbClr': col = hexColor(val); break;
        case 'schemeClr': col = scheme(val, c, ph); break;
        case 'sysClr': col = hexColor(at(e, 'lastClr') || (val === 'window' ? 'FFFFFF' : '000000')); break;
        case 'prstClr': col = hexColor(PRST[val] || '000000'); break;
        default: return null;
      }
      col = { ...col };
      for (const m of e.children) {
        const v = D(at(m, 'val')) / 100000;
        switch (m.localName) {
          case 'lumMod': { const [h, s, l] = toHsl(col); col = fromHsl(h, s, clamp(l * v, 0, 1), col.a); break; }
          case 'lumOff': { const [h, s, l] = toHsl(col); col = fromHsl(h, s, clamp(l + v, 0, 1), col.a); break; }
          case 'satMod': { const [h, s, l] = toHsl(col); col = fromHsl(h, clamp(s * v, 0, 1), l, col.a); break; }
          case 'tint': col = { r: col.r * v + 255 * (1 - v), g: col.g * v + 255 * (1 - v), b: col.b * v + 255 * (1 - v), a: col.a }; break;
          case 'shade': col = { r: col.r * v, g: col.g * v, b: col.b * v, a: col.a }; break;
          case 'alpha': col = { ...col, a: clamp(v, 0, 1) * 255 }; break;
        }
      }
      return col;
    }
    function blipKey(fillEl, cur) {
      const rid = rattr(kid(fillEl, 'blip'), 'embed');
      const r = rid && cur.rels[rid]; if (!r) return null;
      const b = readB64(r.target); return b ? imgKey(b) : null;
    }
    function parseFill(parent, cur, c, ph) {
      const out = { f: null, spec: false };
      if (!parent) return out;
      for (const e of parent.children) {
        switch (e.localName) {
          case 'noFill': out.spec = true; return out;
          case 'solidFill': { out.spec = true; const col = parseColor(e, c, ph); out.f = col ? { Color: Hex(col) } : null; return out; }
          case 'gradFill': {
            out.spec = true;
            const stops = kids(kid(e, 'gsLst'), 'gs').map(g => ({ Pos: D(at(g, 'pos')) / 100000, col: parseColor(g, c, ph) })).filter(g => g.col).sort((a, b) => a.Pos - b.Pos).map(g => ({ Pos: g.Pos, Color: Hex(g.col) }));
            if (!stops.length) return out;
            out.f = stops.length === 1 ? { Color: stops[0].Color } : { Stops: stops, Radial: !!kid(e, 'path'), Angle: D(at(kid(e, 'lin'), 'ang')) / 60000 };
            return out;
          }
          case 'blipFill': { out.spec = true; const k = blipKey(e, cur); out.f = k ? { Image: k } : null; return out; }
          case 'pattFill': { out.spec = true; const col = parseColor(kid(e, 'fgClr'), c, ph); out.f = col ? { Color: Hex(col) } : null; return out; }
        }
      }
      return out;
    }
    function parseBg(part, c) {
      const bg = kid(kid(part?.root, 'cSld'), 'bg'); if (!bg) return null;
      const bgPr = kid(bg, 'bgPr');
      if (bgPr) { const r = parseFill(bgPr, part, c, null); return r.spec ? (r.f || { Color: '#FFFFFFFF' }) : null; }
      const col = parseColor(kid(bg, 'bgRef'), c, null);
      return col ? { Color: Hex(col) } : null;
    }
    function applyFillLine(it, spPr, style, cur, c) {
      const fr = kid(style, 'fillRef'), fIdx = D(at(fr, 'idx'));
      const fillRefCol = fr ? parseColor(fr, c, null) : null;
      const pf = parseFill(spPr, cur, c, fillRefCol);
      it.Fill = pf.f;
      if (!pf.spec && fIdx > 0 && fillRefCol) it.Fill = { Color: Hex(fillRefCol) };
      const lr = kid(style, 'lnRef'), lIdx = D(at(lr, 'idx'));
      const lnRefCol = lr ? parseColor(lr, c, null) : null;
      const ln = kid(spPr, 'ln');
      let w = at(ln, 'w') != null ? D(at(ln, 'w')) / E : (lIdx > 0 ? [0, .67, 1.33, 2][Math.min(lIdx, 3)] : 0);
      let stroke = null;
      if (!kid(ln, 'noFill')) {
        const sf = kid(ln, 'solidFill');
        if (sf) { const col = parseColor(sf, c, lnRefCol); if (col) stroke = Hex(col); }
        else if (kid(ln, 'gradFill')) { const col = parseColor(kids(kid(kid(ln, 'gradFill'), 'gsLst'), 'gs')[0], c, lnRefCol); if (col) stroke = Hex(col); }
        else if (lIdx > 0 && lnRefCol) stroke = Hex(lnRefCol);
      }
      if (stroke && w <= 0) w = 1;
      it.Stroke = stroke; it.StrokeW = stroke ? Math.max(.5, w) : 0;
      it.Dash = at(kid(ln, 'prstDash'), 'val') || 'solid';
      const he = kid(ln, 'headEnd'), te = kid(ln, 'tailEnd');
      it.HeadArrow = !!he && (at(he, 'type') || 'none') !== 'none';
      it.TailArrow = !!te && (at(te, 'type') || 'none') !== 'none';
    }
    const getPh = sh => { const ph = kid(kid(sh.children[0], 'nvPr'), 'ph'); return ph ? { type: at(ph, 'type'), idx: at(ph, 'idx') } : null; };
    const normType = t => (t == null || t === 'obj' || t === 'body' || t === 'subTitle') ? 'body' : t === 'ctrTitle' ? 'title' : t;
    function findPh(part, ph, master) {
      const tree = Tree(part); if (!tree) return null;
      const cands = kids(tree, 'sp').map(sp => ({ sp, q: getPh(sp) })).filter(x => x.q);
      if (!master && ph.idx != null) {
        const b = cands.find(x => x.q.idx === ph.idx); if (b) return b.sp;
        if (ph.type == null) return null;
      }
      const m = cands.find(x => normType(x.q.type) === normType(ph.type)); return m ? m.sp : null;
    }
    const readXfrm = x => {
      const off = kid(x, 'off'), ext = kid(x, 'ext'); if (!x || !off || !ext) return null;
      return { X: D(at(off, 'x')), Y: D(at(off, 'y')), W: D(at(ext, 'cx')), H: D(at(ext, 'cy')), Rot: D(at(x, 'rot')) / 60000, FH: ['1', 'true'].includes(at(x, 'flipH')), FV: ['1', 'true'].includes(at(x, 'flipV')) };
    };
    function place(it, xf, tx) {
      it.X = (tx.ax * xf.X + tx.bx) / E; it.Y = (tx.ay * xf.Y + tx.by) / E;
      it.W = tx.ax * xf.W / E; it.H = tx.ay * xf.H / E; it.Rot = xf.Rot; it.FlipH = xf.FH; it.FlipV = xf.FV;
    }
    const newItem = () => newItemDefaults();

    function parseTree(tree, cur, c, tx, out, decor) {
      for (const el of tree ? tree.children : []) {
        try {
          switch (el.localName) {
            case 'sp': parseSp(el, cur, c, tx, out, decor, false); break;
            case 'cxnSp': parseSp(el, cur, c, tx, out, decor, true); break;
            case 'pic': if (!decor || !getPh(el)) parsePic(el, cur, c, tx, out); break;
            case 'graphicFrame': parseFrame(el, c, tx, out); break;
            case 'grpSp': {
              const gx = kid(kid(el, 'grpSpPr'), 'xfrm');
              const off = kid(gx, 'off'), ext = kid(gx, 'ext'), cho = kid(gx, 'chOff'), che = kid(gx, 'chExt');
              if (!off || !ext || !cho || !che) break;
              const cex = D(at(che, 'cx')), cey = D(at(che, 'cy'));
              const sx = cex === 0 ? 1 : D(at(ext, 'cx')) / cex, sy = cey === 0 ? 1 : D(at(ext, 'cy')) / cey;
              const nt = { ax: tx.ax * sx, bx: tx.ax * (D(at(off, 'x')) - D(at(cho, 'x')) * sx) + tx.bx, ay: tx.ay * sy, by: tx.ay * (D(at(off, 'y')) - D(at(cho, 'y')) * sy) + tx.by };
              parseTree(el, cur, c, nt, out, decor); break;
            }
            case 'AlternateContent': { const ch = kid(el, 'Choice') || kid(el, 'Fallback'); if (ch) parseTree(ch, cur, c, tx, out, decor); break; }
          }
        } catch (e) { /* 單一物件失敗就略過 */ }
      }
    }
    function buildPath(cust, wE, hE) {
      let sb = '';
      for (const path of kids(kid(cust, 'pathLst'), 'path')) {
        let pw = D(at(path, 'w')), ph = D(at(path, 'h'));
        if (pw <= 0) pw = wE > 0 ? wE : 1; if (ph <= 0) ph = hE > 0 ? hE : 1;
        const f = v => +v.toFixed(3);
        const Pt = p => p ? f(D(at(p, 'x')) * 100 / pw) + ',' + f(D(at(p, 'y')) * 100 / ph) : '0,0';
        for (const cmd of path.children) switch (cmd.localName) {
          case 'moveTo': sb += 'M ' + Pt(kid(cmd, 'pt')) + ' '; break;
          case 'lnTo': sb += 'L ' + Pt(kid(cmd, 'pt')) + ' '; break;
          case 'cubicBezTo': sb += 'C ' + kids(cmd, 'pt').map(Pt).join(' ') + ' '; break;
          case 'quadBezTo': sb += 'Q ' + kids(cmd, 'pt').map(Pt).join(' ') + ' '; break;
          case 'close': sb += 'Z '; break;
        }
      }
      return sb ? sb : null;
    }
    function parseSp(el, cur, c, tx, out, decor, cxn) {
      const ph = getPh(el);
      if (decor && ph) return;
      const phL = ph && c.Layout && cur !== c.Layout ? findPh(c.Layout, ph, false) : null;
      const phM = ph && c.Master && cur !== c.Master ? findPh(c.Master, ph, true) : null;
      const spPr = kid(el, 'spPr');
      const xf = readXfrm(kid(spPr, 'xfrm')) || readXfrm(kid(kid(phL, 'spPr'), 'xfrm')) || readXfrm(kid(kid(phM, 'spPr'), 'xfrm'));
      if (!xf) return;
      const style = kid(el, 'style'), it = newItem();
      place(it, xf, tx);
      { const lk = linkOf(el, cur); if (lk) it.Link = lk; }
      const prst = at(kid(spPr, 'prstGeom'), 'prst'), cust = kid(spPr, 'custGeom');
      if (cust) it.PathData = buildPath(cust, xf.W, xf.H);
      else if (['line', 'straightConnector1', 'straightConnector'].includes(prst) || (cxn && prst == null)) it.Kind = 'Line';
      else if (prst && (prst.startsWith('bentConnector') || prst.startsWith('curvedConnector'))) { it.Geom = prst; cxn = true; }
      else if (prst) {
        it.Geom = prst;
        const adj = kids(kid(kid(spPr, 'prstGeom'), 'avLst'), 'gd').find(g => at(g, 'name') === 'adj');
        const fm = at(adj, 'fmla');
        if (fm && fm.startsWith('val ') && prst === 'roundRect') it.Adj = clamp(D(fm.slice(4)) / 100000, 0, .5);
      }
      applyFillLine(it, spPr, style, cur, c);
      if (it.Kind === 'Line' || cxn) it.Fill = null;
      const fontRef = kid(style, 'fontRef'), fontCol = fontRef ? parseColor(fontRef, c, null) : null;
      if (it.Kind !== 'Line') parseText(it, kid(el, 'txBody'), phL, phM, ph, c, fontCol);
      if (!it.Runs.some(r => r.Text.length) && !it.Fill && !it.Stroke) return;
      out.push(it);
    }
    function parsePic(el, cur, c, tx, out) {
      const spPr = kid(el, 'spPr'), xf = readXfrm(kid(spPr, 'xfrm')), bf = kid(el, 'blipFill');
      if (!xf || !bf) return;
      const k = blipKey(bf, cur); if (!k) return;
      const it = newItem(); it.Fill = { Image: k };
      place(it, xf, tx);
      { const lk = linkOf(el, cur); if (lk) it.Link = lk; }
      const sr = kid(bf, 'srcRect');
      if (sr) it.Crop = ['l', 't', 'r', 'b'].map(n => D(at(sr, n)) / 100000);
      const prst = at(kid(spPr, 'prstGeom'), 'prst'); if (prst) it.Geom = prst;
      const saved = it.Fill; applyFillLine(it, spPr, null, cur, c); it.Fill = saved;
      out.push(it);
    }
    function parseFrame(el, c, tx, out) {
      const xf = readXfrm(kid(el, 'xfrm')); if (!xf) return;
      const it = newItem(); place(it, xf, tx);
      const tbl = kid(kid(kid(el, 'graphic'), 'graphicData'), 'tbl');
      if (!tbl) {
        it.Fill = { Color: '#FFF3EFFA' }; it.Stroke = '#FFB8A9E8'; it.StrokeW = 2; it.Dash = 'dash'; it.Align = 'ctr'; it.Anchor = 'ctr';
        it.Runs.push({ Text: '（圖表／SmartArt 等物件無法顯示，但仍可移動）', Size: 18, Bold: false, Italic: false, Underline: false, Color: '#FF8C7FA8', Font: null });
        out.push(it); return;
      }
      it.Kind = 'Table';
      it.ColW = kids(kid(tbl, 'tblGrid'), 'gridCol').map(g => D(at(g, 'w')) / E);
      const accent = scheme('accent1', c);
      const tp = kid(tbl, 'tblPr'), header = ['1', 'true'].includes(at(tp, 'firstRow')), band = ['1', 'true'].includes(at(tp, 'bandRow'));
      const rowH = []; it.Cells = []; let ri = 0;
      for (const tr of kids(tbl, 'tr')) {
        rowH.push(D(at(tr, 'h')) / E);
        const row = [];
        for (const tc of kids(tr, 'tc')) {
          const cell = { Text: '', Fill: null, Color: '#FF4A4458', Size: 18, Bold: false };
          const paras = kids(kid(tc, 'txBody'), 'p');
          cell.Text = paras.map(p => [...p.children].map(x => x.localName === 'r' || x.localName === 'fld' ? (kid(x, 't')?.textContent ?? '') : x.localName === 'br' ? '\n' : '').join('')).join('\n');
          const rPr = paras.flatMap(p => kids(p, 'r')).map(r => kid(r, 'rPr')).find(x => x);
          cell.Size = (at(rPr, 'sz') != null ? D(at(rPr, 'sz')) / 100 : 18) * 96 / 72;
          cell.Bold = ['1', 'true'].includes(at(rPr, 'b'));
          const pf = parseFill(kid(tc, 'tcPr'), c.Slide, c, null);
          let textCol = parseColor(kid(rPr, 'solidFill'), c, null);
          if (pf.spec) cell.Fill = pf.f ? pf.f.Color || null : null;
          else if (header && ri === 0) { cell.Fill = Hex(accent); cell.Bold = true; textCol = textCol || { r: 255, g: 255, b: 255, a: 255 }; }
          else if (band && ri % 2 === 1) { const [h, s, l] = toHsl(accent); cell.Fill = Hex(fromHsl(h, s, .5 + (l - .5) * .15 + .35, 255)); }
          cell.Color = Hex(textCol || scheme('tx1', c));
          row.push(cell);
        }
        it.Cells.push(row); ri++;
      }
      it.RowH = rowH;
      out.push(it);
    }

    function lvlChain(txBody, phL, phM, lvl, isPh, kind, c) {
      const n = 'lvl' + (lvl + 1) + 'pPr', list = [];
      const add = e => { if (e) list.push(e); };
      add(kid(kid(txBody, 'lstStyle'), n));
      add(kid(kid(kid(phL, 'txBody'), 'lstStyle'), n));
      add(kid(kid(kid(phM, 'txBody'), 'lstStyle'), n));
      if (isPh) { const ts = kid(c.Master?.root, 'txStyles'); add(kid(kid(ts, kind === 'title' ? 'titleStyle' : kind === 'body' ? 'bodyStyle' : 'otherStyle'), n)); }
      add(kid(presDefault, n));
      return list;
    }
    const firstAttr = (src, n) => { for (const e of src) { const v = at(e, n); if (v != null) return v; } return null; };
    function parseText(it, txBody, phL, phM, ph, c, fontRefColor) {
      if (!txBody) return;
      const bodyPrs = [kid(txBody, 'bodyPr'), kid(kid(phL, 'txBody'), 'bodyPr'), kid(kid(phM, 'txBody'), 'bodyPr')];
      const BA = n => { for (const b of bodyPrs) { const v = at(b, n); if (v != null) return v; } return null; };
      const Ins = (n, d) => BA(n) != null ? D(BA(n)) / E : d;
      it.Insets = [Ins('lIns', 9.6), Ins('tIns', 4.8), Ins('rIns', 9.6), Ins('bIns', 4.8)];
      it.Anchor = BA('anchor') || 't'; it.Wrap = BA('wrap') !== 'none';
      let fontScale = 1;
      const na = bodyPrs.map(b => kid(b, 'normAutofit')).find(x => x);
      if (na && at(na, 'fontScale') != null) fontScale = D(at(na, 'fontScale')) / 100000;
      const kind = !ph ? 'other' : normType(ph.type) === 'title' ? 'title' : ['dt', 'ftr', 'sldNum'].includes(ph.type) ? 'other' : 'body';
      const isPh = !!ph; let align = null, autoNum = 0; const runs = [];
      const ps = kids(txBody, 'p');
      for (const p of ps) {
        if (runs.length > 0 || p !== ps[0]) runs.push({ Text: '\n', Size: runs.length ? runs[runs.length - 1].Size : 18, Bold: false, Italic: false, Underline: false, Color: '#FF000000', Font: null });
        const pPr = kid(p, 'pPr'), lvl = clamp(Math.floor(D(at(pPr, 'lvl'))), 0, 8);
        const chain = lvlChain(txBody, phL, phM, lvl, isPh, kind, c), pSrc = [pPr, ...chain];
        const pRuns = [];
        for (const x of p.children) {
          const text = x.localName === 'r' || x.localName === 'fld' ? (kid(x, 't')?.textContent ?? null) : x.localName === 'br' ? '\n' : null;
          if (text == null) continue;
          const srcs = [kid(x, 'rPr'), ...chain.map(ch => kid(ch, 'defRPr'))];
          pRuns.push(makeRun(text, srcs, kind, c, fontRefColor, fontScale));
        }
        if (!pRuns.length || pRuns.every(r => !r.Text.length)) continue;
        align = align ?? (firstAttr(pSrc, 'algn') || 'l');
        let bullet = null;
        for (const src of pSrc) {
          if (!src) continue;
          if (kid(src, 'buNone')) break;
          const bc = kid(src, 'buChar'); if (bc) { bullet = at(bc, 'char'); break; }
          if (kid(src, 'buAutoNum')) { bullet = '#'; break; }
        }
        if (bullet === '#') autoNum++; else autoNum = 0;
        if (bullet != null) {
          const f = pRuns[0];
          const mark = bullet === '#' ? autoNum + '. ' : (['§', 'Ø', 'ü', 'q', 'n'].includes(bullet) ? '• ' : bullet + ' ');
          runs.push({ Text: ' '.repeat(lvl * 4) + mark, Size: f.Size, Bold: f.Bold, Italic: false, Underline: false, Color: f.Color, Font: f.Font });
        }
        runs.push(...pRuns);
      }
      while (runs.length && runs[runs.length - 1].Text === '\n') runs.pop();
      if (runs.every(r => !r.Text.replace(/\n/g, '').length)) return;
      it.Runs = runs; it.Align = align || 'l';
    }
    function makeRun(text, srcs, kind, c, fontRefColor, fontScale) {
      let sz = D(firstAttr(srcs, 'sz')); if (sz <= 0) sz = 1800;
      const colEl = srcs.map(s => kid(s, 'solidFill')).find(x => x);
      const col = parseColor(colEl, c, null) || fontRefColor || scheme('tx1', c);
      const face = ch => {
        const t = srcs.map(s => at(kid(s, ch), 'typeface')).find(v => v);
        return { '+mj-lt': c.Theme.MajLat, '+mn-lt': c.Theme.MinLat, '+mj-ea': c.Theme.MajEa, '+mn-ea': c.Theme.MinEa }[t] ?? t;
      };
      const latin = face('latin') || (kind === 'title' ? c.Theme.MajLat : c.Theme.MinLat);
      const ea = face('ea') || (kind === 'title' ? c.Theme.MajEa : c.Theme.MinEa);
      const u = firstAttr(srcs, 'u');
      return { Text: text, Size: sz / 100 * 96 / 72 * fontScale, Bold: ['1', 'true'].includes(firstAttr(srcs, 'b')), Italic: ['1', 'true'].includes(firstAttr(srcs, 'i')), Underline: !!u && u !== 'none', Color: Hex(col), Font: !ea || ea === latin ? latin : latin + ', ' + ea };
    }

    function parseSlide(path) {
      const sp = loadPart(path);
      const c = { Slide: sp, Layout: null, Master: null, Theme: { Colors: {}, MajLat: 'Calibri', MinLat: 'Calibri', MajEa: '', MinEa: '' }, ClrMap: {} };
      const lp = relOf(sp, '/slideLayout'); c.Layout = lp ? loadPart(lp) : null;
      const mp = c.Layout ? relOf(c.Layout, '/slideMaster') : null; c.Master = mp ? loadPart(mp) : null;
      if (c.Master) {
        const tp = relOf(c.Master, '/theme');
        if (tp) c.Theme = themes[tp] ??= loadTheme(tp);
        const map = kid(c.Master.root, 'clrMap'); if (map) for (const a of map.attributes) c.ClrMap[a.name] = a.value;
      }
      const slide = { Bg: parseBg(sp, c) || parseBg(c.Layout, c) || parseBg(c.Master, c) || { Color: '#FFFFFFFF' }, BgItems: [], Items: [] };
      const slideShows = at(sp.root, 'showMasterSp') !== '0', layoutShows = at(c.Layout?.root, 'showMasterSp') !== '0';
      const id = { ax: 1, bx: 0, ay: 1, by: 0 };
      if (slideShows) {
        if (layoutShows && c.Master) parseTree(Tree(c.Master), c.Master, c, id, slide.BgItems, true);
        if (c.Layout) parseTree(Tree(c.Layout), c.Layout, c, id, slide.BgItems, true);
      }
      parseTree(Tree(sp), sp, c, id, slide.Items, false);
      return slide;
    }

    const ids = kids(kid(pres.root, 'sldIdLst'), 'sldId');
    for (const id of ids) {
      const rid = rattr(id, 'id'), rel = rid && pres.rels[rid]; if (!rel) continue;
      try { deck.Slides.push(parseSlide(rel.target)); } catch (e) { deck.Slides.push(blankSlide()); }
    }
    if (!deck.Slides.length) deck.Slides.push(blankSlide());
    return deck;
  };
})();
