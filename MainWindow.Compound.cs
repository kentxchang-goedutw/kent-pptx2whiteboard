using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Shapes;

namespace MacaronBoard;

/// <summary>複合圖形：拼圖格線與吸附、合併外框／挖空、尺寸標示、面積與切割線（運算在 mathtools.js）。</summary>
public partial class MainWindow
{
    bool gridOn;
    double cm = 40;                      // 1 公分 = 幾個頁面像素（一格）
    Rectangle? gridLayer;
    StackPanel? compBar;
    record SnapSet(List<Point> V, List<(Point A, Point B)> E);
    SnapSet? snapMoving, snapOthers;
    Border? cutChip;
    bool cutShown;
    readonly List<UIElement> cutLines = new();

    static bool IsCompound(Item i) => i.Tag?.StartsWith("comp|") == true;
    static bool IsDim(Item i) => i.Tag?.StartsWith("dim|") == true;
    static bool IsSolid(Item i) => !IsDim(i) && i.Kind == Kind.Shape && Math.Max(i.W, i.H) >= 10 && i.Fill?.Image == null && (i.Fill != null || (i.Stroke != null && i.StrokeW > 0));

    // ---------- 格線 ----------
    void ToggleGrid()
    {
        gridOn = !gridOn;
        UpdateGrid();
        UpdatePanel();
    }

    void UpdateGrid()
    {
        if (gridLayer == null)
        {
            gridLayer = new Rectangle { IsHitTestVisible = false, HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Top };
            Page.Children.Insert(Page.Children.IndexOf(InkLayer), gridLayer);
        }
        gridLayer.Visibility = gridOn && !playing ? Visibility.Visible : Visibility.Collapsed;
        if (!gridOn || playing) return;
        gridLayer.Width = deck.W; gridLayer.Height = deck.H;
        var lines = new GeometryGroup();
        lines.Children.Add(new LineGeometry(new Point(0, 0), new Point(cm, 0)));
        lines.Children.Add(new LineGeometry(new Point(0, 0), new Point(0, cm)));
        gridLayer.Fill = new DrawingBrush(new GeometryDrawing(null, new Pen(new SolidColorBrush(Color.FromArgb(0x70, 0x6F, 0x8F, 0xC9)), 1), lines))
        {
            TileMode = TileMode.Tile, Viewport = new Rect(0, 0, cm, cm), ViewportUnits = BrushMappingMode.Absolute,
            Viewbox = new Rect(0, 0, cm, cm), ViewboxUnits = BrushMappingMode.Absolute
        };
    }

    // ---------- 吸附 ----------
    bool Snapping => gridOn && !playing && !Keyboard.Modifiers.HasFlag(ModifierKeys.Alt);

    static SnapSet SnapPoints(IEnumerable<Item> items)
    {
        var r = MathTools.Comp("snap", items.ToList());
        static Point Pt(JsonElement a, int i) => new(a[i].GetDouble(), a[i + 1].GetDouble());
        return new SnapSet(r.GetProperty("v").EnumerateArray().Select(a => Pt(a, 0)).ToList(), r.GetProperty("e").EnumerateArray().Select(a => (Pt(a, 0), Pt(a, 2))).ToList());
    }

    double ToGrid(double v) => Math.Round(v / cm) * cm;

    void PrepareSnap(List<Item> moving)
    {
        snapMoving = snapOthers = null;
        if (!gridOn || cur == null) return;
        snapMoving = SnapPoints(moving);
        snapOthers = SnapPoints(cur.Items.Except(moving));
    }

    /// <summary>移動中的修正：先吸附頂點，其次貼邊，最後對齊格線。</summary>
    Vector SnapDelta(Vector d)
    {
        if (!Snapping || snapMoving == null || snapOthers == null || snapMoving.V.Count == 0) return d;
        double best = 10 / zoom;
        Vector? fix = null;
        foreach (var v in snapMoving.V)
            foreach (var t in snapOthers.V)
                if ((t - (v + d)).Length is var l && l < best) { best = l; fix = t - (v + d); }
        if (fix == null)
        {
            best = 8 / zoom;
            foreach (var v in snapMoving.V)
                foreach (var (a, b) in snapOthers.E)
                {
                    var p = v + d; var ab = b - a;
                    double k = ab.LengthSquared < 1e-6 ? 0 : Math.Clamp(Vector.Multiply(p - a, ab) / ab.LengthSquared, 0, 1);
                    var q = a + ab * k;
                    if ((q - p).Length is var l && l < best) { best = l; fix = q - p; }
                }
        }
        if (fix is { } f) return d + f;
        double x = snapMoving.V.Min(v => v.X) + d.X, y = snapMoving.V.Max(v => v.Y) + d.Y;   // 左下角對齊（底邊落在格線上）
        return new Vector(d.X + ToGrid(x) - x, d.Y + ToGrid(y) - y);
    }

    /// <summary>建立、縮放時的游標位置。</summary>
    Point SnapPoint(Point p)
    {
        if (!Snapping) return p;
        if (snapOthers != null)
            foreach (var t in snapOthers.V)
                if ((t - p).Length < 9 / zoom) return t;
        return new Point(ToGrid(p.X), ToGrid(p.Y));
    }

    /// <summary>格線模式縮放群組：讓圖形本身（不是含頂點字母的外框）變成整數格。回傳外框應有的位置。</summary>
    bool GridGroupBox(Point p, ref double l, ref double r, ref double t, ref double b)
    {
        if (!Snapping || snapMoving == null || snapMoving.V.Count == 0) return false;
        double x0 = snapMoving.V.Min(v => v.X), x1 = snapMoving.V.Max(v => v.X), y0 = snapMoving.V.Min(v => v.Y), y1 = snapMoving.V.Max(v => v.Y);
        if (x1 - x0 < 1 || y1 - y0 < 1) return false;
        double ow = gbx1 - gbx0, oh = gby1 - gby0;
        double nx0 = ToGrid(x0), nx1 = ToGrid(x1), ny0 = ToGrid(y0), ny1 = ToGrid(y1);
        if (hx == 1) nx1 = Math.Max(nx0 + cm, ToGrid(p.X - (gbx1 - x1))); else if (hx == -1) nx0 = Math.Min(nx1 - cm, ToGrid(p.X + (x0 - gbx0)));
        if (hy == 1) ny1 = Math.Max(ny0 + cm, ToGrid(p.Y - (gby1 - y1))); else if (hy == -1) ny0 = Math.Min(ny1 - cm, ToGrid(p.Y + (y0 - gby0)));
        double kx = hx != 0 ? (nx1 - nx0) / (x1 - x0) : 1, ky = hy != 0 ? (ny1 - ny0) / (y1 - y0) : 1;
        if (hx != 0 && hy != 0 && Keyboard.Modifiers == ModifierKeys.Shift) ky = kx = Math.Max(kx, ky);
        double gl = hx == 0 ? x0 : hx == 1 ? nx0 : nx1 - (x1 - x0) * kx, gt = hy == 0 ? y0 : hy == 1 ? ny0 : ny1 - (y1 - y0) * ky;
        l = gl - (x0 - gbx0) * kx; r = l + ow * kx; t = gt - (y0 - gby0) * ky; b = t + oh * ky;
        return true;
    }

    // ---------- 合併與還原 ----------
    void Compound(string op)
    {
        if (cur == null || sel == null || playing) return;
        CommitEdit();
        var chosen = GroupOf(sel).OrderBy(cur.Items.IndexOf).ToList();
        var r = MathTools.Comp("build", chosen, op, cm);
        if (r.TryGetProperty("error", out var err)) { MessageBox.Show(this, err.GetString(), "簡報白板化工具"); return; }
        var made = MathTools.Items(r.GetProperty("items"));
        var remove = r.GetProperty("remove").EnumerateArray().Select(i => chosen[i.GetInt32()]).ToList();
        int at = remove.Min(cur.Items.IndexOf);
        foreach (var i in remove) cur.Items.Remove(i);
        cur.Items.Insert(Math.Min(at, cur.Items.Count), made[0]);
        cur.Items.AddRange(made.Skip(1));
        RebuildPage();
        Select(made[0]);
        Dirty();
        if (r.GetProperty("note").ValueKind == JsonValueKind.String) MessageBox.Show(this, r.GetProperty("note").GetString(), "簡報白板化工具");
    }

    void RemoveDims(Item comp)
    {
        var inst = comp.Tag!;
        using var doc = JsonDocument.Parse(inst[5..]);
        var tag = "dim|" + doc.RootElement.GetProperty("inst").GetString();
        cur!.Items.RemoveAll(i => i.Tag == tag && i.Grp == comp.Grp);
    }

    void ResetDims(Item comp, bool add)
    {
        if (cur == null) return;
        RemoveDims(comp);
        if (add) cur.Items.AddRange(MathTools.Items(MathTools.Comp("dims", comp)));
        RebuildPage();
        Select(comp);
        Dirty();
    }

    void Restore(Item comp)
    {
        if (cur == null) return;
        var parts = MathTools.Items(MathTools.Comp("parts", comp));
        RemoveDims(comp);
        int at = cur.Items.IndexOf(comp);
        cur.Items.RemoveAt(at);
        cur.Items.InsertRange(at, parts);
        RebuildPage();
        SelectMany(parts);
        Dirty();
    }

    /// <summary>雙擊三角形或複合圖形的頂點 → 畫高；三角形同一頂點再雙擊一次則收起。</summary>
    bool AddHeight(Point p)
    {
        if (cur == null || playing) return false;
        foreach (var c in cur.Items.Where(i => i.Kind == Kind.Shape && !IsDim(i)).Reverse().ToList())
        {
            var add = MathTools.Items(MathTools.Comp("height", c, p.X, p.Y, 14 / zoom, cm));
            if (add.Count == 0) continue;
            var tag = add[0].Tag!;
            var shown = tag.StartsWith("dim|h:") && c.Grp != null ? cur.Items.Where(i => i.Grp == c.Grp && i.Tag == tag).ToList() : new();
            if (shown.Count > 0) cur.Items.RemoveAll(shown.Contains);
            else
            {
                c.Grp ??= Guid.NewGuid().ToString("N")[..8];
                foreach (var a in add) a.Grp = c.Grp;
                cur.Items.AddRange(add);
            }
            RebuildPage();
            Select(c);
            Dirty();
            return true;
        }
        return false;
    }

    // ---------- 自由三角形、梯形、四邊形：拖頂點 ----------
    int vertex;

    Item? FreeShape() => sel == null ? null : GroupOf(sel).FirstOrDefault(i => !i.Locked && MathTools.Parse(i.Tag) is { Id: "freetri" or "freetrap" or "freequad" });

    List<Point> Vertices(Item it)
    {
        var v = MathTools.Comp("corners", it);
        return v.ValueKind != System.Text.Json.JsonValueKind.Array ? new() : v.EnumerateArray().Select(q => new Point(q[0].GetDouble(), q[1].GetDouble())).ToList();
    }

    void DragVertex(Point p)
    {
        if (cur == null || FreeShape() is not { } t) return;
        var mates = cur.Items.Where(i => i != t && IsDim(i) && i.Grp == t.Grp).ToList();
        var r = MathTools.Comp("reshape", t, vertex, p.X, p.Y, mates, cm);
        if (r.ValueKind != System.Text.Json.JsonValueKind.Object) return;
        var o = r.GetProperty("item");
        t.X = o.GetProperty("X").GetDouble(); t.Y = o.GetProperty("Y").GetDouble();
        t.W = o.GetProperty("W").GetDouble(); t.H = o.GetProperty("H").GetDouble();
        t.PathData = o.GetProperty("PathData").GetString();
        t.Rot = 0; t.FlipH = t.FlipV = false;
        var add = MathTools.Items(r.GetProperty("add"));
        cur.Items.RemoveAll(i => mates.Contains(i) && i.Tag!.StartsWith("dim|h:"));
        cur.Items.AddRange(add);
        if (sel != null && !cur.Items.Contains(sel)) sel = t;
        RebuildPage();
        UpdateAdorner();
    }

    // ---------- 右側面板 ----------
    void BuildCompoundBar(bool has)
    {
        if (compBar == null)
        {
            compBar = new StackPanel { Margin = new Thickness(0, 0, 0, 12) };
            var parent = (Panel)ObjPanel.Parent;
            parent.Children.Insert(0, compBar);
        }
        compBar.Children.Clear();
        if (playing) return;
        void Title(string t) => compBar.Children.Add(new TextBlock { Text = t, Style = (Style)FindResource("H"), Margin = new Thickness(0, 0, 0, 6), TextWrapping = TextWrapping.Wrap });
        void Note(string t) => compBar.Children.Add(new TextBlock { Text = t, Foreground = (Brush)FindResource("Sub"), FontSize = 12, Margin = new Thickness(0, 0, 0, 6), TextWrapping = TextWrapping.Wrap });
        void Add(string text, Action a, string brush = "LavSoft")
        {
            var b = new Button { Style = (Style)FindResource("Pill"), Background = (Brush)FindResource(brush), Content = text, Margin = new Thickness(0, 0, 0, 4), Padding = new Thickness(10, 6, 10, 6) };
            b.Click += (_, _) => a();
            compBar.Children.Add(b);
        }
        if (gridOn)
        {
            Title("▦ 拼圖格線：1 格＝1 公分");
            var row = new WrapPanel { Margin = new Thickness(0, 0, 0, 4) };
            foreach (var (name, size) in new[] { ("小格", 30.0), ("中格", 40.0), ("大格", 60.0) })
            {
                var rb = new RadioButton { Content = name, GroupName = "gridSize", IsChecked = cm == size, Margin = new Thickness(0, 0, 10, 0) };
                rb.Checked += (_, _) => { cm = size; UpdateGrid(); };
                row.Children.Add(rb);
            }
            compBar.Children.Add(row);
            Note("拖曳時自動貼齊格線與其他圖形（按住 Alt 暫停）。");
        }
        if (!has || cur == null || sel == null) return;
        var group = GroupOf(sel).ToList();
        var comps = group.Where(IsCompound).ToList();
        var solids = group.Count(IsSolid);
        if (solids >= 2)
        {
            Title("🧩 複合圖形");
            Add("➕ 合併外框", () => Compound("union"), "Mint");
            Add("➖ 挖掉（大圖形扣掉其他）", () => Compound("cut"), "Lemon");
        }
        else if (solids == 1 && comps.Count == 0 && gridOn) { Title("🧩 複合圖形"); Add("📏 加上尺寸與面積", () => Compound("union"), "Mint"); }
        if (comps.Count != 1) return;
        var c = comps[0];
        var m = MathTools.Comp("measure", c);
        if (m.ValueKind != JsonValueKind.Object) return;
        var approx = m.GetProperty("approx").GetBoolean() ? "約 " : "";
        Title($"📐 面積 {approx}{m.GetProperty("area").GetDouble()} 平方公分\n〰 周長 {approx}{m.GetProperty("peri").GetDouble()} 公分");
        Note("π 取 3.14；只有老師看得到。");
        Add("📏 重新標尺寸", () => ResetDims(c, true));
        Add("🚫 移除全部尺寸", () => ResetDims(c, false));
        Add("↩ 拆開還原成原本圖形", () => Restore(c));
        Note("雙擊頂點可畫高。單一標示按右鍵可刪除，雙擊數字可改成「？」。播放時可按「顯示切割線」。");
    }

    // ---------- 播放：解題切割線 ----------
    void ClearCuts()
    {
        foreach (var l in cutLines) LinkLayer.Children.Remove(l);
        cutLines.Clear();
        cutShown = false;
        if (cutChip != null) ((TextBlock)cutChip.Child).Text = "✂ 顯示切割線";
    }

    void UpdateCutChip()
    {
        ClearCuts();
        if (cutChip != null) LinkLayer.Children.Remove(cutChip);
        if (!playing || cur == null || !cur.Items.Any(IsCompound)) return;
        if (cutChip == null)
        {
            cutChip = new Border
            {
                Background = Visuals.Solid("#FF8C7AD9"), CornerRadius = new CornerRadius(20), Padding = new Thickness(18, 8, 18, 9), Cursor = Cursors.Hand,
                Child = new TextBlock { Text = "✂ 顯示切割線", Foreground = Brushes.White, FontSize = 20, FontWeight = FontWeights.Bold }
            };
            cutChip.MouseLeftButtonDown += (_, e) => e.Handled = true;
            cutChip.MouseLeftButtonUp += (_, e) => { e.Handled = true; ToggleCuts(); };
        }
        Canvas.SetLeft(cutChip, deck.W - 390); Canvas.SetTop(cutChip, deck.H - 64);
        LinkLayer.Children.Add(cutChip);
    }

    void ToggleCuts()
    {
        if (cur == null) return;
        if (cutShown) { ClearCuts(); return; }
        foreach (var c in cur.Items.Where(IsCompound))
            foreach (var it in MathTools.Items(MathTools.Comp("cuts", c)))
            {
                var h = Visuals.Build(it);
                h.IsHitTestVisible = false;
                cutLines.Add(h);
                LinkLayer.Children.Add(h);
            }
        cutShown = true;
        ((TextBlock)cutChip!.Child).Text = "✂ 隱藏切割線";
    }
}
