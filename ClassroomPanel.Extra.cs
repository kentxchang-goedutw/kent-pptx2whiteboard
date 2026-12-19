using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;

namespace MacaronBoard;

public partial class ClassroomPanel
{
    Button Pill(string text, string bg, Action a, string? tip = null)
    {
        var b = new Button { Style = (Style)Application.Current.FindResource("Pill"), Background = B(bg), Content = text, ToolTip = tip, Margin = new Thickness(0, 0, 6, 0), Padding = new Thickness(12, 8, 12, 8) };
        b.Click += (_, _) => a();
        return b;
    }

    // ================= 作品比較投影 =================
    readonly List<string> comparing = new();

    CheckBox CompareBox(string owner)
    {
        var cb = new CheckBox { Content = "比較", IsChecked = comparing.Contains(owner), FontSize = 12, Margin = new Thickness(2, 6, 0, 0) };
        cb.Click += (_, _) =>
        {
            if (cb.IsChecked != true) comparing.Remove(owner);
            else if (comparing.Count < 4) comparing.Add(owner);
            else { cb.IsChecked = false; MessageBox.Show(Win, "最多一次比較 4 份。", "簡報白板化工具"); }
            UpdateCompareBtn();
        };
        return cb;
    }

    void UpdateCompareBtn() => BtnCompare.Content = comparing.Count > 0 ? $"🖼 投影比較（{comparing.Count}）" : "🖼 投影比較";

    void BtnCompare_Click(object s, RoutedEventArgs e)
    {
        if (curA == null) return;
        if (comparing.Count < 2) { MessageBox.Show(Win, "請先在作品下方勾選 2～4 份「比較」。", "簡報白板化工具"); return; }
        var w = BuildCompare(curA, comparing.ToList(), pageSel);
        w.Owner = Win;
        w.ShowDialog();
    }

    internal Window BuildCompare(Assignment a, List<string> owners, int page)
    {
        bool names = false;   // 預設不顯示姓名
        var w = new Window { Title = "作品比較", WindowStyle = WindowStyle.None, WindowState = WindowState.Maximized, Background = B("Bg"), FontFamily = FontFamily, ShowInTaskbar = false };
        var title = new TextBlock { FontSize = 17, FontWeight = FontWeights.Bold, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(10, 0, 0, 0) };
        var grid = new System.Windows.Controls.Primitives.UniformGrid { Columns = 2 };
        void Render()
        {
            grid.Children.Clear();
            grid.Rows = owners.Count > 2 ? 2 : 1;
            for (int i = 0; i < owners.Count; i++)
            {
                var img = new Image { Stretch = Stretch.Uniform };
                try { img.Source = LargePage(a, owners[i], page); } catch { }
                var cell = new DockPanel { Margin = new Thickness(8) };
                var label = new TextBlock { Text = names ? owners[i] : $"作品 {(char)('A' + i)}", FontSize = 22, FontWeight = FontWeights.Bold, HorizontalAlignment = HorizontalAlignment.Center, Margin = new Thickness(0, 0, 0, 4) };
                DockPanel.SetDock(label, Dock.Top);
                cell.Children.Add(label);
                cell.Children.Add(img);
                grid.Children.Add(cell);
            }
            title.Text = $"{a.Title}　·　第 {page + 1} / {a.Pages.Count} 頁";
        }
        void Move(int d) { page = Math.Clamp(page + d, 0, a.Pages.Count - 1); Render(); }
        var bar = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 0, 6) };
        bar.Children.Add(Pill("◀ 上一頁", "LavSoft", () => Move(-1)));
        bar.Children.Add(Pill("下一頁 ▶", "LavSoft", () => Move(1)));
        bar.Children.Add(Pill("👤 顯示／隱藏姓名", "Sky", () => { names = !names; Render(); }));
        bar.Children.Add(Pill("✕ 關閉", "Pink", () => w.Close(), "Esc"));
        bar.Children.Add(title);
        var root = new DockPanel { Margin = new Thickness(14) };
        DockPanel.SetDock(bar, Dock.Top);
        root.Children.Add(bar);
        root.Children.Add(grid);
        w.Content = root;
        w.PreviewKeyDown += (_, e) => { if (e.Key == Key.Escape) w.Close(); else if (e.Key == Key.Left) Move(-1); else if (e.Key == Key.Right) Move(1); };
        Render();
        return w;
    }

    // ================= 即時投票 =================
    static readonly string[][] PollKinds = { new[] { "○", "✕" }, new[] { "A", "B", "C", "D" }, new[] { "1", "2", "3", "4" } };
    static readonly string[] PollBars = { "#FFFF9EBB", "#FF8EC9F5", "#FF8ED9B8", "#FFF5CF66", "#FFC3B0F0" };
    string pollSig = "";

    void StartPoll(int kind) { srv.StartPoll(PollKinds[kind]); pollSig = ""; RefreshLive(); }
    void BtnPoll0_Click(object s, RoutedEventArgs e) => StartPoll(0);
    void BtnPoll1_Click(object s, RoutedEventArgs e) => StartPoll(1);
    void BtnPoll2_Click(object s, RoutedEventArgs e) => StartPoll(2);
    void BtnPollStop_Click(object s, RoutedEventArgs e) { srv.StopPoll(); pollSig = ""; RefreshLive(); }

    /// <param name="answer">正解（打 ✔）；pick 不為 null 時可點一列指定正解。</param>
    internal static StackPanel PollChart((string[] Opts, Dictionary<string, int> Votes) p, double size, int answer = -1, Action<int>? pick = null)
    {
        var panel = new StackPanel();
        int max = Math.Max(1, p.Opts.Select((_, i) => p.Votes.Count(v => v.Value == i)).DefaultIfEmpty(0).Max());
        for (int i = 0; i < p.Opts.Length; i++)
        {
            int n = p.Votes.Count(v => v.Value == i);
            var row = new Grid { Margin = new Thickness(0, size * 0.25, 0, size * 0.25) };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(size * 2.6) });
            row.ColumnDefinitions.Add(new ColumnDefinition());
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(size * 3) });
            row.Children.Add(new TextBlock { Text = i == answer ? "✔" + p.Opts[i] : p.Opts[i], FontSize = size, FontWeight = FontWeights.Bold, VerticalAlignment = VerticalAlignment.Center });
            var bar = new Grid { Height = size * 1.3 };
            bar.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(n, GridUnitType.Star) });
            bar.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(max - n, GridUnitType.Star) });
            bar.Children.Add(new Border { CornerRadius = new CornerRadius(8), Background = Visuals.Solid(PollBars[i % PollBars.Length]) });
            Grid.SetColumn(bar, 1);
            row.Children.Add(bar);
            var count = new TextBlock { Text = $"{n} 人", FontSize = size * 0.9, VerticalAlignment = VerticalAlignment.Center, HorizontalAlignment = HorizontalAlignment.Right };
            Grid.SetColumn(count, 2);
            row.Children.Add(count);
            if (pick != null)
            {
                int k = i;
                row.Background = Brushes.Transparent;   // 整列都能點
                row.Cursor = Cursors.Hand;
                row.MouseLeftButtonUp += (_, _) => pick(k);
            }
            if (answer >= 0 && i != answer) row.Opacity = 0.4;
            panel.Children.Add(row);
        }
        return panel;
    }

    StackPanel? pollBig;

    void RefreshPoll()
    {
        var p = srv.Poll();
        var sig = srv.PollId + ":" + srv.PollOpen + ":" + srv.PollAnswer + ":" + string.Join(",", p.Votes.Select(v => v.Key + v.Value));
        if (sig == pollSig) return;
        pollSig = sig;
        PollStatus.Text = p.Opts.Length == 0 ? "選一種題型開始投票" : $"{(srv.PollOpen ? "● 投票中" : "投票已結束")}　{p.Votes.Count} 人已投";
        PollHost.Children.Clear();
        if (p.Opts.Length > 0) PollHost.Children.Add(PollChart(p, 17, srv.PollAnswer));
        if (pollBig != null) { pollBig.Children.Clear(); pollBig.Children.Add(PollChart(p, 36, srv.PollAnswer)); }
    }

    void BtnPollBig_Click(object s, RoutedEventArgs e)
    {
        var p = srv.Poll();
        if (p.Opts.Length == 0) return;
        var w = new Window { Title = "投票結果", Owner = Win, Width = 900, Height = 620, WindowStartupLocation = WindowStartupLocation.CenterOwner, Background = B("Card"), FontFamily = FontFamily };
        pollBig = new StackPanel { Margin = new Thickness(40), VerticalAlignment = VerticalAlignment.Center };
        pollBig.Children.Add(PollChart(p, 36, srv.PollAnswer));
        w.Content = pollBig;
        w.Closed += (_, _) => pollBig = null;
        w.PreviewKeyDown += (_, a) => { if (a.Key == Key.Escape) w.Close(); };
        w.Show();
    }
}
