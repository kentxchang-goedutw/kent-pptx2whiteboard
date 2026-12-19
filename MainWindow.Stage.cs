using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Shapes;

namespace MacaronBoard;

public partial class MainWindow
{
    enum Drag { None, Move, Resize, Rotate, Create, Ink, Erase, Band, Vertex }

    readonly Canvas itemLayer = new() { IsHitTestVisible = false };
    readonly Dictionary<Item, Grid> hosts = new();
    Item? sel;
    Tool tool = Tool.Select;
    bool playing;
    double zoom = 1, userZoom = 1;
    List<(Item It, double X, double Y, double W, double H)> grpStart = new();
    bool grpResize;
    Item? clickItem; Point clickPt;
    double[] grpRot0 = Array.Empty<double>();
    double gcx, gcy;
    double gbx0, gby0, gbx1, gby1;

    Drag drag;
    Point downPt;
    Item? dragItem;
    double sx, sy, sw, sh, srot;
    int hx, hy;
    readonly List<Point> inkPts = new();
    Polyline? inkLine;
    string inkColor = "";
    double inkWidth;

    TextBox? editBox;
    Item? editItem;
    string editOrig = "";

    Dictionary<Item, (double X, double Y)> snap = new();
    WindowState prevState;

    static readonly Brush LavBrush = Visuals.Solid("#FFA99BE3");

    // ================= 頁面繪製 =================
    void ShowSlide(int i)
    {
        if (i < 0 || i >= deck.Slides.Count) return;
        CommitEdit();
        cur = deck.Slides[i];
        sel = null;
        multi.Clear();
        suppressList = true;
        SlideList.SelectedIndex = i;
        SlideList.ScrollIntoView(SlideList.SelectedItem);
        suppressList = false;
        RebuildPage();
        UpdatePanel();
        if (playLabel != null) playLabel.Text = $"{i + 1} / {deck.Slides.Count}";
    }

    void RebuildPage()
    {
        if (cur == null) return;
        CommitEdit();
        PageContent.Children.Clear();
        InkLayer.Children.Clear();
        hosts.Clear();
        itemLayer.Children.Clear();
        PageContent.Children.Add(Visuals.BuildBackground(cur, deck.W, deck.H));
        foreach (var it in cur.Items)
        {
            var h = Visuals.Build(it);
            hosts[it] = h;
            itemLayer.Children.Add(h);
        }
        PageContent.Children.Add(itemLayer);
        UpdateAdorner();
        OnPageRebuilt();
    }

    void Refresh(Item it)
    {
        if (!hosts.TryGetValue(it, out var old)) return;
        int idx = itemLayer.Children.IndexOf(old);
        var nh = Visuals.Build(it);
        if (drag == Drag.Move && ReferenceEquals(dragItem, it) && playing) nh.Effect = DragShadow();
        itemLayer.Children.RemoveAt(idx);
        itemLayer.Children.Insert(idx, nh);
        hosts[it] = nh;
    }

    static DropShadowEffect DragShadow() => new() { BlurRadius = 18, ShadowDepth = 6, Opacity = 0.35, Color = Color.FromRgb(0x5B, 0x4A, 0x9A) };

    void Stage_SizeChanged(object s, SizeChangedEventArgs e) => UpdateZoom();

    void UpdateZoom()
    {
        double m = playing ? 0 : 36;
        double w = StageGrid.ActualWidth - m, h = StageGrid.ActualHeight - m;
        if (w <= 0 || h <= 0) return;
        if (playing) userZoom = 1;
        PageWrap.Margin = new Thickness(playing ? 0 : 18);
        PageScroll.HorizontalScrollBarVisibility = PageScroll.VerticalScrollBarVisibility = playing ? ScrollBarVisibility.Disabled : ScrollBarVisibility.Auto;
        ZoomBar.Visibility = playing ? Visibility.Collapsed : Visibility.Visible;
        ZoomText.Text = Math.Round(userZoom * 100) + "%";
        zoom = Math.Max(0.05, Math.Min(w / deck.W, h / deck.H)) * userZoom;
        PageWrap.LayoutTransform = new ScaleTransform(zoom, zoom);
        UpdateAdorner();
    }

    void SetUserZoom(double z)
    {
        z = Math.Clamp(z, 0.25, 6);
        double cx = PageScroll.ExtentWidth > 0 ? (PageScroll.HorizontalOffset + PageScroll.ViewportWidth / 2) / PageScroll.ExtentWidth : 0.5;
        double cy = PageScroll.ExtentHeight > 0 ? (PageScroll.VerticalOffset + PageScroll.ViewportHeight / 2) / PageScroll.ExtentHeight : 0.5;
        userZoom = z;
        UpdateZoom();
        PageScroll.UpdateLayout();
        PageScroll.ScrollToHorizontalOffset(Math.Max(0, cx * PageScroll.ExtentWidth - PageScroll.ViewportWidth / 2));
        PageScroll.ScrollToVerticalOffset(Math.Max(0, cy * PageScroll.ExtentHeight - PageScroll.ViewportHeight / 2));
    }

    void ZoomIn_Click(object s, RoutedEventArgs e) => SetUserZoom(userZoom * 1.2);
    void ZoomOut_Click(object s, RoutedEventArgs e) => SetUserZoom(userZoom / 1.2);
    void ZoomFit_Click(object s, RoutedEventArgs e) => SetUserZoom(1);

    void PageScroll_Wheel(object s, MouseWheelEventArgs e)
    {
        if (playing || !Keyboard.Modifiers.HasFlag(ModifierKeys.Control)) return;
        SetUserZoom(userZoom * (e.Delta > 0 ? 1.1 : 1 / 1.1));
        e.Handled = true;
    }

    // ================= 右鍵選單：複製／鎖定／刪除 =================
    void Page_Right(object s, MouseButtonEventArgs e)
    {
        if (cur == null || drag != Drag.None || editBox != null) return;
        var hit = HitTest(e.GetPosition(Page));
        if (hit == null) return;
        if (!multi.Contains(hit)) Select(hit);
        MenuItem Mk(string text, Action act) { var mi = new MenuItem { Header = text }; mi.Click += (_, _) => act(); return mi; }
        var m = new ContextMenu { PlacementTarget = Page };
        if (!playing) m.Items.Add(Mk("⧉ 複製物件", DuplicateSelected));
        m.Items.Add(Mk("🖼 下載 PNG 去背圖", DownloadPng));
        m.Items.Add(Mk(hit.Locked ? "🔓 解除鎖定" : "🔒 鎖定（不可移動）", () => { foreach (var i in GroupOf(hit)) i.Locked = !hit.Locked; UpdateAdorner(); Dirty(); }));
        if (!playing && multi.Count > 1) m.Items.Add(Mk("🔗 組成群組 (Ctrl+G)", GroupSelected));
        if (!playing && IsDim(hit)) m.Items.Add(Mk("🗑 刪除這個標示", () => { cur.Items.Remove(hit); RebuildPage(); Select(null); Dirty(); }));
        if (GroupOf(hit).Any(i => i.Grp != null)) m.Items.Add(Mk(hit.Grp != null && multi.Count == 0 ? "✂ 拆開成單筆物件" : "✂ 拆開群組", Ungroup));
        if (!playing) { m.Items.Add(new Separator()); m.Items.Add(Mk("🗑 刪除", DeleteSelected)); }
        m.IsOpen = true;
        e.Handled = true;
    }

    IEnumerable<Item> GroupOf(Item it) => multi.Contains(it) ? multi.Where(cur!.Items.Contains).ToList() : it.Grp == null ? new[] { it } : cur!.Items.Where(i => i.Grp == it.Grp).ToList();

    void DuplicateSelected()
    {
        if (sel == null || cur == null) return;
        CommitEdit();
        var src = GroupOf(sel).ToList();
        var map = new Dictionary<string, string>();   // 舊的群組／工具代號 → 新代號
        string Map(string k) => map.TryGetValue(k, out var v) ? v : map[k] = Guid.NewGuid().ToString("N")[..8];
        var copies = new List<Item>();
        Item? last = null;
        foreach (var i in src)
        {
            var c = i.Clone(); c.X += 24; c.Y += 24; c.Grp = i.Grp == null ? null : Map(i.Grp); c.Locked = i.Zone != null;
            if (MathTools.Parse(c.Tag) is { } t) c.Tag = MathTools.WithInst(c.Tag, Map(t.Inst));
            copies.Add(c);
            cur.Items.Add(c);
            var h = Visuals.Build(c); hosts[c] = h; itemLayer.Children.Add(h);
            if (ReferenceEquals(i, sel)) last = c;
        }
        if (multi.Count > 1) SelectMany(copies); else Select(last);
        Dirty();
    }

    // ================= 選取與外框 =================
    void Select(Item? it)
    {
        multi.Clear();
        sel = it;
        UpdateAdorner();
        UpdatePanel();
    }

    void DeleteSelected()
    {
        if (sel == null || cur == null) return;
        CommitEdit();
        foreach (var m in GroupOf(sel).ToList())
        {
            cur.Items.Remove(m);
            if (hosts.Remove(m, out var h)) itemLayer.Children.Remove(h);
        }
        Select(null);
        Dirty();
    }

    static Point ToWorld(Item it, double lx, double ly)
    {
        double a = it.Rot * Math.PI / 180, cx = it.X + it.W / 2, cy = it.Y + it.H / 2;
        return new Point(cx + lx * Math.Cos(a) - ly * Math.Sin(a), cy + lx * Math.Sin(a) + ly * Math.Cos(a));
    }

    static double Dist(Point a, Point b) => Math.Sqrt((a.X - b.X) * (a.X - b.X) + (a.Y - b.Y) * (a.Y - b.Y));

    void UpdateAdorner()
    {
        Adorner.Children.Clear();
        if (playing || sel == null || tool != Tool.Select || editBox != null || cur?.Items.Contains(sel) != true) return;
        var it = sel;
        double z = zoom;
        if (FreeShape() is { } tri)
        {
            double d = 14 / z;
            foreach (var v in Vertices(tri))
            {
                var dot = new Ellipse { Width = d, Height = d, Fill = Brushes.White, Stroke = LavBrush, StrokeThickness = 3 / z };
                Canvas.SetLeft(dot, v.X - d / 2); Canvas.SetTop(dot, v.Y - d / 2);
                Adorner.Children.Add(dot);
            }
            return;
        }
        if (multi.Contains(it))
            foreach (var m in multi)
            {
                var o = new Rectangle { Width = m.W, Height = m.H, Stroke = LavBrush, StrokeThickness = 1 / z, RenderTransformOrigin = new Point(0.5, 0.5), RenderTransform = new RotateTransform(m.Rot) };
                Canvas.SetLeft(o, m.X); Canvas.SetTop(o, m.Y);
                Adorner.Children.Add(o);
            }
        if (IsSet(it) || it.Locked)
        {
            var (gx0, gy0, gx1, gy1) = GroupBox(it);
            var box = new Rectangle { Width = gx1 - gx0, Height = gy1 - gy0, Stroke = it.Locked ? Brushes.IndianRed : LavBrush, StrokeThickness = 2 / z, StrokeDashArray = new DoubleCollection { 4, 3 } };
            Canvas.SetLeft(box, gx0); Canvas.SetTop(box, gy0);
            Adorner.Children.Add(box);
            if (it.Locked)
            {
                var tag = new TextBlock { Text = "🔒", FontSize = 18 / z };
                Canvas.SetLeft(tag, gx0 + 4 / z); Canvas.SetTop(tag, gy0 + 2 / z);
                Adorner.Children.Add(tag);
            }
            else
            {
                double ghs = 10 / z;
                Adorner.Children.Add(new Line { X1 = (gx0 + gx1) / 2, Y1 = gy0, X2 = (gx0 + gx1) / 2, Y2 = gy0 - 28 / z, Stroke = LavBrush, StrokeThickness = 2 / z });
                double grs = 13 / z;
                var grot = new Ellipse { Width = grs, Height = grs, Fill = LavBrush, Stroke = Brushes.White, StrokeThickness = 1.5 / z };
                Canvas.SetLeft(grot, (gx0 + gx1) / 2 - grs / 2); Canvas.SetTop(grot, gy0 - 28 / z - grs / 2);
                Adorner.Children.Add(grot);
                if (GroupOf(it).Any(m => Math.Abs(m.Rot) > 0.01)) return;
                for (int ix = -1; ix <= 1; ix++)
                    for (int iy = -1; iy <= 1; iy++)
                    {
                        if (ix == 0 && iy == 0) continue;
                        var hr = new Rectangle { Width = ghs, Height = ghs, Fill = Brushes.White, Stroke = LavBrush, StrokeThickness = 2 / z, RadiusX = 2 / z, RadiusY = 2 / z };
                        Canvas.SetLeft(hr, gx0 + (ix + 1) / 2.0 * (gx1 - gx0) - ghs / 2);
                        Canvas.SetTop(hr, gy0 + (iy + 1) / 2.0 * (gy1 - gy0) - ghs / 2);
                        Adorner.Children.Add(hr);
                    }
            }
            return;
        }
        var outline = new Rectangle
        {
            Width = it.W, Height = it.H, Stroke = LavBrush, StrokeThickness = 2 / z,
            StrokeDashArray = new DoubleCollection { 4, 3 },
            RenderTransformOrigin = new Point(0.5, 0.5), RenderTransform = new RotateTransform(it.Rot)
        };
        Canvas.SetLeft(outline, it.X);
        Canvas.SetTop(outline, it.Y);
        Adorner.Children.Add(outline);
        if (!string.IsNullOrWhiteSpace(it.Link))
        {
            var lb = new TextBlock { Text = "🔗", FontSize = 16 / z };
            var lc = ToWorld(it, it.W / 2, -it.H / 2);
            Canvas.SetLeft(lb, lc.X + 2 / z); Canvas.SetTop(lb, lc.Y - 22 / z);
            Adorner.Children.Add(lb);
        }

        var topMid = ToWorld(it, 0, -it.H / 2);
        var rotPos = ToWorld(it, 0, -it.H / 2 - 28 / z);
        Adorner.Children.Add(new Line { X1 = topMid.X, Y1 = topMid.Y, X2 = rotPos.X, Y2 = rotPos.Y, Stroke = LavBrush, StrokeThickness = 2 / z });
        double rs = 13 / z;
        var rot = new Ellipse { Width = rs, Height = rs, Fill = LavBrush, Stroke = Brushes.White, StrokeThickness = 1.5 / z };
        Canvas.SetLeft(rot, rotPos.X - rs / 2);
        Canvas.SetTop(rot, rotPos.Y - rs / 2);
        Adorner.Children.Add(rot);

        double hs = 10 / z;
        for (int ix = -1; ix <= 1; ix++)
            for (int iy = -1; iy <= 1; iy++)
            {
                if (ix == 0 && iy == 0) continue;
                var p = ToWorld(it, ix * it.W / 2, iy * it.H / 2);
                var r = new Rectangle { Width = hs, Height = hs, Fill = Brushes.White, Stroke = LavBrush, StrokeThickness = 2 / z, RadiusX = 2 / z, RadiusY = 2 / z };
                Canvas.SetLeft(r, p.X - hs / 2);
                Canvas.SetTop(r, p.Y - hs / 2);
                Adorner.Children.Add(r);
            }
    }

    (int, int)? HandleAt(Point p)
    {
        if (sel == null || sel.Locked || FreeShape() != null) return null;
        double r = 9 / zoom;
        if (IsSet(sel))
        {
            var (a0, b0, a1, b1) = GroupBox(sel);
            if (Dist(p, new Point((a0 + a1) / 2, b0 - 28 / zoom)) <= r + 2 / zoom) return (2, 2);
            if (GroupOf(sel).Any(m => Math.Abs(m.Rot) > 0.01)) return null;
            for (int ix = -1; ix <= 1; ix++)
                for (int iy = -1; iy <= 1; iy++)
                {
                    if (ix == 0 && iy == 0) continue;
                    if (Dist(p, new Point(a0 + (ix + 1) / 2.0 * (a1 - a0), b0 + (iy + 1) / 2.0 * (b1 - b0))) <= r) return (ix, iy);
                }
            return null;
        }
        if (Dist(p, ToWorld(sel, 0, -sel.H / 2 - 28 / zoom)) <= r + 2 / zoom) return (2, 2);
        for (int ix = -1; ix <= 1; ix++)
            for (int iy = -1; iy <= 1; iy++)
            {
                if (ix == 0 && iy == 0) continue;
                if (Dist(p, ToWorld(sel, ix * sel.W / 2, iy * sel.H / 2)) <= r) return (ix, iy);
            }
        return null;
    }

    Item? HitTest(Point p)
    {
        if (cur == null) return null;
        // 編輯時優先點到一般物件（遮罩蓋在上面也不擋）；播放時依上下順序，遮罩可直接拖
        if (!playing)
            for (int i = cur.Items.Count - 1; i >= 0; i--)
                if (cur.Items[i].Kind != Kind.Mask && cur.Items[i].Hit(p)) return cur.Items[i];
        for (int i = cur.Items.Count - 1; i >= 0; i--)
            if (!(playing && coverHidden.Contains(cur.Items[i])) && cur.Items[i].Hit(p)) return cur.Items[i];
        return null;
    }

    // ================= 滑鼠 =================
    void Page_Down(object s, MouseButtonEventArgs e)
    {
        if (cur == null) return;
        if (editBox != null)
        {
            if (IsInside(e.OriginalSource as DependencyObject, editBox)) return;
            CommitEdit();
        }
        Page.Focus();
        var p = e.GetPosition(Page);
        downPt = p;
        switch (tool)
        {
            case Tool.Pen: case Tool.Highlighter: StartInk(p); break;
            case Tool.Eraser: drag = Drag.Erase; Page.CaptureMouse(); lastErase = p; EraseAt(p); break;
            case Tool.Text: if (!playing) AddTextBox(p); break;
            case Tool.Rect: case Tool.Ellipse: case Tool.Line: case Tool.Arrow: if (!playing) StartCreate(p); break;
            default: SelectDown(p, e.ClickCount); break;
        }
    }

    static bool IsInside(DependencyObject? d, DependencyObject box)
    {
        while (d != null)
        {
            if (ReferenceEquals(d, box)) return true;
            d = d is Visual or System.Windows.Media.Media3D.Visual3D ? VisualTreeHelper.GetParent(d) : LogicalTreeHelper.GetParent(d);
        }
        return false;
    }

    void SelectDown(Point p, int clicks)
    {
        if (clicks == 2 && AddHeight(p)) return;
        if (!playing && FreeShape() is { } tri && Vertices(tri).FindIndex(v => Dist(v, p) <= 11 / zoom) is >= 0 and var vi)
        {
            (vertex, dragItem, drag) = (vi, tri, Drag.Vertex);
            snapOthers = gridOn ? SnapPoints(cur!.Items.Except(GroupOf(tri))) : null;
            snapMoving = null;
            Page.CaptureMouse();
            return;
        }
        if (!playing && sel != null && HandleAt(p) is { } h)
        {
            dragItem = sel;
            (sx, sy, sw, sh, srot) = (sel.X, sel.Y, sel.W, sel.H, sel.Rot);
            grpResize = IsSet(sel);
            if (grpResize)
            {
                grpStart = GroupOf(sel).Select(i => (i, i.X, i.Y, i.W, i.H)).ToList();
                grpRot0 = grpStart.Select(g => g.It.Rot).ToArray();
                (gbx0, gby0, gbx1, gby1) = GroupBox(sel);
                (gcx, gcy) = ((gbx0 + gbx1) / 2, (gby0 + gby1) / 2);
            }
            (hx, hy) = h;
            drag = h == (2, 2) ? Drag.Rotate : Drag.Resize;
            snapOthers = gridOn ? SnapPoints(cur!.Items.Except(GroupOf(sel))) : null;
            snapMoving = gridOn ? SnapPoints(GroupOf(sel)) : null;
            Page.CaptureMouse();
            return;
        }
        var hit = HitTest(p);
        if (!playing)
        {
            bool shift = Keyboard.Modifiers.HasFlag(ModifierKeys.Shift), ctrl = Keyboard.Modifiers.HasFlag(ModifierKeys.Control);
            // 空白處、按住 Shift／Ctrl、或鎖定物件（背景）上拖曳 → 框選
            if (hit == null || shift || ctrl || (hit.Locked && !multi.Contains(hit)))
            {
                StartBand(p, hit, shift || ctrl);
                return;
            }
            if (!multi.Contains(hit)) Select(hit);
            if (clicks >= 2 && CanText(hit)) { Select(hit); BeginEdit(hit); return; }
        }
        if (hit == null) return;
        clickItem = playing ? hit : null; clickPt = p;
        if (playing) ShowLinkChip(hit);
        if (hit.Locked) return;
        dragItem = hit;
        (sx, sy) = (hit.X, hit.Y);
        grpStart = GroupOf(hit).Select(i => (i, i.X, i.Y, i.W, i.H)).ToList();
        drag = Drag.Move;
        if (!playing) PrepareSnap(grpStart.Select(g => g.It).ToList());
        Page.CaptureMouse();
        if (playing && hosts.TryGetValue(hit, out var host)) host.Effect = DragShadow();
    }

    void Page_Move(object s, MouseEventArgs e)
    {
        if (tool == Tool.Eraser) UpdateEraserRing(e.GetPosition(Page));
        if (drag == Drag.None) return;
        var p = e.GetPosition(Page);
        switch (drag)
        {
            case Drag.Move:
                var delta = p - downPt;
                if (!playing && delta.Length > 3 / zoom) delta = SnapDelta(delta);
                else if (playing && cutShown && delta.Length > 3) ClearCuts();
                foreach (var (gi, gx, gy, _, _) in grpStart)
                {
                    gi.X = gx + delta.X;
                    gi.Y = gy + delta.Y;
                    if (hosts.TryGetValue(gi, out var host)) { Canvas.SetLeft(host, gi.X); Canvas.SetTop(host, gi.Y); }
                }
                if (playing && linkItem != null) { PositionLinkChip(); linkTimer?.Stop(); linkTimer?.Start(); }
                UpdateAdorner();
                break;
            case Drag.Resize: DoResize(grpResize && snapMoving?.V.Count > 0 ? p : SnapPoint(p)); break;
            case Drag.Rotate: DoRotate(p); break;
            case Drag.Vertex: if ((p - downPt).Length > 3 / zoom) DragVertex(SnapPoint(p)); break;
            case Drag.Create: UpdateCreate(SnapPoint(p)); break;
            case Drag.Ink:
                if (Dist(p, inkPts[^1]) >= 1.5) { inkPts.Add(p); inkLine!.Points.Add(p); }
                break;
            case Drag.Erase: EraseStroke(lastErase, p); lastErase = p; break;
            case Drag.Band: UpdateBand(p); break;
        }
    }

    void Page_Up(object s, MouseButtonEventArgs e)
    {
        if (playing && clickItem != null)
        {
            var ci = clickItem; clickItem = null;
            if (Dist(e.GetPosition(Page), clickPt) < 5) PlayClick(ci);
        }
        if (drag == Drag.None) return;
        var d = drag;
        drag = Drag.None;
        Page.ReleaseMouseCapture();
        switch (d)
        {
            case Drag.Move:
                if (dragItem != null && hosts.TryGetValue(dragItem, out var host)) host.Effect = null;
                if (!playing && (Math.Abs(dragItem!.X - sx) > 0.5 || Math.Abs(dragItem.Y - sy) > 0.5)) Dirty();
                else if (!playing && multi.Contains(dragItem!)) Select(dragItem);   // 只點一下：改選這一個
                break;
            case Drag.Resize: case Drag.Rotate: grpResize = false; Dirty(); UpdatePanel(); break;
            case Drag.Vertex: if ((e.GetPosition(Page) - downPt).Length > 3 / zoom) { Dirty(); UpdatePanel(); } break;
            case Drag.Create: FinishCreate(); break;
            case Drag.Ink: CommitInk(); break;
            case Drag.Band: FinishBand(e.GetPosition(Page)); break;
        }
        dragItem = null;
    }

    // ---------- 縮放與旋轉 ----------
    (double, double, double, double) GroupBox(Item it)
    {
        double x0 = double.MaxValue, y0 = double.MaxValue, x1 = double.MinValue, y1 = double.MinValue;
        foreach (var m in GroupOf(it))
            foreach (var (lx, ly) in new[] { (-1, -1), (1, -1), (1, 1), (-1, 1) })
            {
                var q = ToWorld(m, lx * m.W / 2, ly * m.H / 2);
                x0 = Math.Min(x0, q.X); y0 = Math.Min(y0, q.Y); x1 = Math.Max(x1, q.X); y1 = Math.Max(y1, q.Y);
            }
        return (x0, y0, x1, y1);
    }

    void DoGroupResize(Point p)
    {
        const double Min = 12;
        double l = gbx0, r = gbx1, t = gby0, b = gby1, ow = gbx1 - gbx0, oh = gby1 - gby0;
        if (hx == -1) l = Math.Min(p.X, r - Min); else if (hx == 1) r = Math.Max(p.X, l + Min);
        if (hy == -1) t = Math.Min(p.Y, b - Min); else if (hy == 1) b = Math.Max(p.Y, t + Min);
        if (!GridGroupBox(p, ref l, ref r, ref t, ref b) && hx != 0 && hy != 0 && Keyboard.Modifiers == ModifierKeys.Shift && ow > 0 && oh > 0)
        {
            double k = Math.Max((r - l) / ow, (b - t) / oh), w = ow * k, h = oh * k;
            if (hx == 1) r = l + w; else l = r - w;
            if (hy == 1) b = t + h; else t = b - h;
        }
        double kx = ow > 0 ? (r - l) / ow : 1, ky = oh > 0 ? (b - t) / oh : 1;
        foreach (var (gi, x, y, w, h) in grpStart)
        {
            gi.X = l + (x - gbx0) * kx; gi.Y = t + (y - gby0) * ky;
            gi.W = Math.Max(1, w * kx); gi.H = Math.Max(1, h * ky);
            Refresh(gi);
        }
        UpdateAdorner();
    }

    void DoResize(Point p)
    {
        if (grpResize) { DoGroupResize(p); return; }
        var it = dragItem!;
        double th = srot * Math.PI / 180, cx0 = sx + sw / 2, cy0 = sy + sh / 2;
        double dx = p.X - cx0, dy = p.Y - cy0;
        double lx = dx * Math.Cos(th) + dy * Math.Sin(th), ly = -dx * Math.Sin(th) + dy * Math.Cos(th);
        const double Min = 12;
        double l = -sw / 2, r = sw / 2, t = -sh / 2, b = sh / 2;
        if (hx == -1) l = Math.Min(lx, r - Min); else if (hx == 1) r = Math.Max(lx, l + Min);
        if (hy == -1) t = Math.Min(ly, b - Min); else if (hy == 1) b = Math.Max(ly, t + Min);
        bool corner = hx != 0 && hy != 0;
        if (corner && (it.Fill?.Image != null || Keyboard.Modifiers == ModifierKeys.Shift) && sw > 0 && sh > 0)
        {
            double k = Math.Max((r - l) / sw, (b - t) / sh), w = sw * k, h = sh * k;
            if (hx == 1) r = l + w; else l = r - w;
            if (hy == 1) b = t + h; else t = b - h;
        }
        if (it.Kind == Kind.Mask)   // 遮罩保持正圓
        {
            double sz = Math.Max(r - l, b - t);
            if (hx == 1) r = l + sz; else if (hx == -1) l = r - sz; else { double mx = (l + r) / 2; l = mx - sz / 2; r = mx + sz / 2; }
            if (hy == 1) b = t + sz; else if (hy == -1) t = b - sz; else { double my = (t + b) / 2; t = my - sz / 2; b = my + sz / 2; }
        }
        double ncx = (l + r) / 2, ncy = (t + b) / 2;
        double wx = cx0 + ncx * Math.Cos(th) - ncy * Math.Sin(th), wy = cy0 + ncx * Math.Sin(th) + ncy * Math.Cos(th);
        it.W = r - l;
        it.H = b - t;
        it.X = wx - it.W / 2;
        it.Y = wy - it.H / 2;
        Refresh(it);
        UpdateAdorner();
    }

    void DoRotate(Point p)
    {
        if (grpResize)
        {
            double d = (Math.Atan2(p.Y - gcy, p.X - gcx) - Math.Atan2(downPt.Y - gcy, downPt.X - gcx)) * 180 / Math.PI;
            if (Keyboard.Modifiers == ModifierKeys.Shift) d = Math.Round(d / 15) * 15;
            double cs = Math.Cos(d * Math.PI / 180), sn = Math.Sin(d * Math.PI / 180);
            for (int k = 0; k < grpStart.Count; k++)
            {
                var (gi, x, y, w, h) = grpStart[k];
                double dx = x + w / 2 - gcx, dy = y + h / 2 - gcy;
                gi.X = gcx + dx * cs - dy * sn - w / 2; gi.Y = gcy + dx * sn + dy * cs - h / 2;
                gi.Rot = (((grpRot0[k] + d) % 360) + 360) % 360;
                Refresh(gi);
            }
            UpdateAdorner();
            return;
        }
        var it = dragItem!;
        double cx = it.X + it.W / 2, cy = it.Y + it.H / 2;
        double ang = Math.Atan2(p.Y - cy, p.X - cx) * 180 / Math.PI + 90;
        if (Keyboard.Modifiers == ModifierKeys.Shift) ang = Math.Round(ang / 15) * 15;
        ang = ((ang % 360) + 360) % 360;
        it.Rot = ang;
        Refresh(it);
        UpdateAdorner();
    }

    // ---------- 建立圖形 ----------
    void StartCreate(Point p)
    {
        snapOthers = gridOn ? SnapPoints(cur!.Items) : null;
        if (tool is Tool.Rect or Tool.Ellipse) downPt = p = SnapPoint(p);
        var it = new Item { X = p.X, Y = p.Y };
        switch (tool)
        {
            case Tool.Rect:
                it.Geom = gridOn ? "rect" : "roundRect"; it.Adj = 0.12;
                it.Fill = new FillSpec { Color = "#FFBDE0FE" }; it.Stroke = "#FF7FB6E0"; it.StrokeW = 3; break;
            case Tool.Ellipse:
                it.Geom = "ellipse";
                it.Fill = new FillSpec { Color = "#FFB5EAD7" }; it.Stroke = "#FF7DCDB0"; it.StrokeW = 3; break;
            default:
                it.Kind = Kind.Line; it.Stroke = "#FF9B87E5"; it.StrokeW = 5; it.TailArrow = tool == Tool.Arrow; break;
        }
        cur!.Items.Add(it);
        var h = Visuals.Build(it);
        hosts[it] = h;
        itemLayer.Children.Add(h);
        dragItem = it;
        drag = Drag.Create;
        Page.CaptureMouse();
    }

    void UpdateCreate(Point p)
    {
        var it = dragItem!;
        it.X = Math.Min(p.X, downPt.X);
        it.Y = Math.Min(p.Y, downPt.Y);
        it.W = Math.Abs(p.X - downPt.X);
        it.H = Math.Abs(p.Y - downPt.Y);
        if (gridOn && tool == Tool.Ellipse)   // 格線模式畫正圓
        {
            it.W = it.H = Math.Max(it.W, it.H);
            if (p.X < downPt.X) it.X = downPt.X - it.W;
            if (p.Y < downPt.Y) it.Y = downPt.Y - it.H;
        }
        if (it.Kind == Kind.Line)
        {
            it.FlipH = p.X < downPt.X;
            it.FlipV = p.Y < downPt.Y;
        }
        Refresh(it);
    }

    void FinishCreate()
    {
        var it = dragItem!;
        if (it.W < 6 && it.H < 6)
        {
            if (it.Kind == Kind.Line) { it.X = downPt.X - 100; it.W = 200; it.H = 0; it.FlipH = it.FlipV = false; it.Y = downPt.Y; }
            else if (gridOn) { it.W = cm * 4; it.H = tool == Tool.Ellipse ? cm * 4 : cm * 3; it.X = downPt.X; it.Y = downPt.Y; }
            else { it.W = 200; it.H = 140; it.X = downPt.X - 100; it.Y = downPt.Y - 70; }
            Refresh(it);
        }
        SetTool(Tool.Select);
        Select(it);
        Dirty();
    }

    // ---------- 畫筆與橡皮擦 ----------
    void StartInk(Point p)
    {
        bool hl = tool == Tool.Highlighter;
        inkColor = hl ? "#88" + penColor[3..] : penColor;
        inkWidth = hl ? penWidth * 3.2 : penWidth;
        inkPts.Clear();
        inkPts.Add(p);
        inkLine = new Polyline
        {
            Stroke = Visuals.Solid(inkColor), StrokeThickness = inkWidth, StrokeLineJoin = PenLineJoin.Round,
            StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round
        };
        inkLine.Points.Add(p);
        InkLayer.Children.Add(inkLine);
        drag = Drag.Ink;
        Page.CaptureMouse();
    }

    void CommitInk()
    {
        InkLayer.Children.Clear();
        inkLine = null;
        if (inkPts.Count == 0 || cur == null) return;
        var it = MakeInk(inkPts, inkColor, inkWidth);
        cur.Items.Add(it);
        var host = Visuals.Build(it);
        hosts[it] = host;
        itemLayer.Children.Add(host);
        if (SymBoardAt(inkPts[0]) is { } sb)
        {
            it.Tag = "symink|" + sb.Inst;
            var mir = SymMirror(it, sb);
            cur.Items.Add(mir);
            var mh = Visuals.Build(mir);
            hosts[mir] = mh;
            itemLayer.Children.Add(mh);
        }
        Dirty();
    }

    internal static Item MakeInk(IReadOnlyList<Point> pts, string color, double width)
    {
        double pad = width / 2 + 1;
        double minX = pts.Min(q => q.X) - pad, minY = pts.Min(q => q.Y) - pad;
        double w = pts.Max(q => q.X) + pad - minX, h = pts.Max(q => q.Y) + pad - minY;
        var it = new Item { Kind = Kind.Ink, X = minX, Y = minY, W = w, H = h, Stroke = color, StrokeW = width, Pts = new List<double>() };
        foreach (var q in pts) { it.Pts.Add((q.X - minX) / w); it.Pts.Add((q.Y - minY) / h); }
        return it;
    }

    Point lastErase;
    Ellipse? eraserRing;

    void UpdateEraserRing(Point p)
    {
        if (eraserRing == null)
            eraserRing = new Ellipse { Stroke = Visuals.Solid("#FF4A4458"), Fill = Visuals.Solid("#26FFFFFF"), IsHitTestVisible = false };
        double d = eraserSize;
        eraserRing.Width = eraserRing.Height = d;
        eraserRing.StrokeThickness = 1.6 / zoom;
        Canvas.SetLeft(eraserRing, p.X - d / 2);
        Canvas.SetTop(eraserRing, p.Y - d / 2);
        if (!InkLayer.Children.Contains(eraserRing)) InkLayer.Children.Add(eraserRing);
    }

    void HideEraserRing()
    {
        if (eraserRing != null) InkLayer.Children.Remove(eraserRing);
    }

    void Page_Leave(object s, MouseEventArgs e)
    {
        if (drag != Drag.Erase) HideEraserRing();
    }

    void EraseStroke(Point a, Point b)
    {
        double step = Math.Max(2, eraserSize / 4), dist = Dist(a, b);
        int n = (int)Math.Ceiling(dist / step);
        for (int i = 1; i <= Math.Max(1, n); i++)
            EraseAt(n == 0 ? b : new Point(a.X + (b.X - a.X) * i / n, a.Y + (b.Y - a.Y) * i / n));
    }

    /// <summary>局部擦除：把圓圈碰到的那一段從筆跡中切掉，其餘留下。</summary>
    void ErasePartial(Point c)
    {
        if (cur == null) return;
        double r = eraserSize / 2;
        for (int idx = cur.Items.Count - 1; idx >= 0; idx--)
        {
            var it = cur.Items[idx];
            if (it.Kind != Kind.Ink || it.Pts == null || !it.Hit(c, r)) continue;
            var pts = new List<Point>();
            for (int i = 0; i + 1 < it.Pts.Count; i += 2)
                pts.Add(ToWorld(it, it.Pts[i] * it.W - it.W / 2, it.Pts[i + 1] * it.H - it.H / 2));
            var dense = new List<Point> { pts[0] };
            double step = Math.Max(2, r / 2);
            for (int i = 1; i < pts.Count; i++)
            {
                int n = Math.Max(1, (int)Math.Ceiling(Dist(pts[i - 1], pts[i]) / step));
                for (int k = 1; k <= n; k++)
                    dense.Add(new Point(pts[i - 1].X + (pts[i].X - pts[i - 1].X) * k / n, pts[i - 1].Y + (pts[i].Y - pts[i - 1].Y) * k / n));
            }
            var runs = new List<List<Point>>();
            List<Point>? run = null;
            bool removed = false;
            foreach (var q in dense)
            {
                if (Dist(q, c) <= r) { removed = true; run = null; }
                else { if (run == null) { run = new(); runs.Add(run); } run.Add(q); }
            }
            if (!removed) continue;
            cur.Items.RemoveAt(idx);
            if (hosts.Remove(it, out var oldHost)) itemLayer.Children.Remove(oldHost);
            if (ReferenceEquals(sel, it)) Select(null);
            int at = idx;
            foreach (var rn in runs.Where(x => x.Count >= 2))
            {
                var ni = MakeInk(rn, it.Stroke ?? "#FF4A4458", it.StrokeW);
                cur.Items.Insert(at, ni);
                var h = Visuals.Build(ni);
                hosts[ni] = h;
                itemLayer.Children.Insert(at, h);
                at++;
            }
            Dirty(true);
        }
    }

    void EraseAt(Point p)
    {
        if (eraserPartial) { ErasePartial(p); return; }
        if (cur == null) return;
        for (int i = cur.Items.Count - 1; i >= 0; i--)
        {
            var it = cur.Items[i];
            if (it.Kind != Kind.Ink || !it.Hit(p, eraserSize / 2)) continue;
            cur.Items.RemoveAt(i);
            if (hosts.Remove(it, out var h)) itemLayer.Children.Remove(h);
            if (ReferenceEquals(sel, it)) Select(null);
            Dirty(true);
        }
    }

    void ClearInk()
    {
        if (cur == null) return;
        foreach (var it in cur.Items.Where(i => i.Kind == Kind.Ink).ToList())
        {
            cur.Items.Remove(it);
            if (hosts.Remove(it, out var h)) itemLayer.Children.Remove(h);
        }
        Dirty();
    }

    // ================= 文字編輯 =================
    static bool CanText(Item it) => it.Kind == Kind.Shape;

    void AddTextBox(Point p)
    {
        var it = new Item { X = p.X, Y = p.Y - 24, W = 360, H = 56 };
        it.Runs.Add(new TextRun { Size = 32, Color = "#FF4A4458" });
        cur!.Items.Add(it);
        var h = Visuals.Build(it);
        hosts[it] = h;
        itemLayer.Children.Add(h);
        SetTool(Tool.Select);
        Select(it);
        BeginEdit(it);
    }

    void BeginEdit(Item it)
    {
        if (playing || !CanText(it)) return;
        CommitEdit();
        var r = EnsureRun(it);
        editItem = it;
        editOrig = string.Concat(it.Runs.Select(x => x.Text));
        var c = Visuals.ParseColor(r.Color);
        bool light = (0.299 * c.R + 0.587 * c.G + 0.114 * c.B) > 190;
        var box = new TextBox
        {
            Text = editOrig, FontSize = r.Size,
            FontFamily = new FontFamily(string.IsNullOrEmpty(r.Font) ? "Microsoft JhengHei UI" : r.Font + ", Microsoft JhengHei UI"),
            FontWeight = r.Bold ? FontWeights.Bold : FontWeights.Normal,
            FontStyle = r.Italic ? FontStyles.Italic : FontStyles.Normal,
            Foreground = new SolidColorBrush(c),
            Background = Visuals.Solid(light ? "#E64A4458" : "#E6FFFFFF"),
            BorderBrush = LavBrush, BorderThickness = new Thickness(2),
            AcceptsReturn = true, TextWrapping = TextWrapping.Wrap,
            Width = Math.Max(60, it.W), MinHeight = Math.Max(24, it.H),
            Padding = new Thickness(it.Insets[0], it.Insets[1], it.Insets[2], it.Insets[3]),
            TextAlignment = it.Align switch { "ctr" => TextAlignment.Center, "r" => TextAlignment.Right, _ => TextAlignment.Left },
            VerticalContentAlignment = it.Anchor switch { "ctr" => VerticalAlignment.Center, "b" => VerticalAlignment.Bottom, _ => VerticalAlignment.Top },
            CaretBrush = LavBrush,
            RenderTransformOrigin = new Point(0.5, 0.5), RenderTransform = new RotateTransform(it.Rot)
        };
        Canvas.SetLeft(box, it.X);
        Canvas.SetTop(box, it.Y);
        editBox = box;
        if (hosts.TryGetValue(it, out var h)) h.Visibility = Visibility.Hidden;
        EditLayer.Children.Add(box);
        UpdateAdorner();
        box.LostKeyboardFocus += (_, _) => { if (ReferenceEquals(editBox, box)) CommitEdit(); };
        box.Focus();
        box.CaretIndex = box.Text.Length;
    }

    void CommitEdit()
    {
        if (editBox == null || editItem == null) return;
        var box = editBox;
        var it = editItem;
        editBox = null;
        editItem = null;
        EditLayer.Children.Remove(box);
        var txt = box.Text.Replace("\r\n", "\n").Replace('\r', '\n');
        bool changed = txt != editOrig;
        if (changed)
        {
            var st = EnsureRun(it);
            it.Runs = new List<TextRun>
            {
                new() { Text = txt, Size = st.Size, Bold = st.Bold, Italic = st.Italic, Underline = st.Underline, Color = st.Color, Font = st.Font }
            };
        }
        if (txt.Length == 0 && it.IsTextBox)
        {
            cur?.Items.Remove(it);
            if (hosts.Remove(it, out var h)) itemLayer.Children.Remove(h);
            if (ReferenceEquals(sel, it)) sel = null;
        }
        else
        {
            if (changed && it.IsTextBox) it.H = Math.Max(it.H, box.ActualHeight);
            Refresh(it);
        }
        if (changed) Dirty();
        UpdateAdorner();
        UpdatePanel();
    }

    // ================= 播放模式 =================
    void StartPlay()
    {
        if (cur == null) return;
        CommitEdit();
        HideClass();
        Select(null);
        snap = deck.Slides.SelectMany(s => s.Items).ToDictionary(i => i, i => (i.X, i.Y));
        coverHidden.Clear();
        playing = true;
        Credit.Visibility = Visibility.Collapsed;
        prevState = WindowState;
        Header.Visibility = ToolBar.Visibility = ThumbCard.Visibility = PropsCard.Visibility = LeftTab.Visibility = RightTab.Visibility = Visibility.Collapsed;
        StageBorder.Margin = new Thickness(0);
        StageBorder.CornerRadius = new CornerRadius(0);
        StageBorder.Background = Visuals.Solid("#FF2B2740");
        PageShadow.Effect = null;
        PlayBar.Visibility = Visibility.Visible;
        PlayTools.Visibility = Visibility.Visible;
        ExitPlayBtn.Visibility = Visibility.Visible;
        toolsOpen = false;
        ToolsArrow.Text = "‹";
        PlayTools.UpdateLayout();
        ToolsShift.X = ToolsCard.ActualWidth;
        WindowState = WindowState.Normal;
        WindowStyle = WindowStyle.None;
        ResizeMode = ResizeMode.NoResize;
        WindowState = WindowState.Maximized;
        Topmost = true;
        SetTool(Tool.Select);
        playLabel.Text = $"{deck.Slides.IndexOf(cur) + 1} / {deck.Slides.Count}";
        UpdateZoom();
        OnPageRebuilt();
        Page.Focus();
    }

    void EndPlay()
    {
        if (!playing) return;
        CommitEdit();
        foreach (var kv in snap) { kv.Key.X = kv.Value.X; kv.Key.Y = kv.Value.Y; }
        CloseMedia(); HideLinkChip(); ClearGameMarks(); coverHidden.Clear(); CloseTimer(); ClosePlayPoll();
        playing = false;
        Credit.Visibility = Visibility.Visible;
        Topmost = false;
        WindowStyle = WindowStyle.SingleBorderWindow;
        ResizeMode = ResizeMode.CanResize;
        WindowState = prevState;
        Header.Visibility = ToolBar.Visibility = LeftTab.Visibility = RightTab.Visibility = Visibility.Visible; if (leftOpen) ThumbCard.Visibility = Visibility.Visible; if (rightOpen) PropsCard.Visibility = Visibility.Visible;
        StageBorder.Margin = new Thickness(0, 0, 0, 12);
        StageBorder.CornerRadius = new CornerRadius(18);
        StageBorder.Background = Visuals.Solid("#FFF1ECF9");
        PageShadow.Effect = (Effect)FindResource("Shadow");
        PlayBar.Visibility = Visibility.Collapsed;
        PlayTools.Visibility = Visibility.Collapsed;
        ExitPlayBtn.Visibility = Visibility.Collapsed;
        PenPopup.IsOpen = false;
        EraserPopup.IsOpen = false;
        SetTool(Tool.Select);
        RebuildPage();
        UpdatePanel();
        UpdateZoom();
        RefreshCurrentThumb();
    }

    void ExitPlayBtn_Click(object s, RoutedEventArgs e) => EndPlay();
    void ExitPlayBtn_Enter(object s, MouseEventArgs e) => ExitPlayBtn.Opacity = 1;
    void ExitPlayBtn_Leave(object s, MouseEventArgs e) => ExitPlayBtn.Opacity = 0.45;

    bool leftOpen = true, rightOpen = true, toolsOpen;

    void ToolsTab_Click(object s, RoutedEventArgs e)
    {
        toolsOpen = !toolsOpen;
        ToolsArrow.Text = toolsOpen ? "›" : "‹";
        if (!toolsOpen) { PenPopup.IsOpen = false; EraserPopup.IsOpen = false; }
        ToolsShift.BeginAnimation(TranslateTransform.XProperty, new System.Windows.Media.Animation.DoubleAnimation(toolsOpen ? 0 : ToolsCard.ActualWidth, TimeSpan.FromMilliseconds(260))
        { EasingFunction = new System.Windows.Media.Animation.CubicEase { EasingMode = System.Windows.Media.Animation.EasingMode.EaseInOut } });
    }

    void LeftTab_Click(object s, RoutedEventArgs e) { leftOpen = !leftOpen; Slide(ThumbCard, leftOpen, 210, new Thickness(12, 0, 6, 12), LeftArrow, "‹", "›"); }
    void RightTab_Click(object s, RoutedEventArgs e) { rightOpen = !rightOpen; Slide(PropsCard, rightOpen, 262, new Thickness(6, 0, 12, 12), RightArrow, "›", "‹"); }

    static void Slide(Border card, bool open, double width, Thickness margin, TextBlock arrow, string openGlyph, string closedGlyph)
    {
        arrow.Text = open ? openGlyph : closedGlyph;
        var ease = new System.Windows.Media.Animation.CubicEase { EasingMode = System.Windows.Media.Animation.EasingMode.EaseInOut };
        var dur = TimeSpan.FromMilliseconds(260);
        card.Visibility = Visibility.Visible;
        var wa = new System.Windows.Media.Animation.DoubleAnimation(open ? width : 0, dur) { EasingFunction = ease };
        var ma = new System.Windows.Media.Animation.ThicknessAnimation(open ? margin : new Thickness(0, 0, 0, margin.Bottom), dur) { EasingFunction = ease };
        if (!open) wa.Completed += (_, _) => { if (card.ActualWidth < 1) card.Visibility = Visibility.Collapsed; };
        card.BeginAnimation(FrameworkElement.WidthProperty, wa);
        card.BeginAnimation(FrameworkElement.MarginProperty, ma);
    }

    void ResetPageMoves()
    {
        if (cur == null) return;
        foreach (var it in cur.Items)
            if (snap.TryGetValue(it, out var pos)) { it.X = pos.X; it.Y = pos.Y; }
        RebuildPage();
    }
}
