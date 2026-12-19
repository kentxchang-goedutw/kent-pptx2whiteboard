using System.ComponentModel;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using Microsoft.Win32;

namespace MacaronBoard;

public sealed class StuRow
{
    public string Name { get; set; } = "";
    public string Status { get; set; } = "";
    public string? Group { get; set; }
}

public partial class ClassroomPanel : UserControl
{
    readonly MainWindow main;
    readonly ClassServer srv;
    readonly DispatcherTimer timer = new() { Interval = TimeSpan.FromMilliseconds(1500) };
    readonly Dictionary<string, RadioButton> tabs = new();
    readonly HashSet<int> picks = new();
    readonly Dictionary<string, BitmapSource> cache = new();
    readonly HashSet<string> called = new();
    Assignment? curA;
    string mode = "page";
    int pageSel, rev;
    bool gridEditing, drawing, picksInit;
    string urlSig = "";
    List<string> urlList = new();
    int urlIdx;
    string stuSig = "", assignSig = "", groupSig = "", buzzSig = "";
    PageViewer? viewer;

    Window Win => Window.GetWindow(this) ?? Application.Current.MainWindow;
    internal void Refresh() { RefreshLive(); if (PnlInbox.Visibility == Visibility.Visible) { RefreshAssignList(true); _ = RebuildInbox(); } if (PnlSend.Visibility == Visibility.Visible) BuildPicks(); }
    void BtnHide_Click(object s, RoutedEventArgs e) => main.HideClass();

    static Brush B(string key) => (Brush)Application.Current.FindResource(key);

    public ClassroomPanel(MainWindow m, ClassServer s)
    {
        InitializeComponent();
        main = m;
        srv = s;
        foreach (var (key, label) in new[] { ("conn", "📡  連線與學生"), ("send", "📤  派送作業"), ("inbox", "📥  收件匣"), ("play", "🎲  互動") })
        {
            var rb = new RadioButton { Style = (Style)FindResource("ToolToggle"), GroupName = "ctab", Width = 150, Height = 40 };
            var tb = new TextBlock { Text = label, FontSize = 14, FontWeight = FontWeights.SemiBold, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
            tb.SetBinding(TextBlock.ForegroundProperty, new System.Windows.Data.Binding("Foreground") { Source = rb });
            rb.Content = tb;
            rb.Checked += (_, _) => ShowTab(key);
            tabs[key] = rb;
            TabBar.Children.Add(rb);
        }
        foreach (var (key, label) in new[] { ("page", "依頁面看（全班同一頁）"), ("student", "依學生看（每人所有頁）") })
        {
            var rb = new RadioButton { Style = (Style)FindResource("ToolToggle"), GroupName = "cmode", IsChecked = key == mode, Margin = new Thickness(0, 0, 6, 0), Height = 36 };
            var tb = new TextBlock { Text = label, FontSize = 13, Margin = new Thickness(10, 0, 10, 0), VerticalAlignment = VerticalAlignment.Center };
            tb.SetBinding(TextBlock.ForegroundProperty, new System.Windows.Data.Binding("Foreground") { Source = rb });
            rb.Content = tb;
            rb.Checked += async (_, _) => { mode = key; PageBarScroll.Visibility = key == "page" ? Visibility.Visible : Visibility.Collapsed; await RebuildInbox(); };
            ModeBar.Children.Add(rb);
        }
        srv.Changed += () => Dispatcher.BeginInvoke(RefreshLive);
        timer.Tick += (_, _) => RefreshLive();
        timer.Start();
        if (!srv.Running)
        {
            var err = srv.Start();
            if (err != null) MessageBox.Show(Win, "無法啟動課堂伺服器：\n" + err, "簡報白板化工具", MessageBoxButton.OK, MessageBoxImage.Warning);
        }
        TxtTitle.Text = $"作業 {DateTime.Now:MM/dd HH:mm}";
        ShowTab("conn");
    }

    void ShowTab(string key)
    {
        tabs[key].IsChecked = true;
        PnlConn.Visibility = key == "conn" ? Visibility.Visible : Visibility.Collapsed;
        PnlSend.Visibility = key == "send" ? Visibility.Visible : Visibility.Collapsed;
        PnlInbox.Visibility = key == "inbox" ? Visibility.Visible : Visibility.Collapsed;
        PnlPlay.Visibility = key == "play" ? Visibility.Visible : Visibility.Collapsed;
        if (key == "send") BuildPicks();
        if (key == "inbox") { RefreshAssignList(true); _ = RebuildInbox(); }
        RefreshLive();
    }

    // ================= 即時更新 =================
    void RefreshLive()
    {
        if (!IsVisible) return;
        var studs = srv.Students();
        int online = studs.Count(x => x.Online);
        SrvStatus.Text = srv.Running ? $"● 運作中（埠 {srv.Port}）　在線 {online} ／ {studs.Count} 人" : "○ 伺服器已停止";
        SrvStatus.Foreground = srv.Running ? B("Lav") : B("Sub");
        BtnSrv.Content = srv.Running ? "■  停止" : "⏻  啟動";
        var urls = srv.Running ? ClassServer.LocalAddresses().Select(ip => $"http://{ip}:{srv.Port}").ToList() : new List<string>();
        var usig = string.Join("|", urls);
        if (usig != urlSig) { urlSig = usig; urlList = urls; if (urlIdx >= urls.Count) urlIdx = 0; BuildUrlTabs(); ShowUrl(); }
        StuTitle.Text = $"學生名單（{studs.Count} 人，{online} 人在線）";

        if (!gridEditing)
        {
            var rows = studs.Select(x => new StuRow { Name = x.Name, Status = x.Online ? "● 在線" : "○ 離線", Group = x.Group }).ToList();
            var sig = string.Join("|", rows.Select(r => r.Name + r.Status + r.Group));
            if (sig != stuSig) { stuSig = sig; StuGrid.ItemsSource = rows; }
        }

        // 搶答
        var q = srv.BuzzQueue();
        BuzzStatus.Text = srv.BuzzOpen ? $"● 搶答中…（已有 {q.Count} 人按）" : (q.Count > 0 ? "搶答已結束" : "尚未開始");
        var bsig = srv.BuzzId + ":" + string.Join(",", q.Select(x => x.Name));
        if (bsig != buzzSig)
        {
            buzzSig = bsig;
            BuzzList.Children.Clear();
            for (int i = 0; i < q.Count; i++)
            {
                var first = i == 0;
                var row = new Border
                {
                    CornerRadius = new CornerRadius(12), Padding = new Thickness(12, first ? 10 : 6, 12, first ? 10 : 6), Margin = new Thickness(0, 0, 0, 6),
                    Background = first ? B("Pink") : B("LavSoft")
                };
                row.Child = new TextBlock { Text = $"{i + 1}.  {q[i].Name}   +{q[i].Ms / 1000.0:0.00} 秒", FontSize = first ? 22 : 15, FontWeight = first ? FontWeights.Bold : FontWeights.Normal };
                BuzzList.Children.Add(row);
            }
        }

        RefreshPoll();

        // 小組
        var gsig = string.Join("|", studs.Select(x => x.Name + ":" + x.Group));
        if (gsig != groupSig)
        {
            groupSig = gsig;
            GroupHost.Children.Clear();
            foreach (var g in studs.Where(x => !string.IsNullOrEmpty(x.Group)).GroupBy(x => x.Group!).OrderBy(x => x.Key, StringComparer.CurrentCulture))
            {
                var card = new Border { CornerRadius = new CornerRadius(12), Background = B("LavSoft"), Padding = new Thickness(12, 8, 12, 8), Margin = new Thickness(0, 0, 0, 8) };
                card.Child = new StackPanel
                {
                    Children =
                    {
                        new TextBlock { Text = $"{g.Key}（{g.Count()} 人）", FontWeight = FontWeights.Bold },
                        new TextBlock { Text = string.Join("、", g.Select(x => x.Name)), TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 3, 0, 0), Foreground = B("Sub") }
                    }
                };
                GroupHost.Children.Add(card);
            }
            if (GroupHost.Children.Count == 0) GroupHost.Children.Add(new TextBlock { Text = "還沒有分組。學生用 iPad 進入後，按「隨機分組」。", Foreground = B("Sub"), TextWrapping = TextWrapping.Wrap });
        }

        if (PnlInbox.Visibility == Visibility.Visible) RefreshAssignList(false);
    }

    // ================= 連線 =================
    void BuildUrlTabs()
    {
        UrlTabs.Children.Clear();
        if (urlList.Count < 2) return;
        for (int i = 0; i < urlList.Count; i++)
        {
            int ii = i;
            var rb = new RadioButton { Style = (Style)FindResource("ToolToggle"), GroupName = "curl", IsChecked = i == urlIdx, Margin = new Thickness(0, 0, 6, 0), Height = 32 };
            var tb = new TextBlock { Text = urlList[i].Replace("http://", "").Split(':')[0], FontSize = 12.5, Margin = new Thickness(10, 0, 10, 0), VerticalAlignment = VerticalAlignment.Center };
            tb.SetBinding(TextBlock.ForegroundProperty, new System.Windows.Data.Binding("Foreground") { Source = rb });
            rb.Content = tb;
            rb.Checked += (_, _) => { urlIdx = ii; ShowUrl(); };
            UrlTabs.Children.Add(rb);
        }
    }

    void ShowUrl()
    {
        if (urlList.Count == 0)
        {
            UrlBox.Text = srv.Running ? "（找不到網路連線）" : "（伺服器未啟動）";
            QrImg.Source = null;
            return;
        }
        UrlBox.Text = urlList[urlIdx];
        try { QrImg.Source = Qr.Render(urlList[urlIdx]); } catch { QrImg.Source = null; }
    }

    void BtnFirewall_Click(object s, RoutedEventArgs e)
    {
        if (MessageBox.Show(Win, "這會請 Windows 新增一條「允許本程式接收區網連線（TCP 8765–8784）」的防火牆規則，需要管理員同意。\n\n要繼續嗎？", "簡報白板化工具", MessageBoxButton.OKCancel, MessageBoxImage.Question) != MessageBoxResult.OK) return;
        try
        {
            const string n = "簡報白板化工具";
            var psi = new System.Diagnostics.ProcessStartInfo("cmd.exe",
                $"/c netsh advfirewall firewall delete rule name={n} & netsh advfirewall firewall add rule name={n} dir=in action=allow protocol=TCP localport=8765-8784 profile=any")
            { Verb = "runas", UseShellExecute = true, WindowStyle = System.Diagnostics.ProcessWindowStyle.Hidden };
            System.Diagnostics.Process.Start(psi);
            MessageBox.Show(Win, "已送出設定。幾秒後請再用 iPad 試一次。", "簡報白板化工具", MessageBoxButton.OK, MessageBoxImage.Information);
        }
        catch (System.ComponentModel.Win32Exception) { }   // 使用者在管理員視窗按了取消
    }

    void BtnSrv_Click(object s, RoutedEventArgs e)
    {
        if (srv.Running) srv.Stop();
        else
        {
            var err = srv.Start();
            if (err != null) MessageBox.Show(Win, "無法啟動課堂伺服器：\n" + err, "簡報白板化工具", MessageBoxButton.OK, MessageBoxImage.Warning);
        }
        RefreshLive();
    }

    void BtnOpenFolder_Click(object s, RoutedEventArgs e)
    {
        try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(srv.Root) { UseShellExecute = true }); } catch { }
    }

    void StuGrid_BeginEdit(object s, DataGridBeginningEditEventArgs e) => gridEditing = true;

    void StuGrid_CellEditEnding(object s, DataGridCellEditEndingEventArgs e)
    {
        gridEditing = false;
        if (e.EditAction == DataGridEditAction.Commit && e.Row.Item is StuRow r && e.EditingElement is TextBox tb)
        {
            srv.SetGroup(r.Name, tb.Text);
            stuSig = "";
        }
    }

    void BtnRemoveStu_Click(object s, RoutedEventArgs e)
    {
        var sel = StuGrid.SelectedItems.OfType<StuRow>().ToList();
        if (sel.Count == 0) return;
        if (MessageBox.Show(Win, $"要把選取的 {sel.Count} 位學生從名單移除嗎？\n（已回傳的作業內容仍會保留）", "簡報白板化工具", MessageBoxButton.OKCancel, MessageBoxImage.Question) != MessageBoxResult.OK) return;
        foreach (var r in sel) srv.RemoveStudent(r.Name);
        stuSig = "";
        RefreshLive();
    }

    // ================= 派送 =================
    void BuildPicks()
    {
        PickList.Children.Clear();
        var thumbs = main.Thumbs;
        picks.RemoveWhere(i => i >= thumbs.Count);
        if (!picksInit && thumbs.Count > 0) { picks.Add(main.CurrentIndex); picksInit = true; }
        for (int i = 0; i < thumbs.Count; i++)
        {
            int idx = i;
            var vm = thumbs[i];
            var cb = new CheckBox { IsChecked = picks.Contains(i), HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(6, 6, 0, 0) };
            var card = new Border { CornerRadius = new CornerRadius(12), Padding = new Thickness(8), Margin = new Thickness(0, 0, 10, 10), Width = 190, Cursor = Cursors.Hand };
            void Paint() => card.Background = cb.IsChecked == true ? B("Lav") : B("LavSoft");
            var img = new Image { Source = vm.Thumb, Stretch = Stretch.Uniform, Height = 96 };
            var thumbBorder = new Border { Background = Brushes.White, CornerRadius = new CornerRadius(6), ClipToBounds = true, Child = img };
            var num = new TextBlock { Text = (i + 1).ToString(), HorizontalAlignment = HorizontalAlignment.Center, Margin = new Thickness(0, 4, 0, 0), FontWeight = FontWeights.SemiBold };
            card.Child = new Grid { Children = { new StackPanel { Children = { thumbBorder, num } }, cb } };
            cb.Checked += (_, _) => { picks.Add(idx); Paint(); UpdatePickInfo(); };
            cb.Unchecked += (_, _) => { picks.Remove(idx); Paint(); UpdatePickInfo(); };
            card.MouseLeftButtonUp += (o, ev) => { if (ev.OriginalSource is not CheckBox && !cb.IsMouseOver) cb.IsChecked = cb.IsChecked != true; };
            Paint();
            PickList.Children.Add(card);
        }
        TxtSendInfo.Text = $"共 {thumbs.Count} 頁，已選 {picks.Count} 頁";
    }

    void UpdatePickInfo() => TxtSendInfo.Text = $"共 {main.Thumbs.Count} 頁，已選 {picks.Count} 頁";

    void BtnPickAll_Click(object s, RoutedEventArgs e) { picks.Clear(); for (int i = 0; i < main.Thumbs.Count; i++) picks.Add(i); BuildPicks(); }
    void BtnPickCur_Click(object s, RoutedEventArgs e) { picks.Clear(); picks.Add(main.CurrentIndex); BuildPicks(); }
    void BtnPickNone_Click(object s, RoutedEventArgs e) { picks.Clear(); BuildPicks(); }

    async void BtnSend_Click(object s, RoutedEventArgs e)
    {
        if (!srv.Running) { MessageBox.Show(Win, "請先到「連線與學生」啟動課堂伺服器。", "簡報白板化工具", MessageBoxButton.OK, MessageBoxImage.Information); return; }
        var list = picks.OrderBy(x => x).ToList();
        if (list.Count == 0) { MessageBox.Show(Win, "請先選擇要派送的頁面。", "簡報白板化工具", MessageBoxButton.OK, MessageBoxImage.Information); return; }
        var inter = list.Select(i => (i, names: MathTools.InteractiveNames(main.DeckForClass.Slides[i]))).Where(x => x.names.Count > 0).ToList();
        if (inter.Count > 0)
        {
            var sb = new System.Text.StringBuilder("下列數學工具含有「互動功能」，學生端（iPad）沒有對應的操作方式，\n派送後會變成一張圖片，學生只能移動或旋轉，無法操作其內部功能：\n\n");
            foreach (var (i, names) in inter)
                sb.AppendLine($"　第 {i + 1} 頁：" + string.Join("、", names.GroupBy(x => x).Select(g => g.Count() > 1 ? $"{g.Key}×{g.Count()}" : g.Key)));
            sb.Append("\n仍要派送嗎？");
            if (MessageBox.Show(Win, sb.ToString(), "簡報白板化工具", MessageBoxButton.YesNo, MessageBoxImage.Information) != MessageBoxResult.Yes) return;
        }
        var title = TxtTitle.Text.Trim();
        if (title.Length == 0) title = $"作業 {DateTime.Now:MM/dd HH:mm}";
        BtnSend.IsEnabled = false;
        Mouse.OverrideCursor = Cursors.Wait;
        try
        {
            var (a, orig) = await ClassBuild.CreateAsync(srv, main.DeckForClass, list, title, RbGroup.IsChecked == true, ChkResubmit.IsChecked == true, ChkCheck.IsChecked == true,
                new Progress<string>(t => TxtSendInfo.Text = t));
            srv.AddAssignment(a, orig);
            TxtSendInfo.Text = $"✔ 已派送「{title}」（{list.Count} 頁）";
            curA = a;
            TxtTitle.Text = $"作業 {DateTime.Now:MM/dd HH:mm}";
            ShowTab("inbox");
        }
        catch (Exception ex)
        {
            MessageBox.Show(Win, "派送失敗：\n" + ex.Message, "簡報白板化工具", MessageBoxButton.OK, MessageBoxImage.Warning);
        }
        finally { BtnSend.IsEnabled = true; Mouse.OverrideCursor = null; }
    }

    // ================= 收件匣 =================
    bool listSync;

    List<string> OwnerList(Assignment a, List<OwnerRecord> recs)
    {
        var studs = srv.Students();
        var names = a.Group
            ? studs.Where(x => !string.IsNullOrEmpty(x.Group)).Select(x => x.Group!)
            : studs.Select(x => x.Name);
        return names.Concat(recs.Select(r => r.Owner)).Distinct().OrderBy(x => x, StringComparer.CurrentCulture).ToList();
    }

    void RefreshAssignList(bool force)
    {
        var list = srv.Assignments().AsEnumerable().Reverse().ToList();
        var sig = string.Join("|", list.Select(a => a.Id + a.Closed + a.Records.Count + a.Records.Values.Count(r => r.Final != null)));
        if (!force && sig == assignSig) return;
        assignSig = sig;
        listSync = true;
        AssignList.Items.Clear();
        ListBoxItem? pick = null;
        foreach (var a in list)
        {
            var recs = srv.RecordsOf(a);
            int total = OwnerList(a, recs).Count;
            var li = new ListBoxItem { Tag = a, Padding = new Thickness(10, 8, 10, 8) };
            li.Content = new StackPanel
            {
                Children =
                {
                    new TextBlock { Text = a.Title, FontWeight = FontWeights.SemiBold, TextTrimming = TextTrimming.CharacterEllipsis },
                    new TextBlock { Text = $"{(a.Group ? "小組" : "個人")}｜{a.Pages.Count} 頁｜已繳 {recs.Count(r => r.Final != null)}/{total}{(a.Closed ? "｜已收回" : "")}", FontSize = 12, Foreground = B("Sub") }
                }
            };
            AssignList.Items.Add(li);
            if (curA != null && curA.Id == a.Id) pick = li;
        }
        if (pick == null && AssignList.Items.Count > 0) pick = (ListBoxItem)AssignList.Items[0];
        AssignList.SelectedItem = pick;
        listSync = false;
        var na = (pick?.Tag as Assignment);
        if (!ReferenceEquals(na, curA)) { curA = na; BuildPageBar(); }
    }

    async void AssignList_Changed(object s, SelectionChangedEventArgs e)
    {
        if (listSync) return;
        if ((AssignList.SelectedItem as ListBoxItem)?.Tag is Assignment a && !ReferenceEquals(a, curA))
        {
            curA = a;
            pageSel = 0;
            comparing.Clear();
            UpdateCompareBtn();
            BuildPageBar();
            await RebuildInbox();
        }
    }

    void BuildPageBar()
    {
        PageBar.Children.Clear();
        if (curA == null) return;
        pageSel = Math.Min(pageSel, curA.Pages.Count - 1);
        for (int p = 0; p < curA.Pages.Count; p++)
        {
            int pp = p;
            var rb = new RadioButton { Style = (Style)FindResource("ToolToggle"), GroupName = "cpage", IsChecked = p == pageSel, Margin = new Thickness(0, 0, 4, 0), Height = 32 };
            var tb = new TextBlock { Text = $"第 {p + 1} 頁", FontSize = 12.5, Margin = new Thickness(10, 0, 10, 0), VerticalAlignment = VerticalAlignment.Center };
            tb.SetBinding(TextBlock.ForegroundProperty, new System.Windows.Data.Binding("Foreground") { Source = rb });
            rb.Content = tb;
            rb.Checked += async (_, _) => { pageSel = pp; await RebuildInbox(); };
            PageBar.Children.Add(rb);
        }
    }

    BitmapSource Thumb(Assignment a, OwnerRecord? rec, string owner, int page, int px)
    {
        var key = $"{a.Id}|{owner}|{page}|{px}|" + (rec == null ? "orig" : rec.Final != null ? "F" + rec.FinalAt : "D" + rec.Ver);
        if (cache.TryGetValue(key, out var b)) return b;
        var sl = ClassBuild.ApplyState(srv, a, owner, page, rec == null ? null : ClassBuild.StateOf(rec));
        b = px > 600 ? Visuals.RenderPage(sl, a.W, a.H, px) : Visuals.RenderThumb(sl, a.W, a.H, px);
        if (cache.Count > 400) cache.Clear();
        cache[key] = b;
        return b;
    }

    (Border Card, Image Img) MakeTile(Assignment a, string owner, OwnerRecord? rec, int page, double width, List<string> withWork)
    {
        double h = width * a.H / a.W;
        var img = new Image { Width = width, Height = h, Stretch = Stretch.Uniform };
        var status = rec == null ? "尚未作答" : rec.Final != null
            ? $"✔ 已繳交 {DateTimeOffset.FromUnixTimeMilliseconds(rec.FinalAt).LocalDateTime:HH:mm}" + (rec.Count > 1 ? $"（第{rec.Count}次）" : "")
            : "✎ 作答中";
        var bg = rec == null ? "#E8E4EE" : rec.Final != null ? "#B5EAD7" : "#FFD6A5";
        string who = owner;
        if (a.Group)
        {
            var mem = rec?.Members.Count > 0 ? rec!.Members : srv.Students().Where(x => x.Group == owner).Select(x => x.Name).ToList();
            if (mem.Count > 0) who += "　" + string.Join("、", mem);
        }
        var head = new DockPanel { Margin = new Thickness(0, 6, 0, 0) };
        var chip = new Border { CornerRadius = new CornerRadius(9), Background = (Brush)new BrushConverter().ConvertFromString(bg)!, Padding = new Thickness(7, 1, 7, 1), Child = new TextBlock { Text = status, FontSize = 11.5 } };
        DockPanel.SetDock(chip, Dock.Right);
        head.Children.Add(chip);
        head.Children.Add(new TextBlock { Text = who, FontWeight = FontWeights.SemiBold, TextTrimming = TextTrimming.CharacterEllipsis, Margin = new Thickness(0, 0, 8, 0), MaxWidth = width - 120, ToolTip = who });
        var body = new StackPanel { Children = { new Border { Background = Brushes.White, CornerRadius = new CornerRadius(6), ClipToBounds = true, Opacity = rec == null ? 0.45 : 1, Child = img }, head } };
        if (rec != null && mode == "page") body.Children.Add(CompareBox(owner));
        var card = new Border
        {
            CornerRadius = new CornerRadius(14), Background = B("LavSoft"), Padding = new Thickness(8), Margin = new Thickness(0, 0, 12, 12), Cursor = rec == null ? Cursors.Arrow : Cursors.Hand,
            Child = body
        };
        if (rec != null)
            card.MouseLeftButtonUp += (_, e) => { if (e.OriginalSource is not System.Windows.Controls.CheckBox) OpenViewer(a, withWork, Math.Max(0, withWork.IndexOf(owner)), page); };
        return (card, img);
    }

    async Task RebuildInbox()
    {
        int my = ++rev;
        InboxHost.Children.Clear();
        PageBarScroll.Visibility = mode == "page" ? Visibility.Visible : Visibility.Collapsed;
        BtnLoadWall.Visibility = BtnCompare.Visibility = mode == "page" ? Visibility.Visible : Visibility.Collapsed;
        if (curA == null) { InboxInfo.Text = "還沒有作業。到「派送作業」選好頁面後派送，學生的回傳會出現在這裡。"; return; }
        var a = curA;
        var recs = srv.RecordsOf(a);
        var owners = OwnerList(a, recs);
        var withWork = owners.Where(o => recs.Any(r => r.Owner == o)).ToList();
        InboxInfo.Text = $"「{a.Title}」　已繳交 {recs.Count(r => r.Final != null)} ／ {owners.Count}　　作答中 {recs.Count(r => r.Final == null)}　　（點縮圖可放大，並載入主畫面講解）";
        var jobs = new List<(Image Img, OwnerRecord? Rec, string Owner, int Page, int Px)>();
        if (mode == "page")
        {
            var wrap = new WrapPanel();
            InboxHost.Children.Add(wrap);
            foreach (var o in owners)
            {
                var rec = recs.FirstOrDefault(r => r.Owner == o);
                var (card, img) = MakeTile(a, o, rec, pageSel, 300, withWork);
                wrap.Children.Add(card);
                jobs.Add((img, rec, o, pageSel, 480));
            }
        }
        else
        {
            foreach (var o in owners)
            {
                var rec = recs.FirstOrDefault(r => r.Owner == o);
                if (rec == null) continue;
                InboxHost.Children.Add(new TextBlock
                {
                    Text = o + (a.Group && rec.Members.Count > 0 ? "　" + string.Join("、", rec.Members) : "") + (rec.Final != null ? "　✔ 已繳交" : "　✎ 作答中"),
                    FontWeight = FontWeights.Bold, FontSize = 14, Margin = new Thickness(2, 6, 0, 6)
                });
                var wrap = new WrapPanel();
                InboxHost.Children.Add(wrap);
                for (int p = 0; p < a.Pages.Count; p++)
                {
                    var (card, img) = MakeTile(a, o, rec, p, 220, withWork);
                    int pp = p;
                    wrap.Children.Add(card);
                    jobs.Add((img, rec, o, p, 360));
                }
            }
            if (InboxHost.Children.Count == 0) InboxHost.Children.Add(new TextBlock { Text = "還沒有學生開始作答。", Foreground = B("Sub"), Margin = new Thickness(4) });
        }
        foreach (var j in jobs)
        {
            if (my != rev) return;
            try { j.Img.Source = Thumb(a, j.Rec, j.Owner, j.Page, j.Px); } catch { }
            await Dispatcher.Yield(DispatcherPriority.Background);
        }
    }

    async void BtnRefreshInbox_Click(object s, RoutedEventArgs e) { RefreshAssignList(true); await RebuildInbox(); }

    void BtnToggleClosed_Click(object s, RoutedEventArgs e)
    {
        if (curA == null) return;
        srv.SetClosed(curA, !curA.Closed);
        RefreshAssignList(true);
    }

    void BtnDelAssign_Click(object s, RoutedEventArgs e)
    {
        if (curA == null) return;
        if (MessageBox.Show(Win, $"確定要刪除作業「{curA.Title}」嗎？\n學生回傳的內容會一併刪除，無法復原。\n（建議先按「一次下載全部回傳」備份）", "簡報白板化工具", MessageBoxButton.OKCancel, MessageBoxImage.Warning) != MessageBoxResult.OK) return;
        srv.DeleteAssignment(curA);
        curA = null;
        RefreshAssignList(true);
        _ = RebuildInbox();
    }

    async void BtnExportAll_Click(object s, RoutedEventArgs e)
    {
        if (curA == null) return;
        var a = curA;
        var dlg = new SaveFileDialog { Title = "下載全部回傳", Filter = "ZIP 壓縮檔 (*.zip)|*.zip", FileName = a.Title.Replace('/', '-').Replace(':', '-') + "_全班回傳" };
        if (dlg.ShowDialog(Win) != true) return;
        Mouse.OverrideCursor = Cursors.Wait;
        try
        {
            await ClassBuild.ExportAllAsync(srv, a, dlg.FileName, new Progress<string>(t => InboxInfo.Text = t));
            InboxInfo.Text = "✔ 已下載：" + dlg.FileName;
            MessageBox.Show(Win, "已打包完成：\n" + dlg.FileName + "\n\n每位學生（小組）一個資料夾，內有可再編輯的專案檔與 PDF。", "簡報白板化工具", MessageBoxButton.OK, MessageBoxImage.Information);
        }
        catch (Exception ex)
        {
            MessageBox.Show(Win, "下載失敗：\n" + ex.Message, "簡報白板化工具", MessageBoxButton.OK, MessageBoxImage.Warning);
        }
        finally { Mouse.OverrideCursor = null; }
    }

    void BtnLoadWall_Click(object s, RoutedEventArgs e)
    {
        if (curA == null) return;
        var recs = srv.RecordsOf(curA);
        if (recs.Count == 0) { MessageBox.Show(Win, "還沒有學生的回傳內容。", "簡報白板化工具", MessageBoxButton.OK, MessageBoxImage.Information); return; }
        LoadWall(curA, pageSel);
    }

    // ---- 提供給放大檢視使用 ----
    internal void LoadStudent(Assignment a, string owner)
    {
        var rec = srv.RecordsOf(a).FirstOrDefault(r => r.Owner == owner);
        if (rec == null) return;
        main.LoadExternalDeck(ClassBuild.BuildDeck(srv, a, rec), $"{owner} - {a.Title}");
    }

    internal void LoadWall(Assignment a, int page)
    {
        var recs = srv.RecordsOf(a);
        if (recs.Count == 0) return;
        main.LoadExternalDeck(ClassBuild.BuildPageWall(srv, a, page, recs), $"全班第{page + 1}頁 - {a.Title}");
    }

    internal BitmapSource LargePage(Assignment a, string owner, int page)
    {
        var rec = srv.RecordsOf(a).FirstOrDefault(r => r.Owner == owner);
        return Thumb(a, rec, owner, page, 1100);
    }

    internal OwnerRecord? RecOf(Assignment a, string owner) => srv.RecordsOf(a).FirstOrDefault(r => r.Owner == owner);

    void OpenViewer(Assignment a, List<string> owners, int idx, int page)
    {
        CloseViewer();
        viewer = new PageViewer(this, a, owners, idx, page);
        viewer.Closed += (_, _) => CloseViewer();
        ViewerHost.Children.Add(viewer);
        ViewerHost.Visibility = Visibility.Visible;
        viewer.Focus();
    }

    internal void CloseViewer()
    {
        if (viewer != null) ViewerHost.Children.Remove(viewer);
        viewer = null;
        ViewerHost.Visibility = Visibility.Collapsed;
    }

    // ================= 互動 =================
    async void BtnDraw_Click(object s, RoutedEventArgs e)
    {
        if (drawing) return;
        var pool = srv.Students().Where(x => !ChkOnlineOnly.IsChecked.GetValueOrDefault() || x.Online).Select(x => x.Name).ToList();
        if (pool.Count == 0) { DrawName.Text = "（沒有學生）"; return; }
        if (ChkNoRepeat.IsChecked == true)
        {
            var left = pool.Where(n => !called.Contains(n)).ToList();
            if (left.Count == 0) { called.Clear(); left = pool; }
            pool = left;
        }
        drawing = true;
        BtnDraw.IsEnabled = false;
        var pick = pool[Random.Shared.Next(pool.Count)];
        for (int i = 0; i < 16; i++) { DrawName.Text = pool[Random.Shared.Next(pool.Count)]; await Task.Delay(50 + i * 6); }
        DrawName.Text = pick;
        called.Add(pick);
        srv.Call(pick);
        DrawInfo.Text = $"已點過 {called.Count} 人";
        drawing = false;
        BtnDraw.IsEnabled = true;
    }

    void BtnResetDraw_Click(object s, RoutedEventArgs e) { called.Clear(); DrawName.Text = "？"; DrawInfo.Text = ""; }
    void BtnBuzzStart_Click(object s, RoutedEventArgs e) { srv.StartBuzz(); buzzSig = ""; RefreshLive(); }
    void BtnBuzzStop_Click(object s, RoutedEventArgs e) { srv.StopBuzz(); RefreshLive(); }

    void BtnGroup_Click(object s, RoutedEventArgs e)
    {
        var studs = srv.Students().OrderBy(_ => Random.Shared.Next()).ToList();
        if (studs.Count == 0) { MessageBox.Show(Win, "目前沒有學生。請先讓學生用 iPad 加入。", "簡報白板化工具", MessageBoxButton.OK, MessageBoxImage.Information); return; }
        if (!int.TryParse(TxtGroupN.Text, out var n) || n < 1) n = 1;
        n = Math.Min(n, studs.Count);
        for (int i = 0; i < studs.Count; i++) srv.SetGroup(studs[i].Name, $"第{i % n + 1}組");
        stuSig = groupSig = "";
        RefreshLive();
    }

    void BtnUngroup_Click(object s, RoutedEventArgs e) { srv.ClearGroups(); stuSig = groupSig = ""; RefreshLive(); }
}

/// <summary>放大檢視某位學生（小組）的某一頁（蓋在課堂面板上，不另開視窗）。</summary>
public sealed class PageViewer : UserControl
{
    readonly ClassroomPanel host;
    readonly Assignment a;
    readonly List<string> owners;
    int idx, page;
    readonly Image img = new() { Stretch = Stretch.Uniform };
    readonly TextBlock title = new() { FontWeight = FontWeights.Bold, FontSize = 16, VerticalAlignment = VerticalAlignment.Center };
    public event EventHandler? Closed;

    public PageViewer(ClassroomPanel h, Assignment asg, List<string> list, int i, int p)
    {
        host = h; a = asg; owners = list; idx = i; page = p;
        Focusable = true;
        Background = (Brush)Application.Current.FindResource("Bg");

        Button Mk(string text, string bgKey, Action act, string tip)
        {
            var b = new Button { Style = (Style)Application.Current.FindResource("Pill"), Background = (Brush)Application.Current.FindResource(bgKey), Content = text, ToolTip = tip, Padding = new Thickness(12, 8, 12, 8), Margin = new Thickness(0, 0, 6, 0) };
            b.Click += (_, _) => act();
            return b;
        }
        void Done() => Closed?.Invoke(this, EventArgs.Empty);
        var bar = new DockPanel { Margin = new Thickness(0, 0, 0, 8) };
        var right = new StackPanel { Orientation = Orientation.Horizontal };
        right.Children.Add(Mk("📥 載入這位到主畫面", "Lemon", () => { var o = owners[idx]; Done(); host.LoadStudent(a, o); }, "把這位學生的全部頁面載入主畫面講解或修改"));
        right.Children.Add(Mk("📥 全班這一頁", "Mint", () => { var pg = page; Done(); host.LoadWall(a, pg); }, "把全班同學在「這一頁」的作品，每人一頁載入主畫面，方便逐一講解"));
        right.Children.Add(Mk("✕ 關閉", "Pink", Done, "Esc"));
        DockPanel.SetDock(right, Dock.Right);
        bar.Children.Add(right);
        var nav = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 16, 0) };
        nav.Children.Add(Mk("◀ 上一位", "Sky", () => MoveOwner(-1), "←"));
        nav.Children.Add(Mk("下一位 ▶", "Sky", () => MoveOwner(1), "→"));
        nav.Children.Add(Mk("▲ 上一頁", "LavSoft", () => MovePage(-1), "↑"));
        nav.Children.Add(Mk("▼ 下一頁", "LavSoft", () => MovePage(1), "↓"));
        DockPanel.SetDock(nav, Dock.Left);
        bar.Children.Add(nav);
        bar.Children.Add(title);
        var grid = new Grid { Margin = new Thickness(14) };
        grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        grid.RowDefinitions.Add(new RowDefinition());
        grid.Children.Add(bar);
        var frame = new Border { Background = Brushes.White, CornerRadius = new CornerRadius(14), ClipToBounds = true, Child = img, Effect = (System.Windows.Media.Effects.Effect)Application.Current.FindResource("Shadow") };
        Grid.SetRow(frame, 1);
        grid.Children.Add(frame);
        Content = grid;
        PreviewKeyDown += (_, e) =>
        {
            switch (e.Key)
            {
                case Key.Left: MoveOwner(-1); break;
                case Key.Right: MoveOwner(1); break;
                case Key.Up: MovePage(-1); break;
                case Key.Down: MovePage(1); break;
                case Key.Escape: Done(); break;
                default: return;
            }
            e.Handled = true;
        };
        Loaded += (_, _) => Render();
    }

    void MoveOwner(int d) { idx = (idx + d + owners.Count) % owners.Count; Render(); }
    void MovePage(int d) { page = Math.Clamp(page + d, 0, a.Pages.Count - 1); Render(); }

    void Render()
    {
        var o = owners[idx];
        var rec = host.RecOf(a, o);
        title.Text = $"{o}　·　第 {page + 1} / {a.Pages.Count} 頁　·　{(rec?.Final != null ? "已繳交" : "作答中")}　（{idx + 1}/{owners.Count}）";
        try { img.Source = host.LargePage(a, o, page); } catch { }
    }
}
