using System.IO;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Windows.Media.Imaging;
using Jint;

namespace MacaronBoard;

public class MathParam
{
    public string K = "", Label = "", T = "";
    public JsonElement Def;
    public double Min, Max;
    public List<(string V, string L)> Opts = new();
}

public class MathDef
{
    public string Id = "", Cat = "", Name = "", Icon = "", Mode = "", Desc = "";
    public List<MathParam> Params = new();
    /// <summary>interactive = 學生端無法操作（以圖片派送）。</summary>
    public bool Interactive => Mode == "interactive";
}

public class MathResult
{
    public List<Item> Items = new();
    public double W, H;
    public string Mode = "", ParamsJson = "{}";
}

/// <summary>教學工具箱：以內嵌的 mathtools.js（與純網頁版共用）產生一組一般物件。</summary>
public static class MathTools
{
    static Engine? eng;
    static List<MathDef>? cat;
    static readonly JsonSerializerOptions JO = new() { PropertyNameCaseInsensitive = true, Converters = { new JsonStringEnumConverter() } };

    static Engine E()
    {
        if (eng != null) return eng;
        using var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("mathtools.js")!;
        using var r = new StreamReader(s);
        eng = new Engine();
        eng.Execute(r.ReadToEnd());
        return eng;
    }

    public static IReadOnlyList<MathDef> Catalog
    {
        get
        {
            if (cat != null) return cat;
            var json = E().Evaluate("MT.catalogJson()").AsString();
            cat = new();
            foreach (var e in JsonDocument.Parse(json).RootElement.EnumerateArray())
            {
                var d = new MathDef
                {
                    Id = e.GetProperty("id").GetString()!, Cat = e.GetProperty("cat").GetString()!, Name = e.GetProperty("name").GetString()!,
                    Icon = e.GetProperty("icon").GetString()!, Mode = e.GetProperty("mode").GetString()!, Desc = e.GetProperty("desc").GetString()!
                };
                foreach (var p in e.GetProperty("params").EnumerateArray())
                {
                    var mp = new MathParam { K = p.GetProperty("k").GetString()!, Label = p.GetProperty("label").GetString()!, T = p.GetProperty("t").GetString()!, Def = p.GetProperty("def").Clone() };
                    if (p.TryGetProperty("min", out var mn) && mn.ValueKind == JsonValueKind.Number) mp.Min = mn.GetDouble();
                    if (p.TryGetProperty("max", out var mx) && mx.ValueKind == JsonValueKind.Number) mp.Max = mx.GetDouble();
                    if (p.TryGetProperty("opts", out var op) && op.ValueKind == JsonValueKind.Array)
                        foreach (var o in op.EnumerateArray()) mp.Opts.Add((o[0].ToString(), o[1].ToString()));
                    d.Params.Add(mp);
                }
                cat.Add(d);
            }
            return cat;
        }
    }

    public static MathDef? Find(string id) => Catalog.FirstOrDefault(c => c.Id == id);

    /// <summary>呼叫 mathtools.js 的複合圖形函式（MT.comp.*）。</summary>
    public static JsonElement Comp(string fn, params object[] args)
    {
        var json = E().Evaluate($"MT.compJson({JsonSerializer.Serialize(fn)},{JsonSerializer.Serialize(JsonSerializer.Serialize(args, JO))})").AsString();
        return JsonDocument.Parse(json).RootElement;
    }

    public static List<Item> Items(JsonElement array) => array.EnumerateArray().Select(e => e.Deserialize<Item>(JO)!).ToList();

    public static MathResult? Make(string id, string paramsJson)
    {
        var eg = E();
        var json = eg.Evaluate($"MT.makeJson({JsonSerializer.Serialize(id)},{JsonSerializer.Serialize(paramsJson)})");
        if (json.IsNull()) return null;
        var root = JsonDocument.Parse(json.AsString()).RootElement;
        var res = new MathResult { W = root.GetProperty("W").GetDouble(), H = root.GetProperty("H").GetDouble(), Mode = root.GetProperty("mode").GetString()!, ParamsJson = root.GetProperty("params").GetRawText() };
        foreach (var e in root.GetProperty("items").EnumerateArray()) res.Items.Add(e.Deserialize<Item>(JO)!);
        return res;
    }

    // Tag 格式：math|工具代號|實例代號|參數 JSON
    public static (string Id, string Inst, string Params)? Parse(string? tag)
    {
        if (tag == null || !tag.StartsWith("math|")) return null;
        var a = tag.Split('|', 4);
        return a.Length < 4 ? null : (a[1], a[2], a[3]);
    }

    public static string MakeTag(string id, string inst, string paramsJson) => $"math|{id}|{inst}|{paramsJson}";

    public static string? WithInst(string? tag, string inst) => Parse(tag) is { } t ? MakeTag(t.Id, inst, t.Params) : tag;

    /// <summary>某頁上學生端無法操作的（互動類）數學物件，每個實例一筆。</summary>
    public static List<string> InteractiveNames(Slide sl)
    {
        var seen = new HashSet<string>();
        var list = new List<string>();
        foreach (var it in sl.Items)
            if (Parse(it.Tag) is { } t && Find(t.Id) is { Interactive: true } d && seen.Add(t.Inst + "|" + it.Grp)) list.Add(d.Name);
        return list;
    }

    /// <summary>派送前：非「零件」類的數學工具（整組）合成一張圖片物件，學生端可移動／旋轉整個物件。</summary>
    public static void MergeForDispatch(Slide sl)
    {
        var groups = sl.Items.Where(i => Parse(i.Tag) is { } t && Find(t.Id) is { } d && d.Mode != "pieces" && i.Grp != null)
            .GroupBy(i => (Parse(i.Tag)!.Value.Inst, i.Grp)).ToList();
        foreach (var g in groups)
        {
            var mem = g.ToList();
            double x0 = double.MaxValue, y0 = double.MaxValue, x1 = double.MinValue, y1 = double.MinValue;
            foreach (var m in mem)
            {
                double a = m.Rot * Math.PI / 180, cx = m.X + m.W / 2, cy = m.Y + m.H / 2;
                foreach (var (lx, ly) in new[] { (-1, -1), (1, -1), (1, 1), (-1, 1) })
                {
                    double dx = lx * m.W / 2, dy = ly * m.H / 2;
                    double px = cx + dx * Math.Cos(a) - dy * Math.Sin(a), py = cy + dx * Math.Sin(a) + dy * Math.Cos(a);
                    x0 = Math.Min(x0, px); y0 = Math.Min(y0, py); x1 = Math.Max(x1, px); y1 = Math.Max(y1, py);
                }
            }
            const double pad = 8;
            x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
            double w = x1 - x0, h = y1 - y0;
            var tmp = new Slide { Bg = new FillSpec { Color = "#00FFFFFF" } };
            foreach (var m in mem) { var c = m.Clone(); c.X -= x0; c.Y -= y0; tmp.Items.Add(c); }
            var bmp = Visuals.RenderPage(tmp, w, h, Math.Max(1, (int)Math.Ceiling(w * 1.5)));
            var enc = new PngBitmapEncoder();
            enc.Frames.Add(BitmapFrame.Create(bmp));
            using var ms = new MemoryStream();
            enc.Save(ms);
            var merged = new Item { X = x0, Y = y0, W = w, H = h, Fill = new FillSpec { Image = ms.ToArray() }, Locked = mem[0].Locked, Tag = mem[0].Tag, Grp = mem[0].Grp };
            int at = sl.Items.IndexOf(mem[0]);
            foreach (var m in mem) sl.Items.Remove(m);
            sl.Items.Insert(Math.Min(at, sl.Items.Count), merged);
        }
    }
}
