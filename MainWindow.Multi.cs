using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Shapes;

namespace MacaronBoard;

/// <summary>框選多選、群組、快速出題。</summary>
public partial class MainWindow
{
    readonly List<Item> multi = new();   // 多選中的物件（兩個以上才使用）
    Point bandFrom;
    Item? bandHit;
    List<Item> bandBase = new();
    StackPanel? groupBar;

    bool IsSet(Item it) => it.Grp != null || multi.Contains(it);

    void SelectMany(IEnumerable<Item> items)
    {
        var list = items.Distinct().ToList();
        if (list.Count <= 1) { Select(list.FirstOrDefault()); return; }
        multi.Clear(); multi.AddRange(list);
        sel = list.LastOrDefault(i => !i.Locked) ?? list[^1];
        UpdateAdorner();
        UpdatePanel();
    }

    // ---------- 框選 ----------
    void StartBand(Point p, Item? hit, bool add)
    {
        bandFrom = p; bandHit = hit;
        bandBase = !add || sel == null ? new() : GroupOf(sel).ToList();
        if (!add) Select(hit);
        drag = Drag.Band;
        Page.CaptureMouse();
    }

    Rect BandRect(Point p) => new(bandFrom, p);

    void UpdateBand(Point p)
    {
        UpdateAdorner();
        if (Dist(p, bandFrom) < 4 / zoom) return;
        var r = BandRect(p);
        var box = new Rectangle { Width = r.Width, Height = r.Height, Stroke = LavBrush, StrokeThickness = 1.5 / zoom, StrokeDashArray = new DoubleCollection { 4, 3 }, Fill = new SolidColorBrush(Color.FromArgb(40, 0x8C, 0x7A, 0xD9)) };
        Canvas.SetLeft(box, r.X); Canvas.SetTop(box, r.Y);
        Adorner.Children.Add(box);
    }

    void FinishBand(Point p)
    {
        if (cur == null) return;
        if (Dist(p, bandFrom) < 4 / zoom)
        {
            // 只是點一下：Shift／Ctrl 點物件 = 加入或移出選取
            if (bandHit != null && bandBase.Count > 0)
            {
                var g = GroupOf(bandHit).ToList();
                SelectMany(bandBase.Contains(bandHit) ? bandBase.Except(g) : bandBase.Concat(g));
            }
            else if (bandHit != null) Select(bandHit);
            else UpdateAdorner();
            return;
        }
        var r = BandRect(p);
        bool Inside(Item i)
        {
            foreach (var (lx, ly) in new[] { (-1, -1), (1, -1), (1, 1), (-1, 1) })
                if (!r.Contains(ToWorld(i, lx * i.W / 2, ly * i.H / 2))) return false;
            return true;
        }
        // 整個被框住才算；鎖定的背景不選（遊戲分類區除外）；群組要整組都在框內
        var picked = cur.Items.Where(i => (!i.Locked || i.Zone != null) && (i.Grp == null ? Inside(i) : cur.Items.Where(m => m.Grp == i.Grp).All(Inside)));
        SelectMany(bandBase.Concat(picked.ToList()));
    }

    // ---------- 群組 ----------
    void GroupSelected()
    {
        if (playing || multi.Count < 2) return;
        var g = Guid.NewGuid().ToString("N")[..8];
        foreach (var i in multi) i.Grp = g;
        Select(multi.LastOrDefault(i => !i.Locked) ?? multi[^1]);
        Dirty();
    }

    void Ungroup()
    {
        if (playing || sel == null) return;
        var members = GroupOf(sel).ToList();
        if (!members.Any(i => i.Grp != null)) return;
        foreach (var i in members) i.Grp = null;
        SelectMany(members);
        Dirty();
    }

    void BuildGroupBar(bool has)
    {
        if (groupBar == null) { groupBar = new StackPanel { Margin = new Thickness(0, 0, 0, 10) }; ObjPanel.Children.Insert(0, groupBar); }
        groupBar.Children.Clear();
        if (!has) return;
        void Add(string text, Action a)
        {
            var b = new Button { Style = (Style)FindResource("Pill"), Background = (Brush)FindResource("LavSoft"), Content = text, Margin = new Thickness(0, 0, 0, 4), Padding = new Thickness(10, 6, 10, 6) };
            b.Click += (_, _) => a();
            groupBar.Children.Add(b);
        }
        if (multi.Count > 1)
        {
            groupBar.Children.Add(new TextBlock { Text = $"已選取 {multi.Count} 個物件", Style = (Style)FindResource("H"), Margin = new Thickness(0, 0, 0, 6) });
            Add("🔗 組成群組 (Ctrl+G)", GroupSelected);
            var texts = multi.Where(i => i.Kind == Kind.Shape && i.Runs.Any(r => r.Text.Length > 0)).ToList();
            if (texts.Count > 0)
            {
                groupBar.Children.Add(new TextBlock { Text = "文字對齊", Style = (Style)FindResource("H"), Margin = new Thickness(0, 4, 0, 4) });
                groupBar.Children.Add(AlignRow(texts));
            }
        }
        if (GroupOf(sel!).Any(i => i.Grp != null)) Add("✂ 拆開群組 (Ctrl+Shift+G)", Ungroup);
    }

    // ---------- 快速出題 ----------
    void ShowQuickDialog()
    {
        if (cur == null || playing) return;
        CommitEdit();
        // 題型：代號、名稱、寫法說明
        var kinds = new (string Id, string Name, string Hint)[]
        {
            ("sortgame", "🔢 排序", "一行一個，照「正確順序」寫，插入後自動打亂。\n例：1624年，荷蘭人占領臺南"),
            ("classify", "🗂 分類", "一行一類，寫成「分類名：項目、項目」。\n例：水果：蘋果、香蕉、橘子\n（項目是長句子時，分類名加冒號後，下面一行寫一個）"),
            ("matchgame", "🔗 配對", "一行一組，寫成「題目=答案」。\n例：dog=狗\n（也可以直接貼上 Word／Excel 的兩欄表格）"),
            ("text", "🔤 文字框", "一行一個文字框，不出題。")
        };
        int kind = 0;
        var hint = new TextBlock { Margin = new Thickness(0, 10, 0, 8), TextWrapping = TextWrapping.Wrap, MinHeight = 66 };
        var error = new TextBlock { Foreground = Brushes.IndianRed, VerticalAlignment = VerticalAlignment.Center, TextWrapping = TextWrapping.Wrap, MaxWidth = 380 };
        var tb = new TextBox { AcceptsReturn = true, TextWrapping = TextWrapping.NoWrap, AcceptsTab = true, FontSize = 18, Height = 220, Padding = new Thickness(8), VerticalScrollBarVisibility = ScrollBarVisibility.Auto, HorizontalScrollBarVisibility = ScrollBarVisibility.Auto };
        var win = new Window
        {
            Title = "📝 快速出題", Owner = this, Width = 560, SizeToContent = SizeToContent.Height, ResizeMode = ResizeMode.NoResize,
            WindowStartupLocation = WindowStartupLocation.CenterOwner, Background = (Brush)FindResource("Card"), FontFamily = FontFamily
        };
        var ok = new Button { Style = (Style)FindResource("Pill"), Background = (Brush)FindResource("Mint"), Content = "插入到頁面", Padding = new Thickness(18, 9, 18, 9), IsEnabled = false };
        ok.Click += (_, _) => { win.Close(); InsertQuick(tb.Text, kinds[kind].Id); };
        void Check()
        {
            var msg = QuickError(tb.Text, kinds[kind].Id);
            ok.IsEnabled = msg == null;
            error.Text = tb.Text.Trim().Length == 0 ? "" : msg ?? "";
        }
        var bar = new WrapPanel();
        for (int i = 0; i < kinds.Length; i++)
        {
            int k = i;
            var rb = new RadioButton { Content = kinds[i].Name, GroupName = "quickKind", IsChecked = i == 0, Margin = new Thickness(0, 0, 18, 0), FontSize = 16 };
            rb.Checked += (_, _) => { kind = k; hint.Text = kinds[k].Hint; Check(); };
            bar.Children.Add(rb);
        }
        hint.Text = kinds[0].Hint;
        tb.TextChanged += (_, _) => Check();
        var foot = new DockPanel { Margin = new Thickness(0, 14, 0, 0) };
        DockPanel.SetDock(ok, Dock.Right); foot.Children.Add(ok); foot.Children.Add(error);
        win.Content = new StackPanel
        {
            Margin = new Thickness(18),
            Children =
            {
                bar, hint, tb, foot
            }
        };
        win.Loaded += (_, _) => tb.Focus();
        win.PreviewKeyDown += (_, e) => { if (e.Key == Key.Escape) win.Close(); };
        win.ShowDialog();
    }

    static string[] QuickLines(string text) => text.Split('\n').Select(l => l.Trim()).Where(l => l.Length > 0).ToArray();

    /// <summary>格式不對時回傳說明；可以插入回傳 null。</summary>
    static string? QuickError(string text, string kind)
    {
        var lines = QuickLines(text);
        if (lines.Length == 0) return "請輸入內容";
        if (kind == "classify")
        {
            if (lines[0].IndexOfAny(new[] { ':', '：' }) < 1) return "第一行要寫「分類名：」";
            if (!lines.Any(l => l.IndexOfAny(new[] { ':', '：' }) < 0 || l[(l.IndexOfAny(new[] { ':', '：' }) + 1)..].Trim().Length > 0)) return "分類裡還沒有項目";
        }
        if (kind == "matchgame")
            for (int i = 0; i < lines.Length; i++)
                if (!System.Text.RegularExpressions.Regex.IsMatch(lines[i], @"^[^\t=＝:：]+[\t=＝:：]\s*\S")) return $"第 {i + 1} 行要寫成「題目=答案」";
        return null;
    }

    void InsertQuick(string text, string kind)
    {
        if (cur == null) return;
        bool textOnly = kind == "text";
        var data = string.Join("\n", QuickLines(text));
        if (data.Length == 0) return;
        var json = JsonSerializer.Serialize(new Dictionary<string, object> { ["data"] = data, ["quick"] = true, ["textonly"] = textOnly });
        var items = PlaceMath(textOnly ? "sortgame" : kind, json, 0, 0, Guid.NewGuid().ToString("N")[..8], false, out var r);
        double dx = Math.Max(10, (deck.W - r.W) / 2), dy = Math.Max(10, (deck.H - r.H) / 2);
        foreach (var it in items) { it.X += dx; it.Y += dy; if (textOnly) it.Tag = null; }
        cur.Items.AddRange(items);
        RebuildPage();
        SetTool(Tool.Select);
        SelectMany(items);
        Dirty();
    }
}
