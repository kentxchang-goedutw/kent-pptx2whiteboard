using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using Microsoft.Win32;

namespace MacaronBoard;

public sealed class SlideVM : INotifyPropertyChanged
{
    ImageSource? thumb;
    int number;
    public Slide Slide { get; }
    public double ThumbH { get; }
    public ImageSource? Thumb { get => thumb; set { thumb = value; PropertyChanged?.Invoke(this, new(nameof(Thumb))); } }
    public int Number { get => number; set { number = value; PropertyChanged?.Invoke(this, new(nameof(Number))); } }
    public SlideVM(Slide s, double thumbH) { Slide = s; ThumbH = thumbH; }
    public event PropertyChangedEventHandler? PropertyChanged;
}

public sealed record FontItem(string Display, string Name, FontFamily Family);

public enum Tool { Select, Pen, Highlighter, Eraser, Text, Rect, Ellipse, Line, Arrow }

public partial class MainWindow : Window
{
    static readonly JsonSerializerOptions JsonOpts = new()
    {
        Converters = { new JsonStringEnumConverter() },
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };

    static readonly string[] FillPal =
    {
        "#FFFFC8DD", "#FFFFAFCC", "#FFCDB4DB", "#FFBDB2FF", "#FFA2D2FF", "#FFBDE0FE", "#FFB5EAD7",
        "#FFCAFFBF", "#FFFDFFB6", "#FFFFD6A5", "#FFFFADAD", "#FFFFFFFF", "#FFE8E4EE", "#FF4A4458"
    };
    static readonly string[] DeepPal =
    {
        "#FF4A4458", "#FFFF7096", "#FFFF9F68", "#FFF5C542", "#FF4FC9A0", "#FF5AA9E6", "#FF9B87E5", "#FFFFFFFF"
    };

    Deck deck = new();
    readonly ObservableCollection<SlideVM> vms = new();
    Slide? cur;
    string? projPath;
    string docName = "未命名白板";
    bool modified, suppressList, uiSync;
    string penColor = DeepPal[0];
    double penWidth = 5;
    readonly DispatcherTimer thumbTimer = new() { Interval = TimeSpan.FromMilliseconds(600) };
    readonly Dictionary<Tool, List<RadioButton>> toolBtns = new();
    readonly List<Button> penSwatchBtns = new();
    TextBlock playLabel = null!;
    DateTime penClosedAt;
    List<FontItem> fontItems = new();
    double eraserSize = 16;
    bool eraserPartial;

    ClassServer? classSrv;
    ClassroomPanel? classPanel;
    bool classOpen;

    internal Deck DeckForClass { get { CommitEdit(); return deck; } }
    internal int CurrentIndex => Math.Max(0, deck.Slides.IndexOf(cur!));
    internal IReadOnlyList<SlideVM> Thumbs => vms;

    internal void LoadExternalDeck(Deck d, string name)
    {
        if (playing) EndPlay();
        if (!ConfirmDiscard()) return;
        if (d.Slides.Count == 0) d.Slides.Add(Deck.BlankSlide());
        LoadDeck(d, null, name);
        HideClass();
    }

    void BtnClass_Click(object s, RoutedEventArgs e)
    {
        if (classOpen) HideClass(); else ShowClass();
    }

    void ShowClass()
    {
        try
        {
            classSrv ??= new ClassServer(System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "簡報白板化工具", "課堂"));
            if (classPanel == null) { classPanel = new ClassroomPanel(this, classSrv); ClassHost.Child = classPanel; }
        }
        catch (Exception ex)
        {
            MessageBox.Show(this, "無法開啟課堂功能：\n" + ex.Message, "簡報白板化工具", MessageBoxButton.OK, MessageBoxImage.Warning);
            return;
        }
        double w = ((FrameworkElement)ClassHost.Parent).ActualWidth;
        ClassHost.Width = w;
        ClassHost.Visibility = Visibility.Visible;
        classOpen = true;
        classPanel.Refresh();
        ClassShift.X = w;
        SlideClass(0);
    }

    internal void HideClass()
    {
        if (!classOpen) return;
        classOpen = false;
        SlideClass(ClassHost.ActualWidth, () => { if (!classOpen) ClassHost.Visibility = Visibility.Collapsed; });
    }

    void SlideClass(double to, Action? done = null)
    {
        var an = new System.Windows.Media.Animation.DoubleAnimation(to, TimeSpan.FromMilliseconds(280))
        { EasingFunction = new System.Windows.Media.Animation.CubicEase { EasingMode = System.Windows.Media.Animation.EasingMode.EaseInOut } };
        if (done != null) an.Completed += (_, _) => done();
        ClassShift.BeginAnimation(TranslateTransform.XProperty, an);
    }

    public MainWindow()
    {
        InitializeComponent();
        Application.Current.ShutdownMode = ShutdownMode.OnMainWindowClose;
        SlideList.ItemsSource = vms;
        var zh = System.Windows.Markup.XmlLanguage.GetLanguage("zh-tw");
        fontItems = Fonts.SystemFontFamilies
            .Select(f => new FontItem(f.FamilyNames.TryGetValue(zh, out var n) ? n : f.Source, f.Source, f))
            .OrderBy(f => f.Display, StringComparer.CurrentCulture).ToList();
        FontBox.ItemsSource = fontItems;
        BuildToolbar();
        BuildPlayBar();
        BuildSwatchPanels();
        foreach (var (label, partial) in new[] { ("整筆擦除", false), ("局部擦除", true) })
        {
            var rb = new RadioButton { Style = (Style)FindResource("ToolToggle"), GroupName = "eraserMode", IsChecked = partial == eraserPartial, ToolTip = partial ? "點到哪擦到哪" : "碰到的筆跡整條擦掉" };
            var tb = new TextBlock { Text = label, FontSize = 12.5, Margin = new Thickness(6, 0, 6, 0) };
            tb.SetBinding(TextBlock.ForegroundProperty, new System.Windows.Data.Binding("Foreground") { Source = rb });
            rb.Content = tb;
            rb.Click += (_, _) => eraserPartial = partial;
            EraserModes.Children.Add(rb);
        }
        PenPopup.Closed += (_, _) => penClosedAt = DateTime.Now;
        EraserPopup.Closed += (_, _) => penClosedAt = DateTime.Now;
        FilePopup.Closed += (_, _) => penClosedAt = DateTime.Now;
        thumbTimer.Tick += (_, _) => { thumbTimer.Stop(); RefreshCurrentThumb(); };
        burstTimer.Tick += (_, _) => EndBurst();
        LoadDeck(new Deck { Slides = { Deck.BlankSlide() } }, null, "未命名白板");
        SetTool(Tool.Select);
        StartAutoSave();
        var args = Environment.GetCommandLineArgs();
        if (args.Length > 1 && File.Exists(args[1])) Loaded += (_, _) => OpenPath(args[1]);
    }

    // ================= 建立介面 =================
    RadioButton MakeToolButton(Tool t, string icon, string label, string group)
    {
        var rb = new RadioButton { Style = (Style)FindResource("ToolToggle"), GroupName = group, ToolTip = label };
        var iconTb = new TextBlock { Text = icon, FontSize = 18, HorizontalAlignment = HorizontalAlignment.Center };
        var labelTb = new TextBlock { Text = label, FontSize = 11.5, HorizontalAlignment = HorizontalAlignment.Center, Margin = new Thickness(0, 1, 0, 0) };
        // 文字顏色跟著按鈕走（選取時變白）
        foreach (var tb in new[] { iconTb, labelTb }) tb.SetBinding(TextBlock.ForegroundProperty, new System.Windows.Data.Binding("Foreground") { Source = rb });
        rb.Content = new StackPanel { Children = { iconTb, labelTb } };
        rb.Click += (_, _) =>
        {
            SetTool(t);
            if (t is Tool.Pen or Tool.Highlighter) TogglePopup(PenPopup, rb);
            else if (t == Tool.Eraser) TogglePopup(EraserPopup, rb);
        };
        if (!toolBtns.TryGetValue(t, out var list)) toolBtns[t] = list = new();
        list.Add(rb);
        return rb;
    }

    Button MakeActionButton(string icon, string label, string tip, Action a)
    {
        var b = new Button
        {
            Style = (Style)FindResource("Pill"), Background = Brushes.Transparent, Padding = new Thickness(5, 6, 5, 6), Margin = new Thickness(1, 0, 1, 0), ToolTip = tip,
            Content = new StackPanel
            {
                Children =
                {
                    new TextBlock { Text = icon, FontSize = 18, HorizontalAlignment = HorizontalAlignment.Center },
                    new TextBlock { Text = label, FontSize = 11.5, HorizontalAlignment = HorizontalAlignment.Center, Margin = new Thickness(0, 1, 0, 0) }
                }
            }
        };
        b.Click += (_, _) => a();
        return b;
    }

    void TogglePopup(System.Windows.Controls.Primitives.Popup pop, UIElement target)
    {
        if ((DateTime.Now - penClosedAt).TotalMilliseconds < 250) return;   // 這次點擊其實是在關閉選單
        pop.PlacementTarget = target;
        pop.Placement = playing && !ReferenceEquals(pop, FilePopup) ? System.Windows.Controls.Primitives.PlacementMode.Left : System.Windows.Controls.Primitives.PlacementMode.Bottom;
        pop.IsOpen = true;
    }

    void FileBtn_Click(object s, RoutedEventArgs e) => TogglePopup(FilePopup, FileBtn);
    void EraserSize_Changed(object s, RoutedPropertyChangedEventArgs<double> e) => eraserSize = e.NewValue;

    async void BtnExport_Click(object s, RoutedEventArgs e)
    {
        CommitEdit();
        var dlg = new SaveFileDialog { Title = "匯出 PDF", Filter = "PDF 文件 (*.pdf)|*.pdf", FileName = docName };
        if (dlg.ShowDialog(this) != true) return;
        try
        {
            Mouse.OverrideCursor = Cursors.Wait;
            var pages = new List<PdfWriter.PageImage>();
            int pxW = 1920;
            foreach (var sl in deck.Slides)
            {
                var bmp = Visuals.RenderPage(sl, deck.W, deck.H, pxW);
                var enc = new JpegBitmapEncoder { QualityLevel = 90 };
                enc.Frames.Add(BitmapFrame.Create(bmp));
                using var ms = new MemoryStream();
                enc.Save(ms);
                pages.Add(new PdfWriter.PageImage(ms.ToArray(), bmp.PixelWidth, bmp.PixelHeight, deck.W * 0.75, deck.H * 0.75));
                await Task.Yield();
            }
            PdfWriter.Write(dlg.FileName, pages);
            MessageBox.Show(this, $"已匯出 {pages.Count} 頁：\n{dlg.FileName}", "簡報白板化工具", MessageBoxButton.OK, MessageBoxImage.Information);
        }
        catch (Exception ex)
        {
            MessageBox.Show(this, "匯出失敗：\n" + ex.Message, "簡報白板化工具", MessageBoxButton.OK, MessageBoxImage.Warning);
        }
        finally { Mouse.OverrideCursor = null; }
    }

    void BuildToolbar()
    {
        var p = ToolsPanel.Children;
        SizeChanged += (_, _) => TitleBlock.Visibility = ActualWidth < 1500 ? Visibility.Collapsed : Visibility.Visible;   // 窄視窗讓位給工具列（檔名在視窗標題仍看得到）
        p.Add(MakeActionButton("↶", "復原", "復原 (Ctrl+Z)", Undo));
        p.Add(MakeActionButton("↷", "重做", "重做 (Ctrl+Y)", Redo));
        p.Add(new Border { Width = 1, Background = (Brush)FindResource("Divider"), Margin = new Thickness(6, 4, 6, 4) });
        p.Add(MakeToolButton(Tool.Select, "🖐", "選取", "edit"));
        p.Add(MakeToolButton(Tool.Pen, "🖊", "畫筆", "edit"));
        p.Add(MakeToolButton(Tool.Highlighter, "🖍", "螢光筆", "edit"));
        p.Add(MakeToolButton(Tool.Eraser, "🧽", "橡皮擦", "edit"));
        p.Add(new Border { Width = 1, Background = (Brush)FindResource("Divider"), Margin = new Thickness(6, 4, 6, 4) });
        p.Add(MakeToolButton(Tool.Text, "🔤", "文字", "edit"));
        p.Add(MakeToolButton(Tool.Rect, "▭", "矩形", "edit"));
        p.Add(MakeToolButton(Tool.Ellipse, "◯", "圓形", "edit"));
        p.Add(MakeToolButton(Tool.Line, "╱", "直線", "edit"));
        p.Add(MakeToolButton(Tool.Arrow, "➜", "箭頭", "edit"));
        p.Add(MakeActionButton("🖼", "圖片", "插入圖片", InsertImage));
        p.Add(MakeActionButton("◐", "圓形遮罩", "插入圓形遮罩（聚光燈）：圓內清楚，圓外變暗", InsertMask));
        mathBtn = MakeActionButton("📐", "教學工具箱", "量角器、尺、分數教具、圖表…", ToggleMathPanel);
        p.Add(mathBtn);
        p.Add(MakeActionButton("▦", "拼圖格線", "顯示公分格線並自動吸附，拼好後可合併成複合圖形出面積題", ToggleGrid));
        p.Add(MakeActionButton("📝", "快速出題", "一行一個，做成排序題或文字框", ShowQuickDialog));
    }

    void BuildPlayBar()
    {
        var pill = (Style)FindResource("Pill");
        Button Mk(string text, Brush bg, Action a, string tip, Thickness? margin = null)
        {
            var b = new Button { Style = pill, Background = bg, Content = text, ToolTip = tip, Padding = new Thickness(11, 7, 11, 7) };
            if (margin != null) b.Margin = margin.Value;
            b.Click += (_, _) => a();
            return b;
        }
        PlayPanel.Children.Add(Mk("◀", (Brush)FindResource("LavSoft"), () => GoSlide(-1), "上一頁"));
        playLabel = new TextBlock { Text = "1 / 1", MinWidth = 54, TextAlignment = TextAlignment.Center, VerticalAlignment = VerticalAlignment.Center, FontWeight = FontWeights.SemiBold };
        PlayPanel.Children.Add(playLabel);
        PlayPanel.Children.Add(Mk("▶", (Brush)FindResource("LavSoft"), () => GoSlide(1), "下一頁"));

        PlayPanel.Children.Add(Mk("⏱", (Brush)FindResource("Lemon"), ToggleTimer, "倒數計時器", new Thickness(10, 0, 0, 0)));
        PlayPanel.Children.Add(Mk("🗳 投票", (Brush)FindResource("Mint"), TogglePlayPoll, "學生 iPad 作答，頁面照樣顯示", new Thickness(6, 0, 0, 0)));

        var tp = PlayToolsPanel.Children;
        var gap = new Thickness(0, 3, 0, 3);
        tp.Add(MakeToolButton(Tool.Select, "🖐", "移動", "play"));
        tp.Add(MakeToolButton(Tool.Pen, "🖊", "畫筆", "play"));
        tp.Add(MakeToolButton(Tool.Highlighter, "🖍", "螢光筆", "play"));
        tp.Add(MakeToolButton(Tool.Eraser, "🧽", "橡皮擦", "play"));
        tp.Add(new Border { Height = 1, Background = (Brush)FindResource("Divider"), Margin = new Thickness(0, 6, 0, 6) });
        tp.Add(Mk("清除筆跡", (Brush)FindResource("Sky"), ClearInk, "清除這一頁的所有筆跡", gap));
        tp.Add(Mk("重置本頁", (Brush)FindResource("Lemon"), ResetPageMoves, "把這一頁被移動的物件放回原位", gap));
        tp.Add(Mk("✕ 結束", (Brush)FindResource("Pink"), EndPlay, "結束播放 (Esc)", gap));
    }

    Button MakeSwatch(string? hex, Action<string?> pick, string tip)
    {
        var b = new Button
        {
            Style = (Style)FindResource("Swatch"), ToolTip = tip,
            Background = hex == null ? Brushes.White : Visuals.Solid(hex)
        };
        if (hex == null) b.Content = new TextBlock { Text = "⊘", FontSize = 14, Foreground = (Brush)FindResource("Sub") };
        b.Click += (_, _) => pick(hex);
        return b;
    }

    void AddPenSwatches(Panel panel)
    {
        foreach (var hex in DeepPal)
        {
            var b = MakeSwatch(hex, h => { penColor = h!; MarkPenSwatch(); }, "筆的顏色");
            b.Tag = hex;
            penSwatchBtns.Add(b);
            panel.Children.Add(b);
        }
    }

    void MarkPenSwatch()
    {
        foreach (var b in penSwatchBtns)
            b.Content = (string)b.Tag == penColor
                ? new TextBlock { Text = "✓", FontSize = 13, FontWeight = FontWeights.Bold, Foreground = penColor == "#FFFFFFFF" ? Brushes.Gray : Brushes.White }
                : null;
    }

    void BuildSwatchPanels()
    {
        AddPenSwatches(PenSwatches);
        MarkPenSwatch();
        foreach (var h in FillPal) BgSwatches.Children.Add(MakeSwatch(h, ApplyBg, "背景色"));
        FillSwatches.Children.Add(MakeSwatch(null, ApplyFill, "無填色"));
        foreach (var h in FillPal) FillSwatches.Children.Add(MakeSwatch(h, ApplyFill, "填色"));
        StrokeSwatches.Children.Add(MakeSwatch(null, ApplyStroke, "無線條"));
        foreach (var h in DeepPal.Concat(new[] { "#FFB8A9E8", "#FFFFAFCC" })) StrokeSwatches.Children.Add(MakeSwatch(h, ApplyStroke, "線條色"));
        foreach (var h in DeepPal) TextSwatches.Children.Add(MakeSwatch(h, ApplyTextColor, "文字色"));
    }

    // ================= 工具 =================
    void SetTool(Tool t)
    {
        CommitEdit();
        tool = t;
        if (t != Tool.Eraser) HideEraserRing();
        foreach (var kv in toolBtns)
            foreach (var rb in kv.Value) rb.IsChecked = kv.Key == t;
        Page.Cursor = t switch
        {
            Tool.Select => Cursors.Arrow, Tool.Eraser => Cursors.None, Tool.Pen or Tool.Highlighter => Cursors.Pen, Tool.Text => Cursors.IBeam, _ => Cursors.Cross
        };
        UpdateAdorner();
    }

    void PenSize_Changed(object sender, RoutedPropertyChangedEventArgs<double> e) => penWidth = e.NewValue;

    // ================= 檔案 =================
    static string FileLabelOf(string path) => System.IO.Path.GetFileNameWithoutExtension(path);

    void UpdateTitle()
    {
        Title = $"簡報白板化工具 — {docName}{(modified ? " *" : "")}";
        FileLabel.Text = docName + (modified ? "（未儲存）" : "");
    }

    // ---- 復原／重做：每次變更前後各拍一張整份白板的快照（圖片位元組共用，所以很便宜）----
    sealed record UState(List<(Slide S, FillSpec? Bg, List<Item> Items)> Slides);
    readonly List<UState> undoStack = new(), redoStack = new();
    UState? lastState;
    bool burst;
    readonly DispatcherTimer burstTimer = new() { Interval = TimeSpan.FromMilliseconds(700) };

    UState Capture() => new(deck.Slides.Select(s => (s, s.Bg?.Clone(), s.Items.Select(i => i.Clone()).ToList())).ToList());

    void ResetUndo()
    {
        undoStack.Clear();
        redoStack.Clear();
        burst = false;
        lastState = Capture();
    }

    void PushUndo()
    {
        if (lastState == null) return;
        undoStack.Add(lastState);
        if (undoStack.Count > 80) undoStack.RemoveAt(0);
        redoStack.Clear();
    }

    void EndBurst()
    {
        burstTimer.Stop();
        if (!burst) return;
        burst = false;
        lastState = Capture();
    }

    /// <param name="merge">連續的小變更（橡皮擦、滑桿）合併成一次復原。</param>
    void Dirty(bool merge = false)
    {
        modified = true;
        changes++;
        UpdateTitle();
        thumbTimer.Stop();
        thumbTimer.Start();
        if (playing) return;
        if (merge)
        {
            if (!burst) { PushUndo(); burst = true; }
            burstTimer.Stop();
            burstTimer.Start();
            return;
        }
        EndBurst();
        PushUndo();
        lastState = Capture();
    }

    void RestoreState(UState st)
    {
        CommitEdit();
        var keep = cur;
        deck.Slides.Clear();
        foreach (var (sl, bg, items) in st.Slides)
        {
            sl.Bg = bg?.Clone();
            sl.Items = items.Select(i => i.Clone()).ToList();
            deck.Slides.Add(sl);
        }
        double th = 172 * deck.H / deck.W;
        vms.Clear();
        for (int i = 0; i < deck.Slides.Count; i++) vms.Add(new SlideVM(deck.Slides[i], th) { Number = i + 1 });
        int idx = keep == null ? 0 : deck.Slides.IndexOf(keep);
        ShowSlide(idx < 0 ? 0 : idx);
        _ = BuildThumbsAsync(deck);
        modified = true;
        changes++;
        UpdateTitle();
    }

    void Undo()
    {
        if (playing) return;
        EndBurst();
        if (undoStack.Count == 0 || lastState == null) return;
        var prev = undoStack[^1];
        undoStack.RemoveAt(undoStack.Count - 1);
        redoStack.Add(lastState);
        RestoreState(prev);
        lastState = prev;
    }

    void Redo()
    {
        if (playing) return;
        EndBurst();
        if (redoStack.Count == 0 || lastState == null) return;
        var next = redoStack[^1];
        redoStack.RemoveAt(redoStack.Count - 1);
        undoStack.Add(lastState);
        RestoreState(next);
        lastState = next;
    }

    bool ConfirmDiscard()
    {
        if (!modified) return true;
        var r = MessageBox.Show(this, $"「{docName}」尚未儲存，要先儲存嗎？", "簡報白板化工具", MessageBoxButton.YesNoCancel, MessageBoxImage.Question);
        if (r == MessageBoxResult.Cancel) return false;
        if (r == MessageBoxResult.Yes) return SaveProject();
        return true;
    }

    void Window_Closing(object? sender, CancelEventArgs e)
    {
        if (playing) EndPlay();
        CommitEdit();
        if (!ConfirmDiscard()) { e.Cancel = true; return; }
        classSrv?.Stop();
        DropAutoSave();
    }

    void BtnOpenPptx_Click(object s, RoutedEventArgs e)
    {
        FilePopup.IsOpen = false;
        var dlg = new OpenFileDialog { Title = "開啟簡報", Filter = "簡報與 PDF|*.pptx;*.pptm;*.ppsx;*.pdf|PowerPoint 簡報|*.pptx;*.pptm;*.ppsx|PDF 文件|*.pdf" };
        if (dlg.ShowDialog(this) == true) OpenPath(dlg.FileName);
    }

    void BtnOpenProj_Click(object s, RoutedEventArgs e)
    {
        FilePopup.IsOpen = false;
        var dlg = new OpenFileDialog { Title = "開啟白板專案", Filter = "簡報白板化工具專案 (*.mboard)|*.mboard" };
        if (dlg.ShowDialog(this) == true) OpenPath(dlg.FileName);
    }

    void BtnNew_Click(object s, RoutedEventArgs e)
    {
        if (!ConfirmDiscard()) return;
        LoadDeck(new Deck { Slides = { Deck.BlankSlide() } }, null, "未命名白板");
    }

    void BtnSave_Click(object s, RoutedEventArgs e) { FilePopup.IsOpen = false; SaveProject(); }

    async void OpenPath(string path)
    {
        if (!ConfirmDiscard()) return;
        var isProject = System.IO.Path.GetExtension(path).Equals(".mboard", StringComparison.OrdinalIgnoreCase);
        try
        {
            Mouse.OverrideCursor = Cursors.Wait;
            var d = path.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase) ? await PdfImporter.ImportAsync(path) : await Task.Run(() => isProject
                ? JsonSerializer.Deserialize<Deck>(File.ReadAllText(path), JsonOpts) ?? throw new InvalidDataException("專案檔是空的。")
                : PptxImporter.Import(path));
            if (d.Slides.Count == 0) d.Slides.Add(Deck.BlankSlide());
            LoadDeck(d, isProject ? path : null, FileLabelOf(path));
        }
        catch (Exception ex)
        {
            MessageBox.Show(this, "無法開啟這個檔案：\n" + ex.Message, "簡報白板化工具", MessageBoxButton.OK, MessageBoxImage.Warning);
        }
        finally { Mouse.OverrideCursor = null; }
    }

    bool SaveProject()
    {
        CommitEdit();
        var path = projPath;
        if (path == null)
        {
            var dlg = new SaveFileDialog { Title = "儲存白板專案", Filter = "簡報白板化工具專案 (*.mboard)|*.mboard", FileName = docName };
            if (dlg.ShowDialog(this) != true) return false;
            path = dlg.FileName;
        }
        try
        {
            File.WriteAllText(path, JsonSerializer.Serialize(deck, JsonOpts));
        }
        catch (Exception ex)
        {
            MessageBox.Show(this, "儲存失敗：\n" + ex.Message, "簡報白板化工具", MessageBoxButton.OK, MessageBoxImage.Warning);
            return false;
        }
        projPath = path;
        docName = FileLabelOf(path);
        modified = false;
        DropAutoSave();
        UpdateTitle();
        return true;
    }

    void LoadDeck(Deck d, string? project, string name)
    {
        CommitEdit();
        deck = d;
        projPath = project;
        docName = name;
        modified = false;
        vms.Clear();
        double th = 172 * d.H / d.W;
        for (int i = 0; i < d.Slides.Count; i++) vms.Add(new SlideVM(d.Slides[i], th) { Number = i + 1 });
        PageWrap.Width = d.W;
        PageWrap.Height = d.H;
        UpdateTitle();
        ShowSlide(0);
        UpdateZoom();
        ResetUndo();
        _ = BuildThumbsAsync(d);
    }

    async Task BuildThumbsAsync(Deck d)
    {
        foreach (var vm in vms.ToList())
        {
            if (!ReferenceEquals(d, deck)) return;
            await Dispatcher.InvokeAsync(() =>
            {
                if (!ReferenceEquals(d, deck)) return;
                try { vm.Thumb = Visuals.RenderThumb(vm.Slide, d.W, d.H); } catch { }
            }, DispatcherPriority.Background);
        }
    }

    void RefreshCurrentThumb()
    {
        var vm = vms.FirstOrDefault(v => ReferenceEquals(v.Slide, cur));
        if (vm == null) return;
        try { vm.Thumb = Visuals.RenderThumb(vm.Slide, deck.W, deck.H); } catch { }
    }

    // ================= 頁面管理 =================
    void SlideList_SelectionChanged(object s, SelectionChangedEventArgs e)
    {
        if (suppressList || SlideList.SelectedIndex < 0) return;
        CommitEdit();
        ShowSlide(SlideList.SelectedIndex);
    }

    void BtnAddSlide_Click(object s, RoutedEventArgs e)
    {
        int idx = Math.Max(0, deck.Slides.IndexOf(cur!)) + 1;
        var sl = Deck.BlankSlide();
        deck.Slides.Insert(idx, sl);
        vms.Insert(idx, new SlideVM(sl, 172 * deck.H / deck.W));
        Renumber();
        ShowSlide(idx);
        RefreshCurrentThumb();
        Dirty();
    }

    void BtnDelSlide_Click(object s, RoutedEventArgs e)
    {
        if (cur == null) return;
        if (MessageBox.Show(this, "要刪除目前這一頁嗎？（無法復原）", "簡報白板化工具", MessageBoxButton.OKCancel, MessageBoxImage.Question) != MessageBoxResult.OK) return;
        int idx = deck.Slides.IndexOf(cur);
        if (deck.Slides.Count == 1)
        {
            deck.Slides[0] = Deck.BlankSlide();
            vms[0] = new SlideVM(deck.Slides[0], 172 * deck.H / deck.W) { Number = 1 };
            ShowSlide(0);
        }
        else
        {
            deck.Slides.RemoveAt(idx);
            vms.RemoveAt(idx);
            Renumber();
            ShowSlide(Math.Min(idx, deck.Slides.Count - 1));
        }
        RefreshCurrentThumb();
        Dirty();
    }

    void BtnDupSlide_Click(object s, RoutedEventArgs e)
    {
        if (cur == null) return;
        CommitEdit();
        int idx = deck.Slides.IndexOf(cur) + 1;
        var sl = cur.Clone();
        deck.Slides.Insert(idx, sl);
        vms.Insert(idx, new SlideVM(sl, 172 * deck.H / deck.W));
        Renumber();
        ShowSlide(idx);
        RefreshCurrentThumb();
        Dirty();
    }

    Point slideDragStart;
    SlideVM? slideDragVm;

    static SlideVM? VmAt(ListBox lb, object? src) =>
        src is DependencyObject d && ItemsControl.ContainerFromElement(lb, d) is ListBoxItem it ? it.DataContext as SlideVM : null;

    void SlideList_PreviewMouseDown(object s, MouseButtonEventArgs e)
    {
        slideDragStart = e.GetPosition(null);
        slideDragVm = VmAt(SlideList, e.OriginalSource);
    }

    void SlideList_PreviewMouseMove(object s, MouseEventArgs e)
    {
        if (e.LeftButton != MouseButtonState.Pressed || slideDragVm == null) return;
        var d = e.GetPosition(null) - slideDragStart;
        if (Math.Abs(d.X) < SystemParameters.MinimumHorizontalDragDistance && Math.Abs(d.Y) < SystemParameters.MinimumVerticalDragDistance) return;
        var vm = slideDragVm;
        slideDragVm = null;
        DragDrop.DoDragDrop(SlideList, new DataObject("slidevm", vm), DragDropEffects.Move);
    }

    void SlideList_Drop(object s, DragEventArgs e)
    {
        if (e.Data.GetData("slidevm") is not SlideVM vm) return;
        var target = VmAt(SlideList, e.OriginalSource);
        int from = vms.IndexOf(vm), to = target == null ? vms.Count - 1 : vms.IndexOf(target);
        if (from < 0 || to < 0 || from == to) return;
        CommitEdit();
        suppressList = true;
        var sl = deck.Slides[from];
        deck.Slides.RemoveAt(from);
        deck.Slides.Insert(to, sl);
        vms.Move(from, to);
        suppressList = false;
        Renumber();
        ShowSlide(to);
        Dirty();
    }

    void Renumber() { for (int i = 0; i < vms.Count; i++) vms[i].Number = i + 1; }

    void GoSlide(int delta)
    {
        int i = deck.Slides.IndexOf(cur!) + delta;
        if (i >= 0 && i < deck.Slides.Count) ShowSlide(i);
    }

    // ================= 屬性面板 =================
    TextRun EnsureRun(Item it)
    {
        if (it.Runs.Count == 0) it.Runs.Add(new TextRun { Size = 28, Color = "#FF4A4458" });
        return it.Runs.First(r => r.Text != "\n");
    }

    void Changed(Item it)
    {
        Refresh(it);
        UpdateAdorner();
        UpdatePanel();
        Dirty();
    }

    void ApplyBg(string? hex)
    {
        if (cur == null) return;
        cur.Bg = new FillSpec { Color = hex ?? "#FFFFFFFF" };
        RebuildPage();
        Dirty();
    }

    void ApplyFill(string? hex) { if (sel != null) { sel.Fill = hex == null ? null : new FillSpec { Color = hex }; Changed(sel); } }

    void ApplyStroke(string? hex)
    {
        if (sel == null) return;
        sel.Stroke = hex;
        if (hex != null && sel.StrokeW <= 0) sel.StrokeW = 3;
        Changed(sel);
        BuildDashRow(sel);
    }

    void StrokeSlider_Changed(object s, RoutedPropertyChangedEventArgs<double> e)
    {
        if (uiSync || sel == null) return;
        sel.StrokeW = e.NewValue;
        if (sel.Stroke == null && e.NewValue > 0) sel.Stroke = "#FF4A4458";
        BuildDashRow(sel);
        Refresh(sel);
        Dirty(true);
    }

    void ForRuns(Action<TextRun> f)
    {
        if (sel == null) return;
        EnsureRun(sel);
        foreach (var r in sel.Runs) f(r);
        Changed(sel);
    }

    void FontBox_Changed(object s, SelectionChangedEventArgs e)
    {
        if (uiSync || sel == null || FontBox.SelectedItem is not FontItem f) return;
        ForRuns(r => r.Font = f.Name);
    }

    void ApplyTextColor(string? hex) { if (hex != null) ForRuns(r => r.Color = hex); }
    void BtnFontBigger_Click(object s, RoutedEventArgs e) => ForRuns(r => r.Size = Math.Min(200, r.Size + 2.6667));
    void BtnFontSmaller_Click(object s, RoutedEventArgs e) => ForRuns(r => r.Size = Math.Max(6, r.Size - 2.6667));

    void BtnBold_Click(object s, RoutedEventArgs e)
    {
        if (sel == null) return;
        bool v = !EnsureRun(sel).Bold;
        ForRuns(r => r.Bold = v);
    }

    void BtnItalic_Click(object s, RoutedEventArgs e)
    {
        if (sel == null) return;
        bool v = !EnsureRun(sel).Italic;
        ForRuns(r => r.Italic = v);
    }

    // 對齊按鈕（單選在「文字」區，多選在最上方）
    UIElement AlignRow(List<Item> items)
    {
        var row = new System.Windows.Controls.Primitives.UniformGrid { Columns = 3 };
        foreach (var (name, a) in new[] { ("靠左", "l"), ("置中", "ctr"), ("靠右", "r") })
        {
            var b = new Button { Style = (Style)FindResource("Pill"), Background = (Brush)FindResource(items.All(i => i.Align == a) ? "Lav" : "LavSoft"), Content = name, Margin = new Thickness(0, 0, 3, 0), Padding = new Thickness(4, 6, 4, 6) };
            b.Click += (_, _) =>
            {
                CommitEdit();
                foreach (var i in items) { i.Align = a; Refresh(i); }
                Dirty();
                UpdatePanel();
            };
            row.Children.Add(b);
        }
        return row;
    }

    void BtnFront_Click(object s, RoutedEventArgs e)
    {
        if (sel == null || cur == null) return;
        foreach (var m in GroupOf(sel).OrderBy(cur.Items.IndexOf).ToList()) { cur.Items.Remove(m); cur.Items.Add(m); }
        RebuildPage();
        Dirty();
    }

    void BtnBack_Click(object s, RoutedEventArgs e)
    {
        if (sel == null || cur == null) return;
        int at = 0;
        foreach (var m in GroupOf(sel).OrderBy(cur.Items.IndexOf).ToList()) { cur.Items.Remove(m); cur.Items.Insert(at++, m); }
        RebuildPage();
        Dirty();
    }

    void BtnDelete_Click(object s, RoutedEventArgs e) => DeleteSelected();

    void UpdatePanel()
    {
        bool has = sel != null && !playing;
        ObjPanel.Visibility = has ? Visibility.Visible : Visibility.Collapsed;
        NoSelHint.Visibility = has ? Visibility.Collapsed : Visibility.Visible;
        BuildGroupBar(has);
        BuildCompoundBar(has);
        if (!has) return;
        var it = sel!;
        FillSec.Visibility = it.Kind == Kind.Shape && it.Fill?.Image == null ? Visibility.Visible : Visibility.Collapsed;
        StrokeSec.Visibility = it.Kind != Kind.Table ? Visibility.Visible : Visibility.Collapsed;
        TextSec.Visibility = it.Kind == Kind.Shape ? Visibility.Visible : Visibility.Collapsed;
        BuildMathSec(it);
        SyncLinkBox(it);
        uiSync = true;
        var fn = (it.Runs.FirstOrDefault()?.Font ?? "Microsoft JhengHei UI").Split(',')[0].Trim();
        FontBox.SelectedItem = fontItems.FirstOrDefault(f => f.Name.Equals(fn, StringComparison.OrdinalIgnoreCase) || f.Display.Equals(fn, StringComparison.OrdinalIgnoreCase));
        StrokeSlider.Value = it.StrokeW;
        BuildDashRow(it);
        uiSync = false;
        SizeLabel.Text = it.Runs.Count > 0 ? Math.Round(it.Runs.First().Size * 0.75).ToString() : "—";
        AlignHost.Content = AlignRow(new() { it });
        // 有文字的物件把「文字」區移到上面，不用捲動
        var sections = (Panel)TextSec.Parent;
        sections.Children.Remove(TextSec);
        sections.Children.Insert(sections.Children.IndexOf(it.Runs.Any(r => r.Text.Length > 0) ? FillSec : StrokeSec) + (it.Runs.Any(r => r.Text.Length > 0) ? 0 : 1), TextSec);
        LinkSec.Visibility = multi.Count > 1 ? Visibility.Collapsed : Visibility.Visible;
        if (multi.Count > 1) FillSec.Visibility = StrokeSec.Visibility = TextSec.Visibility = MathSec.Visibility = Visibility.Collapsed;   // 多選：只做整批操作
    }

    // 直線、箭頭、圖形外框的線條樣式
    static bool CanDash(Item i) => i.Kind == Kind.Line || (i.Kind == Kind.Shape && i.Stroke != null && i.StrokeW > 0);

    void BuildDashRow(Item it)
    {
        DashRow.Children.Clear();
        if (!CanDash(it)) return;
        foreach (var (name, dash) in new[] { ("── 實線", "solid"), ("╌╌ 虛線", "dash"), ("┈┈ 點線", "dot") })
        {
            var b = new Button { Style = (Style)FindResource("Pill"), Background = (Brush)FindResource(it.Dash == dash ? "Lav" : "LavSoft"), Content = name, Margin = new Thickness(0, 0, 4, 4), Padding = new Thickness(10, 5, 10, 5) };
            b.Click += (_, _) =>
            {
                foreach (var line in GroupOf(it).Where(i => CanDash(i) && !IsDim(i) && i.Kind == it.Kind)) { line.Dash = dash; Refresh(line); }
                Dirty();
                BuildDashRow(it);
            };
            DashRow.Children.Add(b);
        }
    }

    // ================= 插入圖片 =================
    void InsertImage()
    {
        if (cur == null || playing) return;
        var dlg = new OpenFileDialog { Title = "插入圖片", Filter = "圖片 (*.png;*.jpg;*.jpeg;*.bmp;*.gif)|*.png;*.jpg;*.jpeg;*.bmp;*.gif" };
        if (dlg.ShowDialog(this) != true) return;
        try
        {
            var bytes = File.ReadAllBytes(dlg.FileName);
            var bmp = Visuals.Decode(bytes) ?? throw new InvalidDataException("無法讀取這張圖片。");
            double w = bmp.PixelWidth, h = bmp.PixelHeight;
            double k = Math.Min(1, Math.Min(deck.W * 0.6 / w, deck.H * 0.6 / h));
            var it = new Item { Fill = new FillSpec { Image = bytes }, W = w * k, H = h * k };
            it.X = (deck.W - it.W) / 2;
            it.Y = (deck.H - it.H) / 2;
            cur.Items.Add(it);
            RebuildPage();
            SetTool(Tool.Select);
            Select(it);
            Dirty();
        }
        catch (Exception ex)
        {
            MessageBox.Show(this, ex.Message, "簡報白板化工具", MessageBoxButton.OK, MessageBoxImage.Warning);
        }
    }

    void InsertMask()
    {
        if (cur == null || playing) return;
        var it = new Item
        {
            Kind = Kind.Mask, W = 360, H = 360, X = (deck.W - 360) / 2, Y = (deck.H - 360) / 2,
            Fill = new FillSpec { Color = "#CC2B2740" }, Stroke = "#FFFFFFFF", StrokeW = 4
        };
        cur.Items.Add(it);
        RebuildPage();
        SetTool(Tool.Select);
        Select(it);
        Dirty();
    }

    // ================= 鍵盤 =================
    void Window_PreviewKeyDown(object s, KeyEventArgs e)
    {
        if (editBox != null)
        {
            if (e.Key == Key.Escape) { CommitEdit(); Page.Focus(); e.Handled = true; }
            return;
        }
        if (classOpen) return;   // 課堂面板開著時，鍵盤交給面板
        bool ctrl = Keyboard.Modifiers.HasFlag(ModifierKeys.Control);
        if (e.Key == Key.F5 && !playing) { StartPlay(); e.Handled = true; return; }
        if (playing)
        {
            switch (e.Key)
            {
                case Key.Escape: EndPlay(); break;
                case Key.Right: case Key.Down: case Key.PageDown: case Key.Space: case Key.Enter: GoSlide(1); break;
                case Key.Left: case Key.Up: case Key.PageUp: case Key.Back: GoSlide(-1); break;
                case Key.Home: ShowSlide(0); break;
                case Key.End: ShowSlide(deck.Slides.Count - 1); break;
                default: return;
            }
            e.Handled = true;
            return;
        }
        if (ctrl && e.Key == Key.Z) { if (Keyboard.Modifiers.HasFlag(ModifierKeys.Shift)) Redo(); else Undo(); e.Handled = true; }
        else if (ctrl && e.Key == Key.Y) { Redo(); e.Handled = true; }
        else if (ctrl && e.Key == Key.S) { SaveProject(); e.Handled = true; }
        else if (ctrl && e.Key == Key.O) { BtnOpenPptx_Click(s, e); e.Handled = true; }
        else if (ctrl && (e.Key == Key.OemPlus || e.Key == Key.Add)) { ZoomIn_Click(s, e); e.Handled = true; }
        else if (ctrl && (e.Key == Key.OemMinus || e.Key == Key.Subtract)) { ZoomOut_Click(s, e); e.Handled = true; }
        else if (ctrl && (e.Key == Key.D0 || e.Key == Key.NumPad0)) { ZoomFit_Click(s, e); e.Handled = true; }
        else if (ctrl && e.Key == Key.G) { if (Keyboard.Modifiers.HasFlag(ModifierKeys.Shift)) Ungroup(); else GroupSelected(); e.Handled = true; }
        else if (e.Key == Key.Delete && sel != null) { DeleteSelected(); e.Handled = true; }
        else if (e.Key == Key.Escape) { if (tool != Tool.Select) SetTool(Tool.Select); else Select(null); e.Handled = true; }
        else if ((e.Key == Key.Enter || e.Key == Key.F2) && sel != null && CanText(sel)) { BeginEdit(sel); e.Handled = true; }
    }

    // ================= 播放 =================
    void Link_Navigate(object s, System.Windows.Navigation.RequestNavigateEventArgs e)
    {
        try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(e.Uri.AbsoluteUri) { UseShellExecute = true }); } catch { }
        e.Handled = true;
    }

    void BtnPlay_Click(object s, RoutedEventArgs e) => StartPlay();

    void PlayBar_Enter(object s, MouseEventArgs e) => PlayBar.Opacity = 1;
    void PlayBar_Leave(object s, MouseEventArgs e) => PlayBar.Opacity = 0.42;
}
