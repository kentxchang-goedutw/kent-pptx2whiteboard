using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Threading;

namespace MacaronBoard;

public partial class MainWindow
{
    // ================= 播放畫面上的投票 =================
    Border? pollCard;
    StackPanel pollBody = null!;
    TextBlock pollTitle = null!;
    readonly TranslateTransform pollShift = new();
    readonly DispatcherTimer pollTimer = new() { Interval = TimeSpan.FromSeconds(1) };
    enum PollView { Choose, Voting, Result }
    PollView pollView;
    static readonly string[][] PlayPollKinds = { new[] { "○", "✕" }, new[] { "A", "B", "C", "D" }, new[] { "1", "2", "3", "4" } };

    internal void TogglePlayPoll()
    {
        if (pollCard?.Visibility == Visibility.Visible) { ClosePlayPoll(); return; }
        try
        {
            classSrv ??= new ClassServer(System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "簡報白板化工具", "課堂"));
            if (!classSrv.Running && classSrv.Start() is { } err) throw new InvalidOperationException(err);
        }
        catch (Exception ex)
        {
            MessageBox.Show(this, "無法啟動課堂伺服器：\n" + ex.Message, "簡報白板化工具", MessageBoxButton.OK, MessageBoxImage.Warning);
            return;
        }
        if (pollCard == null) BuildPollCard();
        pollCard!.Visibility = Visibility.Visible;
        pollView = PollView.Choose;
        DrawPollCard();
        pollTimer.Start();
    }

    void ClosePlayPoll()
    {
        pollTimer.Stop();
        if (pollCard == null || pollCard.Visibility != Visibility.Visible) return;
        pollCard.Visibility = Visibility.Collapsed;
        if (classSrv is { PollOpen: true }) classSrv.StopPoll();
    }

    Button PollButton(string text, string bg, Action a)
    {
        var b = new Button { Style = (Style)FindResource("Pill"), Background = (Brush)FindResource(bg), Content = text, Margin = new Thickness(3), Padding = new Thickness(12, 7, 12, 7) };
        b.Click += (_, _) => a();
        return b;
    }

    void BuildPollCard()
    {
        pollTitle = new TextBlock { FontSize = 17, FontWeight = FontWeights.Bold, VerticalAlignment = VerticalAlignment.Center };
        var close = PollButton("✕", "Pink", ClosePlayPoll);
        DockPanel.SetDock(close, Dock.Right);
        var head = new DockPanel { Background = Brushes.Transparent, Cursor = Cursors.SizeAll, ToolTip = "拖曳這裡可移動" };
        head.Children.Add(close);
        head.Children.Add(pollTitle);
        Point from = default;
        head.MouseLeftButtonDown += (_, e) => { from = e.GetPosition(this) - new Vector(pollShift.X, pollShift.Y); head.CaptureMouse(); };
        head.MouseMove += (_, e) => { if (head.IsMouseCaptured) { var v = e.GetPosition(this) - from; (pollShift.X, pollShift.Y) = (v.X, v.Y); } };
        head.MouseLeftButtonUp += (_, _) => head.ReleaseMouseCapture();
        pollBody = new StackPanel { Margin = new Thickness(0, 6, 0, 0) };
        pollCard = new Border
        {
            Width = 340, HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(0, 56, 18, 0),
            Padding = new Thickness(16, 10, 16, 14), CornerRadius = new CornerRadius(20), Background = Visuals.Solid("#F8FFFFFF"),
            Effect = (System.Windows.Media.Effects.Effect)FindResource("Shadow"), RenderTransform = pollShift,
            Child = new StackPanel { Children = { head, pollBody } }
        };
        var host = (Grid)PlayBar.Parent;
        Grid.SetRow(pollCard, Grid.GetRow(PlayBar));
        Grid.SetColumn(pollCard, Grid.GetColumn(PlayBar));
        Panel.SetZIndex(pollCard, 49);
        host.Children.Add(pollCard);
        pollTimer.Tick += (_, _) => { if (pollView == PollView.Voting) DrawPollCard(); };
    }

    void DrawPollCard()
    {
        var srv = classSrv!;
        var p = srv.Poll();
        pollBody.Children.Clear();
        TextBlock Note(string text, double size = 13) => new() { Text = text, FontSize = size, TextWrapping = TextWrapping.Wrap, TextAlignment = TextAlignment.Center, Margin = new Thickness(0, 4, 0, 6), Foreground = (Brush)FindResource("Sub") };
        var row = new WrapPanel { HorizontalAlignment = HorizontalAlignment.Center };
        if (pollView == PollView.Choose)
        {
            pollTitle.Text = "🗳 投票";
            foreach (var (kind, bg) in PlayPollKinds.Zip(new[] { "Pink", "Lemon", "Peach" }))
                row.Children.Add(PollButton(string.Join(" ", kind), bg, () => { srv.StartPoll(kind); pollView = PollView.Voting; DrawPollCard(); }));
            pollBody.Children.Add(row);
            var url = ClassServer.LocalAddresses().Select(ip => $"http://{ip}:{srv.Port}").FirstOrDefault();
            if (srv.Students().Count(s => s.Online) == 0 && url != null) pollBody.Children.Add(Note("還沒有學生連線。iPad 請開：" + url));
        }
        else if (pollView == PollView.Voting)
        {
            pollTitle.Text = "● 投票中";
            var online = srv.Students().Where(s => s.Online).Select(s => s.Name).ToHashSet();
            var count = Note($"已投 {p.Votes.Count} ／ {online.Union(p.Votes.Keys).Count()} 人", 30);
            count.FontWeight = FontWeights.Bold;
            pollBody.Children.Add(count);
            row.Children.Add(PollButton("📊 公布結果", "Mint", () => { srv.StopPoll(); pollView = PollView.Result; DrawPollCard(); }));
            pollBody.Children.Add(row);
        }
        else
        {
            pollTitle.Text = $"投票結果（{p.Votes.Count} 人）";
            pollBody.Children.Add(ClassroomPanel.PollChart(p, 22, srv.PollAnswer, i => { srv.SetPollAnswer(srv.PollAnswer == i ? -1 : i); DrawPollCard(); }));
            pollBody.Children.Add(Note("點一個選項標為正解（再點一次取消）"));
            row.Children.Add(PollButton("下一題", "Lemon", () => { pollView = PollView.Choose; DrawPollCard(); }));
            pollBody.Children.Add(row);
        }
    }
}
