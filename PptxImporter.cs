using System.Globalization;
using System.IO.Compression;
using System.Text;
using System.Windows.Media;
using System.Xml.Linq;

namespace MacaronBoard;

/// <summary>讀取 .pptx（Open XML），把每一頁轉成可移動的物件。不依賴任何第三方套件。</summary>
public sealed class PptxImporter
{
    static readonly XNamespace A = "http://schemas.openxmlformats.org/drawingml/2006/main";
    static readonly XNamespace P = "http://schemas.openxmlformats.org/presentationml/2006/main";
    static readonly XNamespace R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    static readonly XNamespace PR = "http://schemas.openxmlformats.org/package/2006/relationships";
    static readonly XNamespace MC = "http://schemas.openxmlformats.org/markup-compatibility/2006";
    const double E = 9525.0; // 1 px = 9525 EMU

    sealed class Part
    {
        public string Path = "";
        public XDocument Doc = null!;
        public Dictionary<string, (string Type, string Target)> Rels = new();
        public Dictionary<string, string> Ext = new();   // 外部連結（超連結）
    }

    sealed class Theme
    {
        public Dictionary<string, string> Colors = new();
        public string MajLat = "Calibri", MinLat = "Calibri", MajEa = "", MinEa = "";
    }

    sealed class Ctx
    {
        public Part Slide = null!;
        public Part? Layout, Master;
        public Theme Theme = new();
        public Dictionary<string, string> ClrMap = new();
    }

    readonly record struct Tx(double Ax, double Bx, double Ay, double By);
    readonly record struct Xf(double X, double Y, double W, double H, double Rot, bool FH, bool FV);
    sealed record Ph(string? Type, string? Idx);

    readonly ZipArchive zip;
    readonly Dictionary<string, ZipArchiveEntry> entries = new(StringComparer.OrdinalIgnoreCase);
    readonly Dictionary<string, byte[]> bytesCache = new(StringComparer.OrdinalIgnoreCase);
    readonly Dictionary<string, Theme> themes = new();
    XElement? presDefault;

    PptxImporter(ZipArchive z)
    {
        zip = z;
        foreach (var e in z.Entries) entries.TryAdd(e.FullName.Replace('\\', '/'), e);
    }

    public static Deck Import(string file)
    {
        using var fs = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        using var z = new ZipArchive(fs, ZipArchiveMode.Read);
        return new PptxImporter(z).Run();
    }

    // ---------- 基本工具 ----------
    static double D(string? s) => double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) ? v : 0;
    static double D(XAttribute? a) => D(a?.Value);
    static string F(double v) => v.ToString("0.###", CultureInfo.InvariantCulture);
    static string Hex(Color c) => $"#{c.A:X2}{c.R:X2}{c.G:X2}{c.B:X2}";

    static string Resolve(string part, string target)
    {
        if (target.StartsWith('/')) return target.TrimStart('/');
        var segs = part.Split('/').SkipLast(1).ToList();
        foreach (var s in target.Split('/'))
        {
            if (s == "..") { if (segs.Count > 0) segs.RemoveAt(segs.Count - 1); }
            else if (s != "." && s != "") segs.Add(s);
        }
        return string.Join("/", segs);
    }

    XDocument? ReadXml(string path)
    {
        if (!entries.TryGetValue(path, out var e)) return null;
        using var s = e.Open();
        return XDocument.Load(s);
    }

    byte[]? ReadBytes(string path)
    {
        if (bytesCache.TryGetValue(path, out var b)) return b;
        if (!entries.TryGetValue(path, out var e)) return null;
        using var s = e.Open();
        using var ms = new MemoryStream();
        s.CopyTo(ms);
        return bytesCache[path] = ms.ToArray();
    }

    Part? LoadPart(string path)
    {
        var doc = ReadXml(path);
        if (doc == null) return null;
        var part = new Part { Path = path, Doc = doc };
        int i = path.LastIndexOf('/');
        var relPath = (i < 0 ? "" : path[..(i + 1)]) + "_rels/" + path[(i + 1)..] + ".rels";
        var rels = ReadXml(relPath);
        if (rels?.Root != null)
            foreach (var r in rels.Root.Elements(PR + "Relationship"))
            {
                var id = (string?)r.Attribute("Id");
                if (id == null) continue;
                if ((string?)r.Attribute("TargetMode") == "External") { part.Ext[id] = (string?)r.Attribute("Target") ?? ""; continue; }
                part.Rels[id] = ((string?)r.Attribute("Type") ?? "", Resolve(path, (string?)r.Attribute("Target") ?? ""));
            }
        return part;
    }

    /// <summary>物件上的外部超連結（物件本身優先，否則取文字中的第一個）。</summary>
    static string? LinkOf(XElement el, Part cur)
    {
        foreach (var h in el.Descendants(A + "hlinkClick"))
        {
            var rid = (string?)h.Attribute(R + "id");
            if (rid != null && cur.Ext.TryGetValue(rid, out var url) && url.Length > 0) return url;
        }
        return null;
    }

    static string? RelOfType(Part p, string suffix) => p.Rels.Values.FirstOrDefault(r => r.Type.EndsWith(suffix)).Target;

    // ---------- 主流程 ----------
    Deck Run()
    {
        var pres = LoadPart("ppt/presentation.xml") ?? throw new InvalidDataException("找不到 presentation.xml，這可能不是有效的 PPTX。");
        var deck = new Deck();
        var sz = pres.Doc.Root!.Element(P + "sldSz");
        if (sz != null && D(sz.Attribute("cx")) > 0)
        {
            deck.W = D(sz.Attribute("cx")) / E;
            deck.H = D(sz.Attribute("cy")) / E;
        }
        presDefault = pres.Doc.Root.Element(P + "defaultTextStyle");
        var ids = pres.Doc.Root.Element(P + "sldIdLst")?.Elements(P + "sldId") ?? Enumerable.Empty<XElement>();
        foreach (var id in ids)
        {
            var rid = (string?)id.Attribute(R + "id");
            if (rid == null || !pres.Rels.TryGetValue(rid, out var rel)) continue;
            try { deck.Slides.Add(ParseSlide(rel.Target)); }
            catch { deck.Slides.Add(Deck.BlankSlide()); }
        }
        if (deck.Slides.Count == 0) deck.Slides.Add(Deck.BlankSlide());
        return deck;
    }

    Slide ParseSlide(string path)
    {
        var sp = LoadPart(path)!;
        var c = new Ctx { Slide = sp };
        var layoutPath = RelOfType(sp, "/slideLayout");
        c.Layout = layoutPath == null ? null : LoadPart(layoutPath);
        var masterPath = c.Layout == null ? null : RelOfType(c.Layout, "/slideMaster");
        c.Master = masterPath == null ? null : LoadPart(masterPath);
        if (c.Master != null)
        {
            var themePath = RelOfType(c.Master, "/theme");
            if (themePath != null)
            {
                if (!themes.TryGetValue(themePath, out var th)) themes[themePath] = th = LoadTheme(themePath);
                c.Theme = th;
            }
            var map = c.Master.Doc.Root?.Element(P + "clrMap");
            if (map != null) foreach (var a in map.Attributes()) c.ClrMap[a.Name.LocalName] = a.Value;
        }

        var slide = new Slide { Bg = ParseBg(sp, c) ?? ParseBg(c.Layout, c) ?? ParseBg(c.Master, c) ?? new FillSpec { Color = "#FFFFFFFF" } };

        bool slideShows = (string?)sp.Doc.Root!.Attribute("showMasterSp") != "0";
        bool layoutShows = (string?)c.Layout?.Doc.Root?.Attribute("showMasterSp") != "0";
        if (slideShows)
        {
            if (layoutShows && c.Master != null) ParseTree(Tree(c.Master), c.Master, c, new Tx(1, 0, 1, 0), slide.BgItems, true);
            if (c.Layout != null) ParseTree(Tree(c.Layout), c.Layout, c, new Tx(1, 0, 1, 0), slide.BgItems, true);
        }
        ParseTree(Tree(sp), sp, c, new Tx(1, 0, 1, 0), slide.Items, false);
        return slide;
    }

    static XElement Tree(Part p) => p.Doc.Root!.Element(P + "cSld")?.Element(P + "spTree") ?? new XElement(P + "spTree");

    Theme LoadTheme(string path)
    {
        var th = new Theme();
        var root = ReadXml(path)?.Root?.Element(A + "themeElements");
        if (root == null) return th;
        var cs = root.Element(A + "clrScheme");
        if (cs != null)
            foreach (var e in cs.Elements())
            {
                var v = e.Elements().FirstOrDefault();
                var hex = (string?)v?.Attribute("lastClr") ?? (string?)v?.Attribute("val");
                if (hex is { Length: 6 }) th.Colors[e.Name.LocalName] = hex;
            }
        var fs = root.Element(A + "fontScheme");
        th.MajLat = (string?)fs?.Element(A + "majorFont")?.Element(A + "latin")?.Attribute("typeface") ?? "Calibri";
        th.MinLat = (string?)fs?.Element(A + "minorFont")?.Element(A + "latin")?.Attribute("typeface") ?? "Calibri";
        th.MajEa = (string?)fs?.Element(A + "majorFont")?.Element(A + "ea")?.Attribute("typeface") ?? "";
        th.MinEa = (string?)fs?.Element(A + "minorFont")?.Element(A + "ea")?.Attribute("typeface") ?? "";
        return th;
    }

    // ---------- 顏色 ----------
    static (double h, double s, double l) ToHsl(Color c)
    {
        double r = c.R / 255.0, g = c.G / 255.0, b = c.B / 255.0;
        double mx = Math.Max(r, Math.Max(g, b)), mn = Math.Min(r, Math.Min(g, b));
        double l = (mx + mn) / 2, h = 0, s = 0;
        if (mx != mn)
        {
            double d = mx - mn;
            s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
            if (mx == r) h = (g - b) / d + (g < b ? 6 : 0);
            else if (mx == g) h = (b - r) / d + 2;
            else h = (r - g) / d + 4;
            h /= 6;
        }
        return (h, s, l);
    }

    static double HueTo(double p, double q, double t)
    {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1 / 6.0) return p + (q - p) * 6 * t;
        if (t < 0.5) return q;
        if (t < 2 / 3.0) return p + (q - p) * (2 / 3.0 - t) * 6;
        return p;
    }

    static Color FromHsl(double h, double s, double l, byte a)
    {
        double r, g, b;
        if (s == 0) r = g = b = l;
        else
        {
            double q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
            r = HueTo(p, q, h + 1 / 3.0); g = HueTo(p, q, h); b = HueTo(p, q, h - 1 / 3.0);
        }
        byte B(double v) => (byte)Math.Round(Math.Clamp(v, 0, 1) * 255);
        return Color.FromArgb(a, B(r), B(g), B(b));
    }

    static Color HexColor(string hex, byte a = 255)
    {
        hex = hex.TrimStart('#');
        if (hex.Length != 6) return Color.FromArgb(a, 0, 0, 0);
        return Color.FromArgb(a, Convert.ToByte(hex[..2], 16), Convert.ToByte(hex[2..4], 16), Convert.ToByte(hex[4..], 16));
    }

    Color Scheme(string name, Ctx c, Color? ph = null)
    {
        if (name == "phClr") return ph ?? Color.FromRgb(0, 0, 0);
        if (c.ClrMap.TryGetValue(name, out var m)) name = m;
        if (c.Theme.Colors.TryGetValue(name, out var hex)) return HexColor(hex);
        return name is "lt1" or "bg1" ? Color.FromRgb(255, 255, 255) : Color.FromRgb(0, 0, 0);
    }

    Color? ParseColor(XElement? holder, Ctx c, Color? ph)
    {
        var e = holder?.Elements().FirstOrDefault(x => x.Name.Namespace == A &&
            x.Name.LocalName is "srgbClr" or "schemeClr" or "sysClr" or "prstClr" or "hslClr" or "scrgbClr");
        if (e == null) return null;
        var val = (string?)e.Attribute("val") ?? "";
        Color col;
        switch (e.Name.LocalName)
        {
            case "srgbClr": col = HexColor(val); break;
            case "schemeClr": col = Scheme(val, c, ph); break;
            case "sysClr": col = HexColor((string?)e.Attribute("lastClr") ?? (val == "window" ? "FFFFFF" : "000000")); break;
            case "prstClr":
                try { col = (Color)ColorConverter.ConvertFromString(val); } catch { col = Color.FromRgb(0, 0, 0); }
                break;
            default: return null;
        }
        foreach (var m in e.Elements())
        {
            double v = D(m.Attribute("val")) / 100000.0;
            switch (m.Name.LocalName)
            {
                case "lumMod": { var (h, s, l) = ToHsl(col); col = FromHsl(h, s, Math.Clamp(l * v, 0, 1), col.A); break; }
                case "lumOff": { var (h, s, l) = ToHsl(col); col = FromHsl(h, s, Math.Clamp(l + v, 0, 1), col.A); break; }
                case "satMod": { var (h, s, l) = ToHsl(col); col = FromHsl(h, Math.Clamp(s * v, 0, 1), l, col.A); break; }
                case "tint": col = Color.FromArgb(col.A, (byte)(col.R * v + 255 * (1 - v)), (byte)(col.G * v + 255 * (1 - v)), (byte)(col.B * v + 255 * (1 - v))); break;
                case "shade": col = Color.FromArgb(col.A, (byte)(col.R * v), (byte)(col.G * v), (byte)(col.B * v)); break;
                case "alpha": col = Color.FromArgb((byte)Math.Round(Math.Clamp(v, 0, 1) * 255), col.R, col.G, col.B); break;
            }
        }
        return col;
    }

    // ---------- 填色 / 線條 ----------
    byte[]? BlipBytes(XElement? fillEl, Part cur)
    {
        var rid = (string?)fillEl?.Element(A + "blip")?.Attribute(R + "embed");
        return rid != null && cur.Rels.TryGetValue(rid, out var r) ? ReadBytes(r.Target) : null;
    }

    FillSpec? ParseFill(XElement? parent, Part cur, Ctx c, Color? ph, out bool specified)
    {
        specified = false;
        if (parent == null) return null;
        foreach (var e in parent.Elements())
        {
            switch (e.Name.LocalName)
            {
                case "noFill": specified = true; return null;
                case "solidFill":
                {
                    specified = true;
                    var col = ParseColor(e, c, ph);
                    return col == null ? null : new FillSpec { Color = Hex(col.Value) };
                }
                case "gradFill":
                {
                    specified = true;
                    var stops = e.Element(A + "gsLst")?.Elements(A + "gs")
                        .Select(g => new { Pos = D(g.Attribute("pos")) / 100000.0, Col = ParseColor(g, c, ph) })
                        .Where(g => g.Col != null).OrderBy(g => g.Pos)
                        .Select(g => new GradStop { Pos = g.Pos, Color = Hex(g.Col!.Value) }).ToList();
                    if (stops == null || stops.Count == 0) return null;
                    if (stops.Count == 1) return new FillSpec { Color = stops[0].Color };
                    return new FillSpec
                    {
                        Stops = stops,
                        Radial = e.Element(A + "path") != null,
                        Angle = D(e.Element(A + "lin")?.Attribute("ang")) / 60000.0
                    };
                }
                case "blipFill":
                {
                    specified = true;
                    var img = BlipBytes(e, cur);
                    return img == null ? null : new FillSpec { Image = img };
                }
                case "pattFill":
                {
                    specified = true;
                    var col = ParseColor(e.Element(A + "fgClr"), c, ph);
                    return col == null ? null : new FillSpec { Color = Hex(col.Value) };
                }
            }
        }
        return null;
    }

    FillSpec? ParseBg(Part? part, Ctx c)
    {
        var bg = part?.Doc.Root?.Element(P + "cSld")?.Element(P + "bg");
        if (bg == null) return null;
        var bgPr = bg.Element(P + "bgPr");
        if (bgPr != null)
        {
            var f = ParseFill(bgPr, part!, c, null, out var spec);
            return spec ? f ?? new FillSpec { Color = "#FFFFFFFF" } : null;
        }
        var col = ParseColor(bg.Element(P + "bgRef"), c, null);
        return col == null ? null : new FillSpec { Color = Hex(col.Value) };
    }

    void ApplyFillAndLine(Item it, XElement? spPr, XElement? style, Part cur, Ctx c)
    {
        var fr = style?.Element(A + "fillRef");
        int fIdx = (int)D(fr?.Attribute("idx"));
        Color? fillRefCol = fr == null ? null : ParseColor(fr, c, null);
        it.Fill = ParseFill(spPr, cur, c, fillRefCol, out var spec);
        if (!spec && fIdx > 0 && fillRefCol != null) it.Fill = new FillSpec { Color = Hex(fillRefCol.Value) };

        var lr = style?.Element(A + "lnRef");
        int lIdx = (int)D(lr?.Attribute("idx"));
        Color? lnRefCol = lr == null ? null : ParseColor(lr, c, null);
        var ln = spPr?.Element(A + "ln");
        double w = ln?.Attribute("w") != null ? D(ln.Attribute("w")) / E : (lIdx > 0 ? new[] { 0, 0.67, 1.33, 2.0 }[Math.Min(lIdx, 3)] : 0);
        string? stroke = null;
        if (ln?.Element(A + "noFill") == null)
        {
            var sf = ln?.Element(A + "solidFill");
            if (sf != null) { var col = ParseColor(sf, c, lnRefCol); if (col != null) stroke = Hex(col.Value); }
            else if (ln?.Element(A + "gradFill") is { } gf)
            {
                var col = ParseColor(gf.Element(A + "gsLst")?.Elements(A + "gs").FirstOrDefault(), c, lnRefCol);
                if (col != null) stroke = Hex(col.Value);
            }
            else if (lIdx > 0 && lnRefCol != null) stroke = Hex(lnRefCol.Value);
        }
        if (stroke != null && w <= 0) w = 1;
        it.Stroke = stroke;
        it.StrokeW = stroke == null ? 0 : Math.Max(0.5, w);
        it.Dash = (string?)ln?.Element(A + "prstDash")?.Attribute("val") ?? "solid";
        it.HeadArrow = ln?.Element(A + "headEnd") is { } he && ((string?)he.Attribute("type") ?? "none") != "none";
        it.TailArrow = ln?.Element(A + "tailEnd") is { } te && ((string?)te.Attribute("type") ?? "none") != "none";
    }

    // ---------- 版面 ----------
    static Ph? GetPh(XElement shape)
    {
        var ph = shape.Elements().FirstOrDefault()?.Element(P + "nvPr")?.Element(P + "ph");
        return ph == null ? null : new Ph((string?)ph.Attribute("type"), (string?)ph.Attribute("idx"));
    }

    static string NormType(string? t) => t switch { null or "obj" or "body" or "subTitle" => "body", "ctrTitle" => "title", _ => t };

    static XElement? FindPh(Part part, Ph ph, bool master)
    {
        var tree = part.Doc.Root?.Element(P + "cSld")?.Element(P + "spTree");
        if (tree == null) return null;
        var cands = tree.Elements(P + "sp").Select(sp => (sp, q: GetPh(sp))).Where(x => x.q != null).ToList();
        if (!master && ph.Idx != null)
        {
            var byIdx = cands.FirstOrDefault(x => x.q!.Idx == ph.Idx);
            if (byIdx.sp != null) return byIdx.sp;
            if (ph.Type == null) return null;
        }
        return cands.FirstOrDefault(x => NormType(x.q!.Type) == NormType(ph.Type)).sp;
    }

    static Xf? ReadXfrm(XElement? x)
    {
        var off = x?.Element(A + "off");
        var ext = x?.Element(A + "ext");
        if (x == null || off == null || ext == null) return null;
        return new Xf(D(off.Attribute("x")), D(off.Attribute("y")), D(ext.Attribute("cx")), D(ext.Attribute("cy")),
            D(x.Attribute("rot")) / 60000.0, (string?)x.Attribute("flipH") is "1" or "true", (string?)x.Attribute("flipV") is "1" or "true");
    }

    static void Place(Item it, Xf xf, Tx tx)
    {
        it.X = (tx.Ax * xf.X + tx.Bx) / E;
        it.Y = (tx.Ay * xf.Y + tx.By) / E;
        it.W = tx.Ax * xf.W / E;
        it.H = tx.Ay * xf.H / E;
        it.Rot = xf.Rot;
        it.FlipH = xf.FH;
        it.FlipV = xf.FV;
    }

    void ParseTree(XElement tree, Part cur, Ctx c, Tx tx, List<Item> outp, bool decor)
    {
        foreach (var el in tree.Elements())
        {
            try
            {
                switch (el.Name.LocalName)
                {
                    case "sp": ParseSp(el, cur, c, tx, outp, decor, false); break;
                    case "cxnSp": ParseSp(el, cur, c, tx, outp, decor, true); break;
                    case "pic": if (!decor || GetPh(el) == null) ParsePic(el, cur, c, tx, outp); break;
                    case "graphicFrame": ParseFrame(el, c, tx, outp); break;
                    case "grpSp":
                    {
                        var gx = el.Element(P + "grpSpPr")?.Element(A + "xfrm");
                        var off = gx?.Element(A + "off"); var ext = gx?.Element(A + "ext");
                        var cho = gx?.Element(A + "chOff"); var che = gx?.Element(A + "chExt");
                        if (off == null || ext == null || cho == null || che == null) break;
                        double cex = D(che.Attribute("cx")), cey = D(che.Attribute("cy"));
                        double sx = cex == 0 ? 1 : D(ext.Attribute("cx")) / cex, sy = cey == 0 ? 1 : D(ext.Attribute("cy")) / cey;
                        var nt = new Tx(tx.Ax * sx, tx.Ax * (D(off.Attribute("x")) - D(cho.Attribute("x")) * sx) + tx.Bx,
                                        tx.Ay * sy, tx.Ay * (D(off.Attribute("y")) - D(cho.Attribute("y")) * sy) + tx.By);
                        ParseTree(el, cur, c, nt, outp, decor);
                        break;
                    }
                    case "AlternateContent":
                    {
                        var ch = el.Element(MC + "Choice") ?? el.Element(MC + "Fallback");
                        if (ch != null) ParseTree(ch, cur, c, tx, outp, decor);
                        break;
                    }
                }
            }
            catch { /* 單一物件讀取失敗時略過，不影響整頁 */ }
        }
    }

    void ParseSp(XElement el, Part cur, Ctx c, Tx tx, List<Item> outp, bool decor, bool cxn)
    {
        var ph = GetPh(el);
        if (decor && ph != null) return;
        XElement? phL = ph != null && c.Layout != null && !ReferenceEquals(cur, c.Layout) ? FindPh(c.Layout, ph, false) : null;
        XElement? phM = ph != null && c.Master != null && !ReferenceEquals(cur, c.Master) ? FindPh(c.Master, ph, true) : null;
        var spPr = el.Element(P + "spPr");
        var xf = ReadXfrm(spPr?.Element(A + "xfrm")) ?? ReadXfrm(phL?.Element(P + "spPr")?.Element(A + "xfrm")) ?? ReadXfrm(phM?.Element(P + "spPr")?.Element(A + "xfrm"));
        if (xf == null) return;

        var style = el.Element(P + "style");
        var it = new Item();
        Place(it, xf.Value, tx);
        it.Link = LinkOf(el, cur);

        var prst = (string?)spPr?.Element(A + "prstGeom")?.Attribute("prst");
        var cust = spPr?.Element(A + "custGeom");
        if (cust != null) it.PathData = BuildPath(cust, xf.Value.W, xf.Value.H);
        else if (prst is "line" or "straightConnector1" or "straightConnector" || (cxn && prst == null)) it.Kind = Kind.Line;
        else if (prst != null && (prst.StartsWith("bentConnector") || prst.StartsWith("curvedConnector"))) { it.Geom = prst; cxn = true; }
        else if (prst != null)
        {
            it.Geom = prst;
            var adj = spPr!.Element(A + "prstGeom")?.Element(A + "avLst")?.Elements(A + "gd").FirstOrDefault(g => (string?)g.Attribute("name") == "adj");
            var fmla = (string?)adj?.Attribute("fmla");
            if (fmla != null && fmla.StartsWith("val ") && prst == "roundRect") it.Adj = Math.Clamp(D(fmla[4..]) / 100000.0, 0, 0.5);
        }

        ApplyFillAndLine(it, spPr, style, cur, c);
        if (it.Kind == Kind.Line || cxn) it.Fill = null;

        var fontRef = style?.Element(A + "fontRef");
        var fontCol = fontRef == null ? null : ParseColor(fontRef, c, null);
        if (it.Kind != Kind.Line) ParseText(it, el.Element(P + "txBody"), phL, phM, ph, c, fontCol);

        if (!it.HasText && it.Fill == null && it.Stroke == null) return;
        outp.Add(it);
    }

    string? BuildPath(XElement cust, double wEmu, double hEmu)
    {
        var sb = new StringBuilder();
        foreach (var path in cust.Element(A + "pathLst")?.Elements(A + "path") ?? Enumerable.Empty<XElement>())
        {
            double pw = D(path.Attribute("w")), ph = D(path.Attribute("h"));
            if (pw <= 0) pw = wEmu > 0 ? wEmu : 1;
            if (ph <= 0) ph = hEmu > 0 ? hEmu : 1;
            string Pt(XElement? p) => p == null ? "0,0" : F(D(p.Attribute("x")) * 100 / pw) + "," + F(D(p.Attribute("y")) * 100 / ph);
            foreach (var cmd in path.Elements())
                switch (cmd.Name.LocalName)
                {
                    case "moveTo": sb.Append("M ").Append(Pt(cmd.Element(A + "pt"))).Append(' '); break;
                    case "lnTo": sb.Append("L ").Append(Pt(cmd.Element(A + "pt"))).Append(' '); break;
                    case "cubicBezTo": sb.Append("C ").Append(string.Join(" ", cmd.Elements(A + "pt").Select(Pt))).Append(' '); break;
                    case "quadBezTo": sb.Append("Q ").Append(string.Join(" ", cmd.Elements(A + "pt").Select(Pt))).Append(' '); break;
                    case "close": sb.Append("Z "); break;
                }
        }
        return sb.Length == 0 ? null : sb.ToString();
    }

    void ParsePic(XElement el, Part cur, Ctx c, Tx tx, List<Item> outp)
    {
        var spPr = el.Element(P + "spPr");
        var xf = ReadXfrm(spPr?.Element(A + "xfrm"));
        var bf = el.Element(P + "blipFill");
        if (xf == null || bf == null) return;
        var img = BlipBytes(bf, cur);
        if (img == null) return;
        var it = new Item { Fill = new FillSpec { Image = img } };
        Place(it, xf.Value, tx);
        it.Link = LinkOf(el, cur);
        var sr = bf.Element(A + "srcRect");
        if (sr != null)
            it.Crop = new[] { D(sr.Attribute("l")) / 100000, D(sr.Attribute("t")) / 100000, D(sr.Attribute("r")) / 100000, D(sr.Attribute("b")) / 100000 };
        var prst = (string?)spPr?.Element(A + "prstGeom")?.Attribute("prst");
        if (prst != null) it.Geom = prst;
        var saved = it.Fill;
        ApplyFillAndLine(it, spPr, null, cur, c);
        it.Fill = saved;
        outp.Add(it);
    }

    void ParseFrame(XElement el, Ctx c, Tx tx, List<Item> outp)
    {
        var xf = ReadXfrm(el.Element(P + "xfrm"));
        if (xf == null) return;
        var it = new Item();
        Place(it, xf.Value, tx);
        var tbl = el.Element(A + "graphic")?.Element(A + "graphicData")?.Element(A + "tbl");
        if (tbl == null)
        {
            it.Fill = new FillSpec { Color = "#FFF3EFFA" };
            it.Stroke = "#FFB8A9E8"; it.StrokeW = 2; it.Dash = "dash";
            it.Align = "ctr"; it.Anchor = "ctr";
            it.Runs.Add(new TextRun { Text = "（圖表／SmartArt 等物件無法顯示，但仍可移動）", Size = 18, Color = "#FF8C7FA8" });
            outp.Add(it);
            return;
        }
        it.Kind = Kind.Table;
        it.ColW = (tbl.Element(A + "tblGrid")?.Elements(A + "gridCol").Select(g => D(g.Attribute("w")) / E).ToArray()) ?? Array.Empty<double>();
        var accent = Scheme("accent1", c);
        bool header = (string?)tbl.Element(A + "tblPr")?.Attribute("firstRow") is "1" or "true";
        bool band = (string?)tbl.Element(A + "tblPr")?.Attribute("bandRow") is "1" or "true";
        var rowH = new List<double>();
        it.Cells = new();
        int ri = 0;
        foreach (var tr in tbl.Elements(A + "tr"))
        {
            rowH.Add(D(tr.Attribute("h")) / E);
            var row = new List<TableCell>();
            foreach (var tc in tr.Elements(A + "tc"))
            {
                var cell = new TableCell();
                var paras = tc.Element(A + "txBody")?.Elements(A + "p").ToList() ?? new();
                cell.Text = string.Join("\n", paras.Select(p => string.Concat(p.Elements().Select(x => x.Name.LocalName switch
                {
                    "r" or "fld" => (string?)x.Element(A + "t") ?? "",
                    "br" => "\n",
                    _ => ""
                }))));
                var rPr = paras.SelectMany(p => p.Elements(A + "r")).Select(r => r.Element(A + "rPr")).FirstOrDefault(x => x != null);
                cell.Size = (rPr?.Attribute("sz") != null ? D(rPr.Attribute("sz")) / 100.0 : 18) * 96 / 72;
                cell.Bold = (string?)rPr?.Attribute("b") is "1" or "true";
                var fill = ParseFill(tc.Element(A + "tcPr"), c.Slide, c, null, out var spec);
                var textCol = ParseColor(rPr?.Element(A + "solidFill"), c, null);
                if (spec) cell.Fill = fill?.Color;
                else if (header && ri == 0) { cell.Fill = Hex(accent); cell.Bold = true; textCol ??= Color.FromRgb(255, 255, 255); }
                else if (band && ri % 2 == 1)
                {
                    var (h, s, l) = ToHsl(accent);
                    cell.Fill = Hex(FromHsl(h, s, 0.5 + (l - 0.5) * 0.15 + 0.35, 255));
                }
                cell.Color = Hex(textCol ?? Scheme("tx1", c));
                row.Add(cell);
            }
            it.Cells.Add(row);
            ri++;
        }
        it.RowH = rowH.ToArray();
        outp.Add(it);
    }

    // ---------- 文字 ----------
    List<XElement> LvlChain(XElement? txBody, XElement? phL, XElement? phM, int lvl, bool isPh, string kind, Ctx c)
    {
        var n = A + $"lvl{lvl + 1}pPr";
        var list = new List<XElement>();
        void Add(XElement? e) { if (e != null) list.Add(e); }
        Add(txBody?.Element(A + "lstStyle")?.Element(n));
        Add(phL?.Element(P + "txBody")?.Element(A + "lstStyle")?.Element(n));
        Add(phM?.Element(P + "txBody")?.Element(A + "lstStyle")?.Element(n));
        if (isPh)
        {
            var ts = c.Master?.Doc.Root?.Element(P + "txStyles");
            Add(ts?.Element(P + (kind == "title" ? "titleStyle" : kind == "body" ? "bodyStyle" : "otherStyle"))?.Element(n));
        }
        Add(presDefault?.Element(n));
        return list;
    }

    static string? FirstAttr(IEnumerable<XElement?> src, string name) =>
        src.Select(e => (string?)e?.Attribute(name)).FirstOrDefault(v => v != null);

    void ParseText(Item it, XElement? txBody, XElement? phL, XElement? phM, Ph? ph, Ctx c, Color? fontRefColor)
    {
        if (txBody == null) return;
        var bodyPrs = new[] { txBody.Element(A + "bodyPr"), phL?.Element(P + "txBody")?.Element(A + "bodyPr"), phM?.Element(P + "txBody")?.Element(A + "bodyPr") };
        string? BA(string n) => bodyPrs.Select(b => (string?)b?.Attribute(n)).FirstOrDefault(v => v != null);
        double Ins(string n, double d) => BA(n) is { } v ? D(v) / E : d;
        it.Insets = new[] { Ins("lIns", 9.6), Ins("tIns", 4.8), Ins("rIns", 9.6), Ins("bIns", 4.8) };
        it.Anchor = BA("anchor") ?? "t";
        it.Wrap = BA("wrap") != "none";
        double fontScale = 1;
        var na = bodyPrs.Select(b => b?.Element(A + "normAutofit")).FirstOrDefault(x => x != null);
        if (na?.Attribute("fontScale") is { } fsAttr) fontScale = D(fsAttr) / 100000.0;

        string kind = ph == null ? "other" : NormType(ph.Type) == "title" ? "title" : ph.Type is "dt" or "ftr" or "sldNum" ? "other" : "body";
        bool isPh = ph != null;
        string? align = null;
        int autoNum = 0;
        var runs = new List<TextRun>();

        foreach (var p in txBody.Elements(A + "p"))
        {
            if (runs.Count > 0 || p != txBody.Elements(A + "p").First()) runs.Add(new TextRun { Text = "\n", Size = runs.Count > 0 ? runs[^1].Size : 18 });
            var pPr = p.Element(A + "pPr");
            int lvl = Math.Clamp((int)D(pPr?.Attribute("lvl")), 0, 8);
            var chain = LvlChain(txBody, phL, phM, lvl, isPh, kind, c);
            var pSrc = new List<XElement?> { pPr }.Concat(chain).ToList();

            var pRuns = new List<TextRun>();
            foreach (var x in p.Elements())
            {
                string? text = x.Name.LocalName switch { "r" or "fld" => (string?)x.Element(A + "t"), "br" => "\n", _ => null };
                if (text == null) continue;
                var rPr = x.Element(A + "rPr");
                var srcs = new List<XElement?> { rPr }.Concat(chain.Select(ch => ch.Element(A + "defRPr"))).ToList();
                pRuns.Add(MakeRun(text, srcs, kind, c, fontRefColor, fontScale));
            }
            if (pRuns.Count == 0 || pRuns.All(r => r.Text.Length == 0)) continue;

            align ??= FirstAttr(pSrc, "algn") ?? "l";

            string? bullet = null;
            foreach (var src in pSrc)
            {
                if (src == null) continue;
                if (src.Element(A + "buNone") != null) break;
                var bc = src.Element(A + "buChar");
                if (bc != null) { bullet = (string?)bc.Attribute("char"); break; }
                if (src.Element(A + "buAutoNum") != null) { bullet = "#"; break; }
            }
            if (bullet == "#") autoNum++; else autoNum = 0;
            if (bullet != null)
            {
                var first = pRuns[0];
                string mark = bullet == "#" ? $"{autoNum}. " : (bullet is "§" or "Ø" or "ü" or "q" or "n" ? "• " : bullet + " ");
                runs.Add(new TextRun { Text = new string(' ', lvl * 4) + mark, Size = first.Size, Bold = first.Bold, Color = first.Color, Font = first.Font });
            }
            runs.AddRange(pRuns);
        }
        while (runs.Count > 0 && runs[^1].Text == "\n") runs.RemoveAt(runs.Count - 1);
        if (runs.All(r => r.Text.Trim('\n').Length == 0)) return;
        it.Runs = runs;
        it.Align = align ?? "l";
    }

    TextRun MakeRun(string text, List<XElement?> srcs, string kind, Ctx c, Color? fontRefColor, double fontScale)
    {
        double sz = D(FirstAttr(srcs, "sz"));
        if (sz <= 0) sz = 1800;
        var colEl = srcs.Select(s => s?.Element(A + "solidFill")).FirstOrDefault(x => x != null);
        var col = ParseColor(colEl, c, null) ?? fontRefColor ?? Scheme("tx1", c);

        string? Face(string child)
        {
            var t = srcs.Select(s => (string?)s?.Element(A + child)?.Attribute("typeface")).FirstOrDefault(v => !string.IsNullOrEmpty(v));
            return t switch
            {
                "+mj-lt" => c.Theme.MajLat, "+mn-lt" => c.Theme.MinLat,
                "+mj-ea" => c.Theme.MajEa, "+mn-ea" => c.Theme.MinEa,
                _ => t
            };
        }
        var latin = Face("latin") ?? (kind == "title" ? c.Theme.MajLat : c.Theme.MinLat);
        var ea = Face("ea") ?? (kind == "title" ? c.Theme.MajEa : c.Theme.MinEa);
        string font = string.IsNullOrEmpty(ea) || ea == latin ? latin : latin + ", " + ea;

        return new TextRun
        {
            Text = text,
            Size = sz / 100.0 * 96 / 72 * fontScale,
            Bold = FirstAttr(srcs, "b") is "1" or "true",
            Italic = FirstAttr(srcs, "i") is "1" or "true",
            Underline = FirstAttr(srcs, "u") is { } u && u != "none",
            Color = Hex(col),
            Font = font
        };
    }
}
