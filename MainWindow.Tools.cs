using System.Diagnostics;
using System.IO;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;

namespace MacaronBoard;

public partial class MainWindow
{
    // ================= 自動儲存與復原 =================
    static readonly string AutoDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MacaronBoard", "autosave");
    static string AutoFile => Path.Combine(AutoDir, $"{Environment.ProcessId}.mboard");
    readonly DispatcherTimer autoTimer = new() { Interval = TimeSpan.FromSeconds(20) };
    int changes, autoSaved;

    void StartAutoSave()
    {
        autoTimer.Tick += (_, _) => AutoSave();
        autoTimer.Start();
        Loaded += (_, _) => Dispatcher.BeginInvoke(OfferRecovery, DispatcherPriority.ApplicationIdle);
    }

    internal void AutoSave()
    {
        try
        {
            if (!modified) { DropAutoSave(); return; }
            if (playing || changes == autoSaved) return;   // 播放中物件位置是暫時的
            Directory.CreateDirectory(AutoDir);
            var tmp = AutoFile + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(deck, JsonOpts));
            File.Move(tmp, AutoFile, true);
            File.WriteAllText(AutoFile + ".name", docName + "\n" + projPath);
            autoSaved = changes;
        }
        catch { }   // 自動儲存失敗不打擾上課
    }

    void DropAutoSave()
    {
        autoSaved = 0;
        try { File.Delete(AutoFile); File.Delete(AutoFile + ".name"); } catch { }
    }

    static bool StillRunning(string file)
    {
        if (!int.TryParse(Path.GetFileNameWithoutExtension(file), out var pid)) return false;
        try { return Process.GetProcessById(pid).ProcessName == Process.GetCurrentProcess().ProcessName; }
        catch { return false; }
    }

    void OfferRecovery()
    {
        try
        {
            if (!Directory.Exists(AutoDir) || modified) return;
            var file = Directory.GetFiles(AutoDir, "*.mboard").Where(f => !StillRunning(f)).OrderByDescending(File.GetLastWriteTime).FirstOrDefault();
            if (file == null) return;
            var meta = File.Exists(file + ".name") ? File.ReadAllText(file + ".name").Split('\n') : Array.Empty<string>();
            var name = meta.Length > 0 && meta[0].Length > 0 ? meta[0] : "未命名白板";
            var r = MessageBox.Show(this, $"上次「{name}」沒有正常關閉（自動儲存於 {File.GetLastWriteTime(file):MM/dd HH:mm}）。\n要復原嗎？\n\n選「否」會刪除這份自動儲存。", "簡報白板化工具", MessageBoxButton.YesNo, MessageBoxImage.Question);
            if (r == MessageBoxResult.Yes) Recover(file, name, meta.Length > 1 && meta[1].Length > 0 ? meta[1] : null);
            File.Delete(file);
            File.Delete(file + ".name");
        }
        catch (Exception ex) { MessageBox.Show(this, "無法復原：\n" + ex.Message, "簡報白板化工具"); }
    }

    void Recover(string file, string name, string? project)
    {
        var d = JsonSerializer.Deserialize<Deck>(File.ReadAllText(file), JsonOpts)!;
        LoadDeck(d, project, name);
        modified = true;
        changes++;
        UpdateTitle();
        AutoSave();
    }

    // ================= 倒數計時器 =================
    Border? timerBox;
    TextBlock timerText = null!;
    Button timerGo = null!;
    readonly DispatcherTimer countdown = new() { Interval = TimeSpan.FromMilliseconds(200) };
    TimeSpan left = TimeSpan.FromMinutes(3), preset = TimeSpan.FromMinutes(3);
    DateTime endAt;

    internal void ToggleTimer()
    {
        if (timerBox == null) BuildTimer();
        else if (timerBox.Visibility == Visibility.Visible) { CloseTimer(); return; }
        timerBox!.Visibility = Visibility.Visible;
        ShowLeft();
    }

    void CloseTimer()
    {
        countdown.Stop();
        if (timerBox == null) return;
        timerBox.Visibility = Visibility.Collapsed;
        timerGo.Content = "▶ 開始";
    }

    void BuildTimer()
    {
        var pill = (Style)FindResource("Pill");
        Button Mk(string text, string bg, Action a)
        {
            var b = new Button { Style = pill, Background = (Brush)FindResource(bg), Content = text, Margin = new Thickness(3), Padding = new Thickness(11, 6, 11, 6) };
            b.Click += (_, _) => a();
            return b;
        }
        timerText = new TextBlock { FontSize = 64, FontWeight = FontWeights.Black, HorizontalAlignment = HorizontalAlignment.Center };
        var presets = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Center };
        foreach (var m in new[] { 1, 3, 5, 10 }) presets.Children.Add(Mk($"{m} 分", "LavSoft", () => SetTimer(TimeSpan.FromMinutes(m))));
        presets.Children.Add(Mk("＋30秒", "LavSoft", AddTime));
        var ctl = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Center };
        timerGo = Mk("▶ 開始", "Mint", RunOrPause);
        ctl.Children.Add(timerGo);
        ctl.Children.Add(Mk("↺ 重設", "Lemon", () => SetTimer(preset)));
        ctl.Children.Add(Mk("✕", "Pink", CloseTimer));
        timerBox = new Border
        {
            HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(0, 14, 0, 0),
            Padding = new Thickness(18, 6, 18, 12), CornerRadius = new CornerRadius(22), Background = Visuals.Solid("#F8FFFFFF"),
            Effect = (System.Windows.Media.Effects.Effect)FindResource("Shadow"),
            Child = new StackPanel { Children = { timerText, presets, ctl } }
        };
        var host = (Grid)PlayBar.Parent;
        Grid.SetRow(timerBox, Grid.GetRow(PlayBar));
        Grid.SetColumn(timerBox, Grid.GetColumn(PlayBar));
        Panel.SetZIndex(timerBox, 50);
        host.Children.Add(timerBox);
        countdown.Tick += (_, _) => Tick();
    }

    void SetTimer(TimeSpan t) { countdown.Stop(); preset = left = t; timerGo.Content = "▶ 開始"; ShowLeft(); }

    void AddTime()
    {
        if (countdown.IsEnabled) endAt = endAt.AddSeconds(30);
        left += TimeSpan.FromSeconds(30);
        ShowLeft();
    }

    void RunOrPause()
    {
        if (countdown.IsEnabled) { countdown.Stop(); left = endAt - DateTime.UtcNow; timerGo.Content = "▶ 繼續"; return; }
        if (left <= TimeSpan.Zero) left = preset;
        endAt = DateTime.UtcNow + left;
        countdown.Start();
        timerGo.Content = "⏸ 暫停";
        ShowLeft();
    }

    void Tick()
    {
        left = endAt - DateTime.UtcNow;
        if (left <= TimeSpan.Zero)
        {
            left = TimeSpan.Zero;
            countdown.Stop();
            timerGo.Content = "▶ 開始";
            Task.Run(() => { for (int i = 0; i < 4; i++) { Console.Beep(1200, 250); Thread.Sleep(120); } });
        }
        ShowLeft();
    }

    void ShowLeft()
    {
        var s = (int)Math.Ceiling(left.TotalSeconds);
        timerText.Text = $"{s / 60:00}:{s % 60:00}";
        timerText.Foreground = Visuals.Solid(s == 0 ? "#FFE5484D" : s <= 10 ? "#FFFF9F68" : "#FF4A4458");
    }
}
