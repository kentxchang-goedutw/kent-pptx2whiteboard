using System.IO.Compression;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Windows;
using System.Windows.Media.Imaging;

namespace MacaronBoard;

/// <summary>派送（把頁面拆成學生端可用的圖片）與回傳（把學生的操作套回頁面）。都要在 UI 執行緒執行。</summary>
public static class ClassBuild
{
    const double Pad = 12;
    static readonly Regex Hex6 = new("^#[0-9A-Fa-f]{6}$", RegexOptions.Compiled);

    static byte[] Jpeg(BitmapSource bmp, int q)
    {
        var enc = new JpegBitmapEncoder { QualityLevel = q };
        enc.Frames.Add(BitmapFrame.Create(bmp));
        using var ms = new MemoryStream();
        enc.Save(ms);
        return ms.ToArray();
    }

    static byte[] Png(BitmapSource bmp)
    {
        var enc = new PngBitmapEncoder();
        enc.Frames.Add(BitmapFrame.Create(bmp));
        using var ms = new MemoryStream();
        enc.Save(ms);
        return ms.ToArray();
    }

    static bool Sendable(Item it) =>
        it.Kind != Kind.Mask && (it.Kind != Kind.Shape || it.Visible) && (it.W >= 1 || it.H >= 1);

    /// <summary>把選取的頁面做成一份作業：背景一張圖、每個物件各一張透明圖。</summary>
    public static async Task<(Assignment A, Deck Orig)> CreateAsync(ClassServer srv, Deck src, IList<int> pages, string title, bool group, bool resubmit, bool allowCheck, IProgress<string>? prog = null)
    {
        var id = DateTime.Now.ToString("yyyyMMdd-HHmmss");
        var dir = Path.Combine(srv.Root, id);
        Directory.CreateDirectory(Path.Combine(dir, "pages"));
        var a = new Assignment
        {
            Id = id, Title = title, Group = group, Resubmit = resubmit, Dir = dir, W = src.W, H = src.H,
            CreatedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
        };
        var orig = new Deck { W = src.W, H = src.H };
        int n = 0;
        foreach (var pi in pages)
        {
            prog?.Report($"處理第 {n + 1} / {pages.Count} 頁…");
            var sl = src.Slides[pi].Clone();
            MathTools.MergeForDispatch(sl);
            orig.Slides.Add(sl);
            var bg = Visuals.RenderPage(new Slide { Bg = sl.Bg, BgItems = sl.BgItems }, src.W, src.H, 1920);
            File.WriteAllBytes(Path.Combine(dir, "pages", $"bg_{n}.jpg"), Jpeg(bg, 85));
            var def = new PageDef();
            for (int i = 0; i < sl.Items.Count; i++)
            {
                var it = sl.Items[i];
                if (!Sendable(it)) continue;
                File.WriteAllBytes(Path.Combine(dir, "pages", $"o_{n}_{i}.png"), Png(Visuals.RenderItem(it, Pad, 1.5)));
                def.Objs.Add(new ObjDef { I = i, X = it.X, Y = it.Y, W = it.W, H = it.H, Rot = it.Rot, Pad = Pad, Ink = it.Kind == Kind.Ink, Lock = it.Locked, G = it.Grp, Ans = allowCheck ? it.Ans : null, Cov = it.Fill != null && MathTools.Parse(it.Tag) is { Id: "cover" } });
                if (allowCheck && it.Zone is { } zn) (def.Zones ??= new()).Add(new ZoneDef { N = zn, X = it.X, Y = it.Y, W = it.W, H = it.H });
            }
            a.Pages.Add(def);
            n++;
            await Task.Yield();
        }
        return (a, orig);
    }

    /// <summary>把學生（或小組）的操作套到作業原頁面上，得到可顯示、可編輯的頁面。</summary>
    public static Slide ApplyState(ClassServer srv, Assignment a, string owner, int page, Dictionary<string, PageState>? st)
    {
        var sl = a.Orig.Slides[page].Clone();
        if (st == null || !st.TryGetValue(page.ToString(), out var ps)) return sl;
        foreach (var (k, m) in ps.Moves)
            if (int.TryParse(k, out var i) && i >= 0 && i < sl.Items.Count) { sl.Items[i].X = m.X; sl.Items[i].Y = m.Y; if (m.R is { } rr) sl.Items[i].Rot = rr; }
        foreach (var im in ps.Imgs)
        {
            var bytes = srv.ReadImg(a, owner, im.Id);
            if (bytes == null || Visuals.Decode(bytes) == null) continue;
            sl.Items.Add(new Item { Fill = new FillSpec { Image = bytes }, X = im.X, Y = im.Y, W = Math.Max(4, im.W), H = Math.Max(4, im.H), Rot = im.R });
        }
        foreach (var s in ps.Strokes)
        {
            if (s.P.Count < 4) continue;
            var pts = new List<Point>();
            for (int i = 0; i + 1 < s.P.Count; i += 2) pts.Add(new Point(s.P[i], s.P[i + 1]));
            var col = Hex6.IsMatch(s.C) ? s.C : "#4A4458";
            var argb = "#" + ((int)Math.Clamp(s.O * 255, 16, 255)).ToString("X2") + col[1..];
            { var ink = MainWindow.MakeInk(pts, argb, Math.Clamp(s.W, 1, 60)); ink.Grp = "draw-" + page; sl.Items.Add(ink); }
        }
        return sl;
    }

    public static Dictionary<string, PageState>? StateOf(OwnerRecord rec, bool preferFinal = true) =>
        preferFinal && rec.Final != null ? rec.Final : rec.Draft;

    public static Deck BuildDeck(ClassServer srv, Assignment a, OwnerRecord rec)
    {
        var d = new Deck { W = a.W, H = a.H };
        var st = StateOf(rec);
        for (int p = 0; p < a.Orig.Slides.Count; p++) d.Slides.Add(ApplyState(srv, a, rec.Owner, p, st));
        return d;
    }

    /// <summary>全班同一頁：每位學生一頁。</summary>
    public static Deck BuildPageWall(ClassServer srv, Assignment a, int page, IEnumerable<OwnerRecord> recs)
    {
        var d = new Deck { W = a.W, H = a.H };
        foreach (var r in recs) d.Slides.Add(ApplyState(srv, a, r.Owner, page, StateOf(r)));
        return d;
    }

    static string SafeName(string s)
    {
        foreach (var c in Path.GetInvalidFileNameChars()) s = s.Replace(c, '_');
        return s;
    }

    static byte[] PdfBytes(Deck d)
    {
        var pages = new List<PdfWriter.PageImage>();
        foreach (var sl in d.Slides)
        {
            var bmp = Visuals.RenderPage(sl, d.W, d.H, 1280);
            pages.Add(new PdfWriter.PageImage(Jpeg(bmp, 85), bmp.PixelWidth, bmp.PixelHeight, d.W * 0.75, d.H * 0.75));
        }
        var tmp = Path.GetTempFileName();
        try { PdfWriter.Write(tmp, pages); return File.ReadAllBytes(tmp); } finally { File.Delete(tmp); }
    }

    /// <summary>把全班回傳內容打包成 ZIP：每位學生（小組）一個資料夾，內有專案檔與 PDF，另附繳交清單。</summary>
    public static async Task ExportAllAsync(ClassServer srv, Assignment a, string zipPath, IProgress<string>? prog = null)
    {
        var recs = srv.RecordsOf(a);
        if (File.Exists(zipPath)) File.Delete(zipPath);
        using var zip = ZipFile.Open(zipPath, ZipArchiveMode.Create);
        void Add(string name, byte[] data)
        {
            using var s = zip.CreateEntry(name, CompressionLevel.Fastest).Open();
            s.Write(data, 0, data.Length);
        }
        var csv = new StringBuilder("\uFEFF" + (a.Group ? "小組" : "姓名") + ",成員,狀態,繳交時間,繳交次數\n");
        int n = 0;
        foreach (var r in recs)
        {
            prog?.Report($"打包 {++n} / {recs.Count}：{r.Owner}");
            var deck = BuildDeck(srv, a, r);
            var safe = SafeName(r.Owner);
            Add($"{safe}/{safe}.mboard", Encoding.UTF8.GetBytes(JsonSerializer.Serialize(deck, ClassServer.DeckJson)));
            Add($"{safe}/{safe}.pdf", PdfBytes(deck));
            var when = r.FinalAt > 0 ? DateTimeOffset.FromUnixTimeMilliseconds(r.FinalAt).LocalDateTime.ToString("yyyy-MM-dd HH:mm:ss") : "";
            csv.Append($"\"{r.Owner}\",\"{string.Join("、", r.Members)}\",{(r.Final != null ? "已繳交" : "作答中（未送出）")},{when},{r.Count}\n");
            await Task.Yield();
        }
        Add("繳交清單.csv", Encoding.UTF8.GetBytes(csv.ToString()));
    }
}
