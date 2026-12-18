using System.Windows;
using System.Windows.Controls;
using System.Windows.Documents;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using Path = System.Windows.Shapes.Path;

namespace MacaronBoard;

/// <summary>把資料模型 (Item / Slide) 轉成 WPF 視覺元素。</summary>
public static class Visuals
{
    // ---------- 色彩與筆刷 ----------
    public static Color ParseColor(string s) => (Color)ColorConverter.ConvertFromString(s);

    public static SolidColorBrush Solid(string s)
    {
        var b = new SolidColorBrush(ParseColor(s));
        b.Freeze();
        return b;
    }

    static readonly Dictionary<byte[], BitmapSource?> bmpCache = new(ReferenceEqualityComparer.Instance);

    [ThreadStatic] static bool thumbing;
    static readonly Queue<byte[]> cacheOrder = new();

    public static BitmapSource? Decode(byte[] data)
    {
        if (!thumbing && bmpCache.TryGetValue(data, out var hit)) return hit;
        BitmapSource? bmp = null;
        try
        {
            var bi = new BitmapImage();
            using var ms = new MemoryStream(data);
            bi.BeginInit();
            bi.CacheOption = BitmapCacheOption.OnLoad;
            bi.StreamSource = ms;
            if (thumbing) bi.DecodePixelWidth = 480;
            bi.EndInit();
            bi.Freeze();
            bmp = bi;
        }
        catch { /* 不支援的格式（例如 EMF）就顯示灰底 */ }
        if (thumbing) return bmp;
        bmpCache[data] = bmp;
        cacheOrder.Enqueue(data);
        while (cacheOrder.Count > 8) bmpCache.Remove(cacheOrder.Dequeue());
        return bmp;
    }

    public static Brush? FillBrush(FillSpec? f, double[]? crop = null, bool cover = false)
    {
        if (f == null) return null;
        if (f.Image != null)
        {
            var bmp = Decode(f.Image);
            if (bmp == null) return Solid("#FFEDE7F6");
            var ib = new ImageBrush(bmp) { Stretch = cover ? Stretch.UniformToFill : Stretch.Fill };
            if (crop != null)
            {
                ib.ViewboxUnits = BrushMappingMode.RelativeToBoundingBox;
                double l = Math.Max(0, crop[0]), t = Math.Max(0, crop[1]), r = Math.Max(0, crop[2]), b = Math.Max(0, crop[3]);
                ib.Viewbox = new Rect(l, t, Math.Max(0.01, 1 - l - r), Math.Max(0.01, 1 - t - b));
            }
            return ib;
        }
        if (f.Stops is { Count: >= 2 })
        {
            var stops = new GradientStopCollection(f.Stops.Select(s => new GradientStop(ParseColor(s.Color), s.Pos)));
            if (f.Radial) return new RadialGradientBrush(stops);
            double a = f.Angle * Math.PI / 180, cs = Math.Cos(a) / 2, sn = Math.Sin(a) / 2;
            return new LinearGradientBrush(stops, new Point(0.5 - cs, 0.5 - sn), new Point(0.5 + cs, 0.5 + sn));
        }
        return f.Color == null ? null : Solid(f.Color);
    }

    static DoubleCollection? Dash(string d) => d switch
    {
        "dash" or "sysDash" => new DoubleCollection { 4, 3 },
        "lgDash" => new DoubleCollection { 8, 3 },
        "dot" or "sysDot" => new DoubleCollection { 1, 2 },
        "dashDot" => new DoubleCollection { 4, 2, 1, 2 },
        _ => null
    };

    // ---------- 預設圖形（0..100 座標） ----------
    static readonly Dictionary<string, string> Presets = new()
    {
        ["triangle"] = "M50,0 L100,100 L0,100 Z",
        ["rtTriangle"] = "M0,0 L100,100 L0,100 Z",
        ["diamond"] = "M50,0 L100,50 L50,100 L0,50 Z",
        ["flowChartDecision"] = "M50,0 L100,50 L50,100 L0,50 Z",
        ["parallelogram"] = "M25,0 L100,0 L75,100 L0,100 Z",
        ["trapezoid"] = "M25,0 L75,0 L100,100 L0,100 Z",
        ["pentagon"] = "M50,0 L100,38 L81,100 L19,100 L0,38 Z",
        ["hexagon"] = "M25,0 L75,0 L100,50 L75,100 L25,100 L0,50 Z",
        ["homePlate"] = "M0,0 L75,0 L100,50 L75,100 L0,100 Z",
        ["chevron"] = "M0,0 L70,0 L100,50 L70,100 L0,100 L30,50 Z",
        ["rightArrow"] = "M0,30 L60,30 L60,0 L100,50 L60,100 L60,70 L0,70 Z",
        ["leftArrow"] = "M100,30 L40,30 L40,0 L0,50 L40,100 L40,70 L100,70 Z",
        ["upArrow"] = "M30,100 L30,40 L0,40 L50,0 L100,40 L70,40 L70,100 Z",
        ["downArrow"] = "M30,0 L70,0 L70,60 L100,60 L50,100 L0,60 L30,60 Z",
        ["star5"] = "M50,0 L61,35 L98,35 L68,57 L79,91 L50,70 L21,91 L32,57 L2,35 L39,35 Z",
        ["plus"] = "M33,0 L67,0 L67,33 L100,33 L100,67 L67,67 L67,100 L33,100 L33,67 L0,67 L0,33 L33,33 Z",
        ["mathPlus"] = "M33,0 L67,0 L67,33 L100,33 L100,67 L67,67 L67,100 L33,100 L33,67 L0,67 L0,33 L33,33 Z",
        ["heart"] = "M50,95 C-30,40 20,-10 50,25 C80,-10 130,40 50,95 Z",
        ["bentConnector2"] = "M0,0 L100,0 L100,100",
        ["bentConnector3"] = "M0,0 L50,0 L50,100 L100,100",
        ["bentConnector4"] = "M0,0 L50,0 L50,100 L100,100",
        ["bentConnector5"] = "M0,0 L50,0 L50,100 L100,100",
        ["curvedConnector2"] = "M0,0 C60,0 100,40 100,100",
        ["curvedConnector3"] = "M0,0 C50,0 50,100 100,100",
        ["curvedConnector4"] = "M0,0 C50,0 50,100 100,100",
        ["curvedConnector5"] = "M0,0 C50,0 50,100 100,100",
    };

    static readonly Dictionary<string, FontFamily> fonts = new();
    static FontFamily Font(string? f)
    {
        var key = string.IsNullOrWhiteSpace(f) ? "Microsoft JhengHei UI" : f + ", Microsoft JhengHei UI";
        if (!fonts.TryGetValue(key, out var ff)) fonts[key] = ff = new FontFamily(key);
        return ff;
    }

    // ---------- 物件 ----------
    public static Grid Build(Item it)
    {
        var host = new Grid { Width = Math.Max(0, it.W), Height = Math.Max(0, it.H), Tag = it, IsHitTestVisible = false };
        Canvas.SetLeft(host, it.X);
        Canvas.SetTop(host, it.Y);
        if (Math.Abs(it.Rot) > 0.01)
        {
            host.RenderTransformOrigin = new Point(0.5, 0.5);
            host.RenderTransform = new RotateTransform(it.Rot);
        }
        switch (it.Kind)
        {
            case Kind.Line: host.Children.Add(MakeLine(it)); break;
            case Kind.Ink: host.Children.Add(MakeInk(it)); break;
            case Kind.Table: host.Children.Add(MakeTable(it)); break;
            case Kind.Mask: host.Children.Add(MakeMask(it)); break;
            default:
                var shape = MakeShape(it);
                if (shape != null) host.Children.Add(shape);
                if (it.HasText) host.Children.Add(MakeText(it));
                break;
        }
        return host;
    }

    static Shape? MakeShape(Item it)
    {
        Shape s;
        if (it.PathData != null)
            s = new Path { Data = Geometry.Parse(it.PathData), Stretch = Stretch.Fill };
        else if (it.Geom == "ellipse") s = new Ellipse();
        else if (it.Geom is "roundRect" or "flowChartTerminator" or "round2SameRect" or "snipRoundRect")
        {
            double r = Math.Min(it.W, it.H) * (it.Geom == "flowChartTerminator" ? 0.5 : it.Adj);
            s = new Rectangle { RadiusX = r, RadiusY = r };
        }
        else if (Presets.TryGetValue(it.Geom, out var d))
            s = new Path { Data = Geometry.Parse(d), Stretch = Stretch.Fill };
        else s = new Rectangle();

        s.Fill = FillBrush(it.Fill, it.Crop);
        if (it.Stroke != null && it.StrokeW > 0)
        {
            s.Stroke = Solid(it.Stroke);
            s.StrokeThickness = it.StrokeW;
            s.StrokeDashArray = Dash(it.Dash);
            s.StrokeLineJoin = PenLineJoin.Round;
        }
        if (it.FlipH || it.FlipV)
        {
            s.RenderTransformOrigin = new Point(0.5, 0.5);
            s.RenderTransform = new ScaleTransform(it.FlipH ? -1 : 1, it.FlipV ? -1 : 1);
        }
        s.IsHitTestVisible = false;
        return s;
    }

    static FrameworkElement MakeText(Item it)
    {
        var tb = new TextBlock
        {
            TextWrapping = it.Wrap ? TextWrapping.Wrap : TextWrapping.NoWrap,
            TextAlignment = it.Align switch { "ctr" => TextAlignment.Center, "r" => TextAlignment.Right, "just" or "dist" => TextAlignment.Justify, _ => TextAlignment.Left },
            VerticalAlignment = it.Anchor switch { "ctr" => VerticalAlignment.Center, "b" => VerticalAlignment.Bottom, _ => VerticalAlignment.Top },
            Padding = new Thickness(it.Insets[0], it.Insets[1], it.Insets[2], it.Insets[3]),
            IsHitTestVisible = false
        };
        foreach (var r in it.Runs)
        {
            var lines = r.Text.Split('\n');
            for (int i = 0; i < lines.Length; i++)
            {
                if (i > 0) tb.Inlines.Add(new LineBreak { FontSize = r.Size });
                if (lines[i].Length == 0) continue;
                var run = new Run(lines[i])
                {
                    FontSize = r.Size,
                    FontFamily = Font(r.Font),
                    FontWeight = r.Bold ? FontWeights.Bold : FontWeights.Normal,
                    FontStyle = r.Italic ? FontStyles.Italic : FontStyles.Normal,
                    Foreground = Solid(r.Color)
                };
                if (r.Underline) run.TextDecorations = TextDecorations.Underline;
                tb.Inlines.Add(run);
            }
        }
        return tb;
    }

    static FrameworkElement MakeLine(Item it)
    {
        double sx = it.FlipH ? it.W : 0, sy = it.FlipV ? it.H : 0, ex = it.FlipH ? 0 : it.W, ey = it.FlipV ? 0 : it.H;
        var brush = Solid(it.Stroke ?? "#FF4A4458");
        double w = Math.Max(1, it.StrokeW);
        var s = new Point(sx, sy);
        var e = new Point(ex, ey);
        var group = new GeometryGroup();
        double len = Math.Sqrt((ex - sx) * (ex - sx) + (ey - sy) * (ey - sy));
        double head = Math.Min(Math.Max(10, w * 3.5), Math.Max(10, len * 0.6));
        Vector dir = len == 0 ? new Vector(1, 0) : new Vector((ex - sx) / len, (ey - sy) / len);
        var ls = it.HeadArrow ? s + dir * head * 0.8 : s;
        var le = it.TailArrow ? e - dir * head * 0.8 : e;
        group.Children.Add(new LineGeometry(ls, le));
        void Arrow(Point tip, Vector d)
        {
            var back = tip - d * head;
            var n = new Vector(-d.Y, d.X) * head * 0.45;
            var fig = new PathFigure { StartPoint = tip, IsClosed = true, IsFilled = true };
            fig.Segments.Add(new LineSegment(back + n, true));
            fig.Segments.Add(new LineSegment(back - n, true));
            group.Children.Add(new PathGeometry(new[] { fig }));
        }
        if (it.TailArrow) Arrow(e, dir);
        if (it.HeadArrow) Arrow(s, -dir);
        var path = new Path
        {
            Data = group, Stroke = brush, StrokeThickness = w, Fill = brush,
            StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round, StrokeLineJoin = PenLineJoin.Round,
            StrokeDashArray = Dash(it.Dash), IsHitTestVisible = false
        };
        // 放進 Canvas：線條外框常比物件的方框還大，直接放在 Grid 會被版面裁掉（箭頭頭部、線頭被切）
        return new Canvas { IsHitTestVisible = false, Children = { path } };
    }

    static FrameworkElement MakeInk(Item it)
    {
        var pts = new List<Point>();
        if (it.Pts != null)
            for (int i = 0; i + 1 < it.Pts.Count; i += 2) pts.Add(new Point(it.Pts[i] * it.W, it.Pts[i + 1] * it.H));
        var sg = new StreamGeometry();
        if (pts.Count > 0)
        {
            using var c = sg.Open();
            c.BeginFigure(pts[0], false, false);
            if (pts.Count == 1) c.LineTo(new Point(pts[0].X + 0.01, pts[0].Y), true, true);
            else if (pts.Count == 2) c.LineTo(pts[1], true, true);
            else
            {
                for (int i = 1; i < pts.Count - 1; i++)
                    c.QuadraticBezierTo(pts[i], new Point((pts[i].X + pts[i + 1].X) / 2, (pts[i].Y + pts[i + 1].Y) / 2), true, true);
                c.LineTo(pts[^1], true, true);
            }
        }
        sg.Freeze();
        return new Path
        {
            Data = sg, Stroke = Solid(it.Stroke ?? "#FF4A4458"), StrokeThickness = it.StrokeW,
            StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round, StrokeLineJoin = PenLineJoin.Round,
            IsHitTestVisible = false
        };
    }

    static FrameworkElement MakeMask(Item it)
    {
        const double B = 20000;   // 以圓為中心向外覆蓋整個頁面
        var g = new Grid { IsHitTestVisible = false };
        var big = new RectangleGeometry(new Rect(0, 0, B * 2, B * 2));
        var hole = new EllipseGeometry(new Point(B + it.W / 2, B + it.H / 2), it.W / 2, it.H / 2);
        var cv = new Canvas { IsHitTestVisible = false };
        var dim = new Path
        {
            Data = new CombinedGeometry(GeometryCombineMode.Exclude, big, hole),
            Fill = Solid(it.Fill?.Color ?? "#CC2B2740"), Width = B * 2, Height = B * 2, IsHitTestVisible = false
        };
        Canvas.SetLeft(dim, -B);
        Canvas.SetTop(dim, -B);
        cv.Children.Add(dim);
        g.Children.Add(cv);
        g.Children.Add(new Ellipse { Stroke = Solid(it.Stroke ?? "#FFFFFFFF"), StrokeThickness = Math.Max(0, it.StrokeW), IsHitTestVisible = false });
        return g;
    }

    static FrameworkElement MakeTable(Item it)
    {
        var g = new Grid();
        var cols = it.ColW ?? Array.Empty<double>();
        var rows = it.RowH ?? Array.Empty<double>();
        foreach (var w in cols) g.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(w) });
        foreach (var h in rows) g.RowDefinitions.Add(new RowDefinition { Height = new GridLength(h), MinHeight = h });
        var edge = Solid("#FFD9D2E6");
        for (int r = 0; it.Cells != null && r < it.Cells.Count; r++)
            for (int c = 0; c < it.Cells[r].Count && c < cols.Length; c++)
            {
                var cell = it.Cells[r][c];
                var bd = new Border
                {
                    Background = cell.Fill == null ? null : Solid(cell.Fill),
                    BorderBrush = edge, BorderThickness = new Thickness(0.8),
                    Child = new TextBlock
                    {
                        Text = cell.Text, FontSize = cell.Size, TextWrapping = TextWrapping.Wrap,
                        Foreground = Solid(cell.Color), FontWeight = cell.Bold ? FontWeights.Bold : FontWeights.Normal,
                        FontFamily = Font(null), Margin = new Thickness(8, 4, 8, 4), VerticalAlignment = VerticalAlignment.Center
                    }
                };
                Grid.SetRow(bd, r);
                Grid.SetColumn(bd, c);
                g.Children.Add(bd);
            }
        return new Viewbox { Stretch = Stretch.Fill, Child = g, IsHitTestVisible = false };
    }

    // ---------- 頁面 ----------
    public static Canvas BuildBackground(Slide s, double w, double h)
    {
        var c = new Canvas { Width = w, Height = h, ClipToBounds = true, IsHitTestVisible = false };
        c.Children.Add(new Rectangle { Width = w, Height = h, Fill = FillBrush(s.Bg, null, true) ?? Brushes.White });
        foreach (var it in s.BgItems) c.Children.Add(Build(it));
        return c;
    }

    /// <summary>縮圖：把整頁畫成小圖。</summary>
    /// <summary>以指定寬度輸出整頁（匯出 PDF 用，圖片不降解析度）。</summary>
    /// <summary>把單一物件（不旋轉）畫成帶透明背景的圖，四周留 pad 的邊，給學生端使用。</summary>
    public static BitmapSource RenderItem(Item it, double pad, double scale)
    {
        var c = it.Clone();
        c.X = pad; c.Y = pad; c.Rot = 0;
        double w = Math.Max(1, c.W) + 2 * pad, h = Math.Max(1, c.H) + 2 * pad;
        var cv = new Canvas { Width = w, Height = h };
        cv.Children.Add(Build(c));
        cv.Measure(new Size(w, h));
        cv.Arrange(new Rect(0, 0, w, h));
        cv.UpdateLayout();
        int pw = Math.Max(1, (int)Math.Ceiling(w * scale)), ph = Math.Max(1, (int)Math.Ceiling(h * scale));
        var dv = new DrawingVisual();
        using (var dc = dv.RenderOpen())
            dc.DrawRectangle(new VisualBrush(cv) { ViewboxUnits = BrushMappingMode.Absolute, Viewbox = new Rect(0, 0, w, h), Stretch = Stretch.Fill }, null, new Rect(0, 0, pw, ph));
        var rtb = new RenderTargetBitmap(pw, ph, 96, 96, PixelFormats.Pbgra32);
        rtb.Render(dv);
        rtb.Freeze();
        return rtb;
    }

    public static BitmapSource RenderPage(Slide s, double w, double h, int pxW) => RenderThumbCore(s, w, h, pxW);

    public static BitmapSource RenderThumb(Slide s, double w, double h, int pxW = 320)
    {
        thumbing = true;
        try { return RenderThumbCore(s, w, h, pxW); } finally { thumbing = false; }
    }

    static BitmapSource RenderThumbCore(Slide s, double w, double h, int pxW)
    {
        var page = BuildBackground(s, w, h);
        foreach (var it in s.Items) page.Children.Add(Build(it));
        page.Measure(new Size(w, h));
        page.Arrange(new Rect(0, 0, w, h));
        page.UpdateLayout();
        double sc = pxW / w;
        int pxH = Math.Max(1, (int)Math.Round(h * sc));
        var dv = new DrawingVisual();
        using (var dc = dv.RenderOpen())
            dc.DrawRectangle(new VisualBrush(page), null, new Rect(0, 0, pxW, pxH));
        var rtb = new RenderTargetBitmap(pxW, pxH, 96, 96, PixelFormats.Pbgra32);
        rtb.Render(dv);
        rtb.Freeze();
        return rtb;
    }
}
