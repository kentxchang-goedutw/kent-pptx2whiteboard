using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Microsoft.Win32;

namespace MacaronBoard;

/// <summary>把選取的物件另存成透明背景的 PNG（出題製圖用）。</summary>
public partial class MainWindow
{
    /// <summary>只畫指定物件（不含頁面背景），再裁掉四周的透明部分。</summary>
    static BitmapSource? RenderPng(List<Item> items)
    {
        const double pad = 60;   // 箭頭、框線、超出框的文字
        var corners = items.SelectMany(i => new[] { (-1, -1), (1, -1), (1, 1), (-1, 1) }.Select(c => ToWorld(i, c.Item1 * i.W / 2, c.Item2 * i.H / 2))).ToList();
        double x0 = corners.Min(p => p.X) - pad, y0 = corners.Min(p => p.Y) - pad;
        double w = corners.Max(p => p.X) + pad - x0, h = corners.Max(p => p.Y) + pad - y0;
        var cv = new Canvas { Width = w, Height = h };
        foreach (var it in items) { var c = it.Clone(); c.X -= x0; c.Y -= y0; cv.Children.Add(Visuals.Build(c)); }
        cv.Measure(new Size(w, h));
        cv.Arrange(new Rect(0, 0, w, h));
        cv.UpdateLayout();
        double scale = Math.Min(3, 6000 / Math.Max(w, h));
        int pw = (int)Math.Ceiling(w * scale), ph = (int)Math.Ceiling(h * scale);
        var dv = new DrawingVisual();
        using (var dc = dv.RenderOpen())
            dc.DrawRectangle(new VisualBrush(cv) { ViewboxUnits = BrushMappingMode.Absolute, Viewbox = new Rect(0, 0, w, h), Stretch = Stretch.Fill }, null, new Rect(0, 0, pw, ph));
        var rtb = new RenderTargetBitmap(pw, ph, 96, 96, PixelFormats.Pbgra32);
        rtb.Render(dv);

        var px = new byte[pw * ph * 4];
        rtb.CopyPixels(px, pw * 4, 0);
        int l = pw, t = ph, r = -1, b = -1;
        for (int y = 0; y < ph; y++)
            for (int x = 0; x < pw; x++)
                if (px[(y * pw + x) * 4 + 3] != 0) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y; }
        if (r < 0) return null;
        const int m = 6;
        l = Math.Max(0, l - m); t = Math.Max(0, t - m); r = Math.Min(pw - 1, r + m); b = Math.Min(ph - 1, b + m);
        return new CroppedBitmap(rtb, new Int32Rect(l, t, r - l + 1, b - t + 1));
    }

    static void SavePng(BitmapSource bmp, string path)
    {
        var enc = new PngBitmapEncoder();
        enc.Frames.Add(BitmapFrame.Create(bmp));
        using var f = File.Create(path);
        enc.Save(f);
    }

    void DownloadPng()
    {
        if (cur == null || sel == null) return;
        CommitEdit();
        var bmp = RenderPng(GroupOf(sel).OrderBy(cur.Items.IndexOf).ToList());
        if (bmp == null) { MessageBox.Show(this, "選取的物件沒有可以輸出的內容。", "簡報白板化工具"); return; }
        var dlg = new SaveFileDialog { Title = "下載 PNG 去背圖", Filter = "PNG 圖片 (*.png)|*.png", FileName = $"題目圖_{DateTime.Now:MMdd_HHmmss}.png" };
        if (dlg.ShowDialog(this) != true) return;
        try { SavePng(bmp, dlg.FileName); }
        catch (Exception ex) { MessageBox.Show(this, "儲存失敗：\n" + ex.Message, "簡報白板化工具", MessageBoxButton.OK, MessageBoxImage.Warning); }
    }
}
