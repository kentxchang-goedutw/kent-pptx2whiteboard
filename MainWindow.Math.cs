using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;

namespace MacaronBoard;

/// <summary>教學工具箱：工具面板、插入、右側參數調整。</summary>
public partial class MainWindow
{
    Button? mathBtn;
    Popup? mathPop;
    StackPanel? mathBody;
    WrapPanel? mathTabs;
    string? mathCat;

    void ToggleMathPanel()
    {
        if (cur == null || playing) return;
        if (mathPop == null)
        {
            var search = new TextBox { Margin = new Thickness(0, 0, 0, 8), Padding = new Thickness(8, 6, 8, 6), ToolTip = "搜尋工具（例如：量角器、分數、時鐘）" };
            mathBody = new StackPanel { MinHeight = 250 };
            mathTabs = new WrapPanel { Margin = new Thickness(0, 0, 0, 6) };
            foreach (var cat in MathTools.Catalog.Select(t => t.Cat).Distinct())
            {
                var tab = new Button { Style = (Style)FindResource("Pill"), Content = cat, Tag = cat, FontSize = 12.5, Margin = new Thickness(0, 0, 4, 4), Padding = new Thickness(10, 5, 10, 5) };
                tab.Click += (_, _) => { mathCat = cat; search.Text = ""; FillMathPanel(""); };
                mathTabs.Children.Add(tab);
            }
            search.TextChanged += (_, _) => FillMathPanel(search.Text.Trim());
            var root = new Border
            {
                Background = (Brush)FindResource("Card"), CornerRadius = new CornerRadius(16), Padding = new Thickness(12), Width = 560, Margin = new Thickness(10),
                Effect = (System.Windows.Media.Effects.Effect)FindResource("Shadow"),
                Child = new StackPanel { Children = { new TextBlock { Text = "📐 教學工具箱　點一下插入頁面中央（⚙ 表示互動類，派送給學生時會變成圖片）", FontSize = 12, Foreground = (Brush)FindResource("Sub"), Margin = new Thickness(0, 0, 0, 6) }, search, mathTabs,
                    new ScrollViewer { MaxHeight = 460, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, Content = mathBody } } }   // 捲軸只在搜尋結果很多時才出現
            };
            mathPop = new Popup { Child = root, StaysOpen = false, AllowsTransparency = true, PlacementTarget = mathBtn, Placement = PlacementMode.Bottom };
            FillMathPanel("");
        }
        if (mathPop.IsOpen) { mathPop.IsOpen = false; return; }
        mathPop.PlacementTarget = mathBtn;
        mathPop.IsOpen = true;
    }

    void FillMathPanel(string q)
    {
        mathBody!.Children.Clear();
        mathCat ??= MathTools.Catalog[0].Cat;
        foreach (Button tab in mathTabs!.Children)   // 搜尋中跨分類顯示，分頁不標示選取
            tab.Background = (Brush)FindResource(q.Length == 0 && (string)tab.Tag == mathCat ? "Lav" : "LavSoft");
        var wp = new WrapPanel();
        mathBody.Children.Add(wp);
        foreach (var t in MathTools.Catalog)
        {
            if (q.Length > 0 ? !(t.Name + t.Cat + t.Desc).Contains(q) : t.Cat != mathCat) continue;
            var b = new Button
            {
                Style = (Style)FindResource("Pill"), Background = (Brush)FindResource("LavSoft"), Width = 100, Margin = new Thickness(3), Padding = new Thickness(4, 8, 4, 8), ToolTip = t.Desc,
                Content = new StackPanel
                {
                    Children =
                    {
                        new TextBlock { Text = t.Icon, FontSize = 22, HorizontalAlignment = HorizontalAlignment.Center },
                        new TextBlock { Text = t.Name + (t.Interactive ? " ⚙" : ""), FontSize = 11.5, TextWrapping = TextWrapping.Wrap, TextAlignment = TextAlignment.Center }
                    }
                }
            };
            var id = t.Id;
            b.Click += (_, _) => { mathPop!.IsOpen = false; InsertMath(id); };
            wp.Children.Add(b);
        }
    }

    List<Item> PlaceMath(string id, string paramsJson, double x, double y, string inst, bool locked, out MathResult res)
    {
        res = MathTools.Make(id, paramsJson)!;
        var def = MathTools.Find(id)!;
        var tag = MathTools.MakeTag(id, inst, res.ParamsJson);
        foreach (var it in res.Items)
        {
            it.X += x; it.Y += y; it.Tag = tag; it.Locked = locked || it.Locked;
            if (def.Mode != "pieces") it.Grp = inst;
        }
        if (gridOn && id is "shapes" or "freetri" or "freetrap" or "freequad")
        {
            using var doc = System.Text.Json.JsonDocument.Parse(res.ParamsJson);
            var fitted = MathTools.Items(MathTools.Comp("fit", res.Items, cm, doc.RootElement.TryGetProperty("kind", out var kind) ? kind.GetString()! : "rect"));
            for (int i = 0; i < res.Items.Count; i++)
                (res.Items[i].X, res.Items[i].Y, res.Items[i].W, res.Items[i].H) = (fitted[i].X, fitted[i].Y, fitted[i].W, fitted[i].H);
        }
        return res.Items;
    }

    void InsertMath(string id)
    {
        if (cur == null || playing) return;
        CommitEdit();
        var items = PlaceMath(id, "{}", 0, 0, Guid.NewGuid().ToString("N")[..8], false, out var r);
        double dx = Math.Max(10, (deck.W - r.W) / 2), dy = Math.Max(10, (deck.H - r.H) / 2);
        foreach (var it in items) { it.X += dx; it.Y += dy; }
        cur.Items.AddRange(items);
        RebuildPage();
        SetTool(Tool.Select);
        Select(items[0]);
        Dirty();
    }

    void RegenMath(Item s, string paramsJson)
    {
        if (cur == null || MathTools.Parse(s.Tag) is not { } t) return;
        var mem = cur.Items.Where(i => MathTools.Parse(i.Tag) is { } q && q.Inst == t.Inst).ToList();
        var grp = s.Grp;
        double x0 = mem.Min(i => i.X), y0 = mem.Min(i => i.Y);
        bool locked = s.Locked && MathTools.Find(t.Id)?.Mode != "pieces";
        int at = cur.Items.IndexOf(mem[0]);
        foreach (var m in mem) cur.Items.Remove(m);
        var items = PlaceMath(t.Id, paramsJson, x0, y0, t.Inst, locked, out _);
        if (grp != null && grp != t.Inst) foreach (var i in items) i.Grp = grp;   // 保留老師自己組的群組
        cur.Items.InsertRange(Math.Min(at, cur.Items.Count), items);
        if (t.Id == "symmetry") SymRemirror(t.Inst);
        RebuildPage();
        Select(items[0]);
        Dirty();
    }

    // ---------- 對稱畫板：在底板內畫的筆跡自動產生鏡射 ----------
    record SymBoard(Item Board, string Inst, string Kind, string Axis);

    List<SymBoard> SymBoards()
    {
        var res = new Dictionary<string, SymBoard>();
        if (cur == null) return new();
        foreach (var i in cur.Items)
        {
            if (MathTools.Parse(i.Tag) is not { Id: "symmetry" } t || i.Grp == null) continue;
            if (res.TryGetValue(t.Inst, out var old) && old.Board.W * old.Board.H >= i.W * i.H) continue;
            using var d = JsonDocument.Parse(t.Params);
            string Get(string k, string def) => d.RootElement.TryGetProperty(k, out var v) ? v.GetString() ?? def : def;
            res[t.Inst] = new SymBoard(i, t.Inst, Get("kind", "line"), Get("axis", "v"));
        }
        return res.Values.ToList();
    }

    SymBoard? SymBoardAt(Point p) => SymBoards().FirstOrDefault(b => p.X >= b.Board.X && p.X <= b.Board.X + b.Board.W && p.Y >= b.Board.Y && p.Y <= b.Board.Y + b.Board.H);

    static Point SymPt(SymBoard b, Point p)
    {
        double cx = b.Board.X + b.Board.W / 2, cy = b.Board.Y + b.Board.H / 2, dx = p.X - cx, dy = p.Y - cy;
        var (ex, ey) = b.Kind == "point" ? (-dx, -dy) : b.Axis switch { "h" => (dx, -dy), "d1" => (dy, dx), "d2" => (-dy, -dx), _ => (-dx, dy) };
        return new Point(cx + ex, cy + ey);
    }

    static Item SymMirror(Item ink, SymBoard b)
    {
        var pts = new List<Point>();
        for (int i = 0; i + 1 < ink.Pts!.Count; i += 2) pts.Add(SymPt(b, new Point(ink.X + ink.Pts[i] * ink.W, ink.Y + ink.Pts[i + 1] * ink.H)));
        var m = MakeInk(pts, ink.Stroke!, ink.StrokeW);
        m.Tag = "symmir|" + b.Inst;
        return m;
    }

    void SymRemirror(string inst)
    {
        var b = SymBoards().FirstOrDefault(x => x.Inst == inst);
        if (b == null || cur == null) return;
        cur.Items.RemoveAll(i => i.Tag == "symmir|" + inst);
        cur.Items.AddRange(cur.Items.Where(i => i.Tag == "symink|" + inst).ToList().Select(i => SymMirror(i, b)).ToList());
    }

    void BuildMathSec(Item it)
    {
        MathSec.Children.Clear();
        if (MathTools.Parse(it.Tag) is not { } t || MathTools.Find(t.Id) is not { } def) { MathSec.Visibility = Visibility.Collapsed; return; }
        MathSec.Visibility = Visibility.Visible;
        if (def.Mode != "pieces") FillSec.Visibility = StrokeSec.Visibility = TextSec.Visibility = Visibility.Collapsed;   // 整組物件：改用上方的參數調整
        MathSec.Children.Add(new TextBlock { Text = $"🧮 {def.Name} 設定", Style = (Style)FindResource("H") });
        if (t.Id == "symmetry")
        {
            var bar = new WrapPanel { Margin = new Thickness(0, 6, 0, 0) };
            Button Mk(string text, Action a) { var b = new Button { Style = (Style)FindResource("Pill"), Content = text, Margin = new Thickness(0, 0, 6, 4), Padding = new Thickness(10, 5, 10, 5), Background = (Brush)FindResource("LavSoft") }; b.Click += (_, _) => a(); return b; }
            bar.Children.Add(Mk("🔄 重新鏡射", () => { SymRemirror(t.Inst); RebuildPage(); Select(it); Dirty(); }));
            bar.Children.Add(Mk("🧹 清除所畫的圖", () => { cur!.Items.RemoveAll(i => i.Tag == "symink|" + t.Inst || i.Tag == "symmir|" + t.Inst); RebuildPage(); Select(it); Dirty(); }));
            MathSec.Children.Add(bar);
        }
        if (t.Id == "media")
        {
            var pick = new Button { Style = (Style)FindResource("Pill"), Content = "📂 選擇本機影片／聲音檔…", Margin = new Thickness(0, 6, 0, 0), Padding = new Thickness(10, 5, 10, 5), Background = (Brush)FindResource("LavSoft"), HorizontalAlignment = HorizontalAlignment.Left };
            pick.Click += (_, _) =>
            {
                if (PickMediaFile() is not { } f) return;
                var d0 = JsonDocument.Parse(t.Params).RootElement.EnumerateObject().ToDictionary(x => x.Name, x => (object)x.Value.Clone());
                d0["url"] = f;
                RegenMath(it, JsonSerializer.Serialize(d0));
            };
            MathSec.Children.Add(pick);
        }
        var vals = new Dictionary<string, JsonElement>();
        foreach (var p in JsonDocument.Parse(t.Params).RootElement.EnumerateObject()) vals[p.Name] = p.Value.Clone();
        void Apply(string k, object v)
        {
            var d = vals.ToDictionary(x => x.Key, x => (object)x.Value);
            d[k] = v;
            RegenMath(it, JsonSerializer.Serialize(d));
        }
        foreach (var p in def.Params)
        {
            MathSec.Children.Add(new TextBlock { Text = p.Label, FontSize = 12, Foreground = (Brush)FindResource("Sub"), Margin = new Thickness(0, 8, 0, 2), TextWrapping = TextWrapping.Wrap });
            var cur0 = vals.TryGetValue(p.K, out var cv) ? cv : p.Def;
            string k = p.K;
            if (p.T == "sel")
            {
                var cb = new ComboBox();
                foreach (var (v, l) in p.Opts) cb.Items.Add(new ComboBoxItem { Content = l, Tag = v });
                cb.SelectedIndex = Math.Max(0, p.Opts.FindIndex(o => o.V == cur0.ToString()));
                bool first = true;
                cb.SelectionChanged += (_, _) =>
                {
                    if (first) { first = false; return; }
                    var raw = (string)((ComboBoxItem)cb.SelectedItem).Tag;
                    Apply(k, double.TryParse(raw, System.Globalization.CultureInfo.InvariantCulture, out var n) && !raw.StartsWith("#") ? n : raw);
                };
                first = false;
                MathSec.Children.Add(cb);
            }
            else if (p.T == "bool")
            {
                var ck = new CheckBox { Content = "是", IsChecked = cur0.ValueKind == JsonValueKind.True };
                ck.Click += (_, _) => Apply(k, ck.IsChecked == true);
                MathSec.Children.Add(ck);
            }
            else
            {
                bool isText = p.T == "text";
                var tb = new TextBox { Text = cur0.ValueKind == JsonValueKind.String ? cur0.GetString() : cur0.ToString(), Padding = new Thickness(6, 4, 6, 4) };
                string orig = tb.Text;
                if (orig.Contains('\n')) { tb.AcceptsReturn = true; tb.TextWrapping = TextWrapping.Wrap; }
                void Commit()
                {
                    if (tb.Text == orig) return;
                    if (isText) Apply(k, tb.Text);
                    else if (double.TryParse(tb.Text, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var n)) Apply(k, Math.Clamp(n, p.Min, p.Max));
                }
                tb.LostFocus += (_, _) => Commit();
                tb.KeyDown += (_, e) => { if (e.Key == Key.Enter) Commit(); };
                MathSec.Children.Add(tb);
                if (!isText) MathSec.Children.Add(new TextBlock { Text = $"範圍 {p.Min} ～ {p.Max}", FontSize = 10.5, Foreground = (Brush)FindResource("Sub") });
            }
        }
    }
}
