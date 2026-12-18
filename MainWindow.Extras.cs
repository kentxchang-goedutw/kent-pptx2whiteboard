using System.IO;
using System.Text.RegularExpressions;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Threading;
using Microsoft.Win32;

namespace MacaronBoard;

/// <summary>超連結小圖示、填空遮罩、遊戲檢查、嵌入媒體。</summary>
public partial class MainWindow
{
    void ToolScroll_Wheel(object s, MouseWheelEventArgs e) { ToolScroll.ScrollToHorizontalOffset(ToolScroll.HorizontalOffset - e.Delta); e.Handled = true; }

    // ================= 超連結 =================
    Item? linkItem;
    Border? linkChip;
    DispatcherTimer? linkTimer;
    bool linkSync;

    static string? NormalizeUrl(string? u)
    {
        u = u?.Trim();
        if (string.IsNullOrEmpty(u)) return null;
        if (!Regex.IsMatch(u, @"^[a-zA-Z][a-zA-Z0-9+.-]*:")) u = (u.Contains('@') && !u.Contains('/') ? "mailto:" : "https://") + u;
        return Uri.TryCreate(u, UriKind.Absolute, out var uri) && uri.Scheme is "http" or "https" or "mailto" ? uri.AbsoluteUri : null;
    }

    void LinkBox_Commit(object s, RoutedEventArgs e)
    {
        if (linkSync || sel == null) return;
        var v = LinkBox.Text.Trim();
        if (v == (sel.Link ?? "")) return;
        sel.Link = v.Length == 0 ? null : v;
        Dirty();
        UpdateAdorner();
    }

    void LinkBox_Key(object s, KeyEventArgs e) { if (e.Key == Key.Enter) { LinkBox_Commit(s, e); Page.Focus(); } }

    void SyncLinkBox(Item it) { linkSync = true; LinkBox.Text = it.Link ?? ""; linkSync = false; }

    /// <summary>播放時：物件被拉動或點擊後，在右上角浮出可點擊的網址小圖示；2 秒沒動就消失。</summary>
    void ShowLinkChip(Item it)
    {
        if (!playing || string.IsNullOrWhiteSpace(it.Link)) return;
        linkItem = it;
        if (linkChip == null)
        {
            var tb = new TextBlock { Text = "🔗", FontSize = 16, VerticalAlignment = VerticalAlignment.Center };
            linkChip = new Border
            {
                Background = Visuals.Solid("#F2FFFFFF"), BorderBrush = LavBrush, BorderThickness = new Thickness(1.5), CornerRadius = new CornerRadius(14),
                Padding = new Thickness(7, 2, 7, 3), Cursor = Cursors.Hand, Child = tb,
                Effect = new System.Windows.Media.Effects.DropShadowEffect { BlurRadius = 8, ShadowDepth = 1.5, Opacity = 0.3 }
            };
            linkChip.MouseLeftButtonDown += (_, e) => e.Handled = true;
            linkChip.MouseLeftButtonUp += (_, e) =>
            {
                e.Handled = true;
                var url = NormalizeUrl(linkItem?.Link);
                if (url == null) { MessageBox.Show(this, "這個超連結不是有效的網址。", "簡報白板化工具", MessageBoxButton.OK, MessageBoxImage.Information); return; }
                try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(url) { UseShellExecute = true }); } catch { }
            };
            linkTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(2) };
            linkTimer.Tick += (_, _) => HideLinkChip();
        }
        linkChip.ToolTip = it.Link;
        if (!LinkLayer.Children.Contains(linkChip)) LinkLayer.Children.Add(linkChip);
        PositionLinkChip();
        linkTimer!.Stop(); linkTimer.Start();
    }

    void PositionLinkChip()
    {
        if (linkItem == null || linkChip == null) return;
        double z = zoom;
        linkChip.LayoutTransform = new ScaleTransform(1 / z, 1 / z);
        var c = ToWorld(linkItem, linkItem.W / 2, -linkItem.H / 2);
        Canvas.SetLeft(linkChip, Math.Min(deck.W - 34 / z, Math.Max(0, c.X - 6 / z)));
        Canvas.SetTop(linkChip, Math.Max(0, c.Y - 30 / z));
    }

    void HideLinkChip()
    {
        linkTimer?.Stop();
        if (linkChip != null) LinkLayer.Children.Remove(linkChip);
        linkItem = null;
    }

    // ================= 填空遮罩 =================
    readonly HashSet<Item> coverHidden = new();

    static bool IsCover(Item it) => MathTools.Parse(it.Tag) is { Id: "cover" };

    void PlayClick(Item it)
    {
        if (IsCover(it))
        {
            if (it.Fill == null) return;   // 只有上層的方框會消失，下方的答案文字留著
            coverHidden.Add(it); if (hosts.TryGetValue(it, out var h)) h.Visibility = Visibility.Collapsed;
            HideLinkChip();
        }
        else if (MathTools.Parse(it.Tag) is { Id: "media" } t)
        {
            using var d = System.Text.Json.JsonDocument.Parse(t.Params);
            var url = d.RootElement.TryGetProperty("url", out var u) ? u.GetString() : null;
            OpenMedia(url ?? "");
        }
    }

    // ================= 遊戲：檢查答案 =================
    Border? gameChip;
    readonly List<UIElement> gameMarks = new();
    DispatcherTimer? markTimer;

    void OnPageRebuilt()
    {
        HideLinkChip();
        ClearGameMarks();
        if (gameChip != null) LinkLayer.Children.Remove(gameChip);
        if (!playing || cur == null) return;
        foreach (var kv in hosts) if (coverHidden.Contains(kv.Key)) kv.Value.Visibility = Visibility.Collapsed;
        if (!cur.Items.Any(i => i.Zone != null)) return;
        if (gameChip == null)
        {
            gameChip = new Border
            {
                Background = Visuals.Solid("#FF2BB673"), CornerRadius = new CornerRadius(20), Padding = new Thickness(18, 8, 18, 9), Cursor = Cursors.Hand,
                Child = new TextBlock { Text = "✔ 檢查答案", Foreground = Brushes.White, FontSize = 20, FontWeight = FontWeights.Bold },
                Effect = new System.Windows.Media.Effects.DropShadowEffect { BlurRadius = 10, ShadowDepth = 2, Opacity = 0.3 }
            };
            gameChip.MouseLeftButtonDown += (_, e) => e.Handled = true;
            gameChip.MouseLeftButtonUp += (_, e) => { e.Handled = true; CheckGame(); };
        }
        gameChip.LayoutTransform = new ScaleTransform(1, 1);
        Canvas.SetLeft(gameChip, deck.W - 190); Canvas.SetTop(gameChip, deck.H - 64);
        LinkLayer.Children.Add(gameChip);
    }

    void ClearGameMarks()
    {
        markTimer?.Stop();
        foreach (var m in gameMarks) LinkLayer.Children.Remove(m);
        gameMarks.Clear();
    }

    void CheckGame()
    {
        if (cur == null) return;
        ClearGameMarks();
        var zones = cur.Items.Where(i => i.Zone != null).ToList();
        int ok = 0, n = 0;
        foreach (var c in cur.Items.Where(i => i.Ans != null))
        {
            n++;
            double cx = c.X + c.W / 2, cy = c.Y + c.H / 2;
            bool good = zones.Any(z => z.Zone == c.Ans && cx >= z.X && cx <= z.X + z.W && cy >= z.Y && cy <= z.Y + z.H);
            if (good) ok++;
            var mk = new Border
            {
                Width = 30, Height = 30, CornerRadius = new CornerRadius(15), IsHitTestVisible = false,
                Background = Visuals.Solid(good ? "#FF2BB673" : "#FFE5484D"),
                Child = new TextBlock { Text = good ? "✔" : "✖", Foreground = Brushes.White, FontSize = 19, FontWeight = FontWeights.Bold, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center }
            };
            Canvas.SetLeft(mk, c.X + c.W - 15); Canvas.SetTop(mk, c.Y - 15);
            LinkLayer.Children.Add(mk); gameMarks.Add(mk);
        }
        var msg = new Border
        {
            Background = Visuals.Solid("#F2FFFFFF"), CornerRadius = new CornerRadius(18), Padding = new Thickness(20, 8, 20, 9), IsHitTestVisible = false,
            Child = new TextBlock { Text = n == 0 ? "沒有可檢查的卡片" : ok == n ? $"🎉 全部答對了！（{n}/{n}）" : $"答對 {ok} / {n}，再調整看看", FontSize = 22, FontWeight = FontWeights.Bold, Foreground = Visuals.Solid("#FF4A4458") }
        };
        Canvas.SetLeft(msg, deck.W / 2 - 150); Canvas.SetTop(msg, 14);
        LinkLayer.Children.Add(msg); gameMarks.Add(msg);
        markTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(6) };
        markTimer.Tick += (_, _) => ClearGameMarks();
        markTimer.Start();
    }

    // ================= 嵌入網頁／影片／聲音 =================
    Border? mediaHost;
    Microsoft.Web.WebView2.Wpf.WebView2? wv;

    static string? ResolveMedia(string u)
    {
        u = u.Trim().Trim('"');
        if (u.Length == 0) return null;
        var m = Regex.Match(u, @"(?:youtube\.com/watch\?(?:[^#]*&)?v=|youtu\.be/|youtube\.com/shorts/|youtube\.com/live/)([\w-]{6,})");
        if (m.Success) return $"https://www.youtube.com/embed/{m.Groups[1].Value}?autoplay=1&rel=0";
        if (File.Exists(u)) return new Uri(u).AbsoluteUri;
        if (!Regex.IsMatch(u, @"^[a-zA-Z][a-zA-Z0-9+.-]*://")) u = "https://" + u;
        return Uri.TryCreate(u, UriKind.Absolute, out var uri) && uri.Scheme is "http" or "https" or "file" ? uri.AbsoluteUri : null;
    }

    async void OpenMedia(string url)
    {
        var target = ResolveMedia(url);
        if (target == null) { MessageBox.Show(this, "這個媒體物件還沒有設定網址或檔案，請在編輯模式選取它並於右側設定。", "簡報白板化工具", MessageBoxButton.OK, MessageBoxImage.Information); return; }
        try
        {
            if (mediaHost == null)
            {
                wv = new Microsoft.Web.WebView2.Wpf.WebView2();
                var close = new Button
                {
                    Content = "✕", Width = 40, Height = 40, FontSize = 18, HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Top,
                    Margin = new Thickness(0, 6, 6, 0), Background = Visuals.Solid("#FFFFC8DD"), BorderThickness = new Thickness(0), ToolTip = "關閉播放視窗", Cursor = Cursors.Hand
                };
                close.Click += (_, _) => CloseMedia();
                var grid = new Grid { Margin = new Thickness(0, 48, 0, 0) };
                grid.Children.Add(wv);
                mediaHost = new Border
                {
                    Background = Visuals.Solid("#FF2B2740"), CornerRadius = new CornerRadius(16), HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center,
                    Child = new Grid { Children = { grid, close } }, Visibility = Visibility.Collapsed
                };
                Panel.SetZIndex(mediaHost, 60);
                StageGrid.Children.Add(mediaHost);
                var env = await Microsoft.Web.WebView2.Core.CoreWebView2Environment.CreateAsync(null, Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "簡報白板化工具", "WebView2"));
                await wv.EnsureCoreWebView2Async(env);
            }
            mediaHost.Width = Math.Max(480, StageGrid.ActualWidth * 0.76);
            mediaHost.Height = Math.Max(300, StageGrid.ActualHeight * 0.8);
            mediaHost.Visibility = Visibility.Visible;
            wv!.CoreWebView2.Navigate(target);
        }
        catch (Exception ex)
        {
            if (mediaHost != null) mediaHost.Visibility = Visibility.Collapsed;
            MessageBox.Show(this, "無法開啟播放視窗（需要 Microsoft Edge WebView2 執行階段）：\n" + ex.Message, "簡報白板化工具", MessageBoxButton.OK, MessageBoxImage.Warning);
        }
    }

    void CloseMedia()
    {
        try { wv?.CoreWebView2?.Navigate("about:blank"); } catch { }
        if (mediaHost != null) mediaHost.Visibility = Visibility.Collapsed;
        Page.Focus();
    }

    string? PickMediaFile()
    {
        var dlg = new OpenFileDialog { Title = "選擇影片或聲音檔", Filter = "影音檔案|*.mp4;*.webm;*.mkv;*.mov;*.avi;*.mp3;*.wav;*.m4a;*.ogg;*.flac|所有檔案|*.*" };
        return dlg.ShowDialog(this) == true ? dlg.FileName : null;
    }
}
