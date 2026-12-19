using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;

namespace MacaronBoard;

// ================= 資料 =================
public sealed class MoveRec { public double X { get; set; } public double Y { get; set; } public double? R { get; set; } public long T { get; set; } }
public sealed class StrokeRec
{
    public string Id { get; set; } = "";
    public string C { get; set; } = "#4A4458";
    public double O { get; set; } = 1;
    public double W { get; set; } = 4;
    public List<double> P { get; set; } = new();
}
public sealed class ImgRec
{
    public string Id { get; set; } = "";
    public double X { get; set; }
    public double Y { get; set; }
    public double W { get; set; }
    public double H { get; set; }
    public double R { get; set; }
    public long T { get; set; }
}
/// <summary>學生在某一頁上做的事：移動了哪些物件、畫的線、插入的圖片。</summary>
public sealed class PageState
{
    public Dictionary<string, MoveRec> Moves { get; set; } = new();
    public List<StrokeRec> Strokes { get; set; } = new();
    public List<ImgRec> Imgs { get; set; } = new();
    public List<string> Del { get; set; } = new();
}

public sealed class OwnerRecord
{
    public string Owner { get; set; } = "";
    public List<string> Members { get; set; } = new();
    public Dictionary<string, PageState> Draft { get; set; } = new();
    public Dictionary<string, PageState>? Final { get; set; }
    public long Ver { get; set; }
    public long DraftAt { get; set; }
    public long FinalAt { get; set; }
    public int Count { get; set; }
}

public sealed class ObjDef
{
    public int I { get; set; }
    public string? G { get; set; }   // 群組：學生端一起移動
    public double X { get; set; }
    public double Y { get; set; }
    public double W { get; set; }
    public double H { get; set; }
    public double Rot { get; set; }
    public double Pad { get; set; }
    public bool Ink { get; set; }
    public bool Lock { get; set; }
    public int? Ans { get; set; }        // 配對／分類遊戲：這張卡片的正確區域編號
    public bool Cov { get; set; }        // 填空遮罩：點一下消失
}
public sealed class ZoneDef { public int N { get; set; } public double X { get; set; } public double Y { get; set; } public double W { get; set; } public double H { get; set; } }
public sealed class PageDef { public List<ObjDef> Objs { get; set; } = new(); public List<ZoneDef>? Zones { get; set; } }

public sealed class Assignment
{
    public string Id { get; set; } = "";
    public string Title { get; set; } = "";
    public bool Group { get; set; }
    public bool Resubmit { get; set; } = true;
    public bool Closed { get; set; }
    public long CreatedAt { get; set; }
    public double W { get; set; } = 1280;
    public double H { get; set; } = 720;
    public List<PageDef> Pages { get; set; } = new();
    [JsonIgnore] public string Dir { get; set; } = "";
    [JsonIgnore] public Deck Orig { get; set; } = new();
    [JsonIgnore] public Dictionary<string, OwnerRecord> Records { get; } = new();
    [JsonIgnore] public bool Dirty { get; set; }
}

public sealed class Student
{
    public string Name { get; set; } = "";
    public string Token { get; set; } = "";
    public string? Group { get; set; }
    [JsonIgnore] public DateTime LastSeen { get; set; }
    [JsonIgnore] public bool Online => (DateTime.Now - LastSeen).TotalSeconds < 12;
}

public sealed class BuzzEntry { public string Name { get; set; } = ""; public long Ms { get; set; } }

// ================= 伺服器 =================
public sealed class ClassServer
{
    public static readonly JsonSerializerOptions J = new(JsonSerializerDefaults.Web) { DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull };
    public static readonly JsonSerializerOptions DeckJson = new() { Converters = { new JsonStringEnumConverter() }, DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull };

    readonly object gate = new();
    readonly Dictionary<string, Student> byToken = new();
    readonly Dictionary<string, Student> byName = new();
    readonly List<Assignment> assignments = new();
    readonly System.Threading.Timer flushTimer;
    WebApplication? app;
    string? pageHtml;

    public string Root { get; }
    public int Port { get; private set; }
    public bool Running => app != null;
    public event Action? Changed;

    // 搶答與點名
    public bool BuzzOpen { get; private set; }
    public int BuzzId { get; private set; }
    readonly List<BuzzEntry> buzzQueue = new();
    System.Diagnostics.Stopwatch buzzWatch = new();
    public int CallId { get; private set; }
    public string CallName { get; private set; } = "";
    public int PollId { get; private set; }
    public bool PollOpen { get; private set; }
    string[] pollOpts = Array.Empty<string>();
    public int PollAnswer { get; private set; } = -1;
    readonly Dictionary<string, int> pollVotes = new();

    public ClassServer(string root)
    {
        Root = root;
        Directory.CreateDirectory(root);
        LoadRoster();
        LoadAssignments();
        flushTimer = new System.Threading.Timer(_ => Flush(), null, 3000, 3000);
    }

    void Raise() => Changed?.Invoke();

    // ---------- 啟動 ----------
    public string? Start()
    {
        if (app != null) return null;
        Exception? last = null;
        for (int port = 8765; port < 8785; port++)
        {
            try
            {
                var b = WebApplication.CreateSlimBuilder();
                b.Logging.ClearProviders();
                b.WebHost.UseUrls($"http://0.0.0.0:{port}");
                var a = b.Build();
                Map(a);
                Task.Run(() => a.StartAsync()).GetAwaiter().GetResult();
                app = a;
                Port = port;
                return null;
            }
            catch (Exception ex) { last = ex; }
        }
        return last?.Message ?? "無法啟動伺服器";
    }

    public void Stop()
    {
        Flush();
        var a = app;
        app = null;
        if (a != null) try { Task.Run(() => a.StopAsync(new CancellationTokenSource(1500).Token)).Wait(3000); } catch { }
    }

    public static List<string> LocalAddresses()
    {
        var list = new List<(string Ip, bool Gw)>();
        foreach (var nic in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (nic.OperationalStatus != OperationalStatus.Up || nic.NetworkInterfaceType is NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel) continue;
            var props = nic.GetIPProperties();
            bool gw = props.GatewayAddresses.Any(g => g.Address.AddressFamily == AddressFamily.InterNetwork && !g.Address.Equals(IPAddress.Any));
            foreach (var u in props.UnicastAddresses)
                if (u.Address.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(u.Address)) list.Add((u.Address.ToString(), gw));
        }
        return list.OrderByDescending(x => x.Gw).Select(x => x.Ip).Distinct().ToList();
    }

    // ---------- 路由 ----------
    static readonly Regex SafeId = new("^[A-Za-z0-9_-]{1,48}$", RegexOptions.Compiled);
    static readonly Regex SafeFile = new("^[a-z0-9_]{1,24}\\.(jpg|png)$", RegexOptions.Compiled);

    static IResult Js(object o, int status = 200) => Results.Json(o, J, statusCode: status);

    Student? Auth(HttpRequest r)
    {
        var t = r.Query["t"].ToString();
        lock (gate)
        {
            if (!byToken.TryGetValue(t, out var s)) return null;
            s.LastSeen = DateTime.Now;
            return s;
        }
    }

    void Map(WebApplication a)
    {
        a.MapGet("/", (HttpContext c) =>
        {
            c.Response.Headers.CacheControl = "no-store";
            pageHtml ??= LoadPage();
            return Results.Content(pageHtml, "text/html; charset=utf-8");
        });

        a.MapPost("/api/join", async (HttpRequest r) =>
        {
            var req = await JsonSerializer.DeserializeAsync<JoinReq>(r.Body, J);
            var name = (req?.Name ?? "").Trim();
            if (name.Length == 0 || name.Length > 20) return Js(new { error = "請輸入姓名（20 字以內）" }, 400);
            Student s;
            lock (gate)
            {
                if (!byName.TryGetValue(name, out s!))
                {
                    s = new Student { Name = name, Token = Guid.NewGuid().ToString("N") };
                    byName[name] = s;
                    byToken[s.Token] = s;
                    SaveRosterLocked();
                }
                s.LastSeen = DateTime.Now;
            }
            Raise();
            return Js(new { token = s.Token, name = s.Name });
        });

        a.MapGet("/api/state", (HttpRequest r) =>
        {
            var s = Auth(r);
            if (s == null) return Js(new { error = "expired" }, 401);
            lock (gate)
            {
                var list = assignments.Select(x =>
                {
                    var owner = OwnerOf(x, s);
                    OwnerRecord? rec = null;
                    if (owner != null) x.Records.TryGetValue(owner, out rec);
                    return new
                    {
                        id = x.Id, title = x.Title, pages = x.Pages.Count, closed = x.Closed, resubmit = x.Resubmit, group = x.Group,
                        owner, submitted = rec?.Final != null, finalAt = rec?.FinalAt ?? 0,
                        locked = IsLocked(x, rec), ver = rec?.Ver ?? 0
                    };
                }).Reverse().ToList();
                int rank = buzzQueue.FindIndex(q => q.Name == s.Name) + 1;
                return Js(new
                {
                    name = s.Name, group = s.Group, assignments = list,
                    buzz = new { id = BuzzId, open = BuzzOpen, rank, winner = buzzQueue.FirstOrDefault()?.Name },
                    call = new { id = CallId, name = CallName },
                    poll = new { id = PollId, open = PollOpen, opts = pollOpts, mine = pollVotes.TryGetValue(s.Name, out var pv) ? pv : -1, answer = PollAnswer }
                });
            }
        });

        a.MapGet("/api/def/{aid}", (HttpRequest r, string aid) =>
        {
            if (Auth(r) == null) return Js(new { error = "expired" }, 401);
            lock (gate)
            {
                var x = assignments.FirstOrDefault(q => q.Id == aid);
                return x == null ? Js(new { error = "找不到作業" }, 404) : Js(new { w = x.W, h = x.H, pages = x.Pages });
            }
        });

        a.MapGet("/api/file/{aid}/{name}", (HttpContext c, string aid, string name) =>
        {
            Assignment? x;
            lock (gate) x = assignments.FirstOrDefault(q => q.Id == aid);
            if (x == null || !SafeFile.IsMatch(name)) return Results.NotFound();
            var path = Path.Combine(x.Dir, "pages", name);
            if (!File.Exists(path)) return Results.NotFound();
            c.Response.Headers.CacheControl = "public, max-age=86400";
            return Results.File(path, name.EndsWith(".jpg") ? "image/jpeg" : "image/png");
        });

        a.MapGet("/api/draft/{aid}", (HttpRequest r, string aid) =>
        {
            var s = Auth(r);
            if (s == null) return Js(new { error = "expired" }, 401);
            lock (gate)
            {
                var x = assignments.FirstOrDefault(q => q.Id == aid);
                var owner = x == null ? null : OwnerOf(x, s);
                if (x == null || owner == null) return Js(new { error = "尚未分組或找不到作業" }, 404);
                var rec = GetRec(x, owner);
                return Js(DraftReply(x, rec));
            }
        });

        a.MapPost("/api/draft/{aid}", async (HttpRequest r, string aid, bool? submit) =>
        {
            var s = Auth(r);
            if (s == null) return Js(new { error = "expired" }, 401);
            var st = await JsonSerializer.DeserializeAsync<Dictionary<string, PageState>>(r.Body, J) ?? new();
            lock (gate)
            {
                var x = assignments.FirstOrDefault(q => q.Id == aid);
                var owner = x == null ? null : OwnerOf(x, s);
                if (x == null || owner == null) return Js(new { error = "尚未分組或找不到作業" }, 404);
                var rec = GetRec(x, owner);
                if (IsLocked(x, rec)) return Js(DraftReply(x, rec), 409);
                Merge(rec.Draft, st);
                rec.Ver++;
                rec.DraftAt = Now();
                if (!rec.Members.Contains(s.Name)) rec.Members.Add(s.Name);
                if (submit == true)
                {
                    rec.Final = Clone(rec.Draft);
                    rec.FinalAt = rec.DraftAt;
                    rec.Count++;
                }
                x.Dirty = true;
                var reply = DraftReply(x, rec);
                _ = Task.Run(Raise);
                return Js(reply);
            }
        });

        a.MapPost("/api/img/{aid}/{id}", async (HttpRequest r, string aid, string id) =>
        {
            var s = Auth(r);
            if (s == null) return Js(new { error = "expired" }, 401);
            if (!SafeId.IsMatch(id)) return Js(new { error = "bad id" }, 400);
            string path;
            lock (gate)
            {
                var x = assignments.FirstOrDefault(q => q.Id == aid);
                var owner = x == null ? null : OwnerOf(x, s);
                if (x == null || owner == null) return Js(new { error = "尚未分組或找不到作業" }, 404);
                path = ImgPath(x, owner, id);
            }
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            using var ms = new MemoryStream();
            await r.Body.CopyToAsync(ms);
            if (ms.Length == 0 || ms.Length > 12_000_000) return Js(new { error = "圖片太大" }, 413);
            await File.WriteAllBytesAsync(path, ms.ToArray());
            return Js(new { ok = true });
        });

        a.MapGet("/api/img/{aid}/{owner}/{id}", (HttpContext c, HttpRequest r, string aid, string owner, string id) =>
        {
            if (Auth(r) == null) return Results.StatusCode(401);
            if (!SafeId.IsMatch(id)) return Results.NotFound();
            Assignment? x;
            lock (gate) x = assignments.FirstOrDefault(q => q.Id == aid);
            if (x == null) return Results.NotFound();
            var bytes = ReadImg(x, owner, id);
            if (bytes == null) return Results.NotFound();
            c.Response.Headers.CacheControl = "public, max-age=86400";
            return Results.Bytes(bytes, bytes.Length > 1 && bytes[0] == 0xFF ? "image/jpeg" : "image/png");
        });

        a.MapPost("/api/vote", (HttpRequest r, int id, int choice) =>
        {
            var s = Auth(r);
            if (s == null) return Js(new { error = "expired" }, 401);
            lock (gate)
            {
                if (!PollOpen || id != PollId || choice < 0 || choice >= pollOpts.Length) return Js(new { error = "投票已結束" }, 409);
                pollVotes[s.Name] = choice;
            }
            _ = Task.Run(Raise);
            return Js(new { ok = true });
        });

        a.MapPost("/api/buzz", (HttpRequest r) =>
        {
            var s = Auth(r);
            if (s == null) return Js(new { error = "expired" }, 401);
            int rank;
            lock (gate)
            {
                if (BuzzOpen && !buzzQueue.Any(q => q.Name == s.Name))
                    buzzQueue.Add(new BuzzEntry { Name = s.Name, Ms = buzzWatch.ElapsedMilliseconds });
                rank = buzzQueue.FindIndex(q => q.Name == s.Name) + 1;
            }
            _ = Task.Run(Raise);
            return Js(new { rank });
        });
    }

    sealed class JoinReq { public string? Name { get; set; } }

    string LoadPage()
    {
        using var st = typeof(ClassServer).Assembly.GetManifestResourceStream("student.html");
        if (st == null) return "<h1>student.html missing</h1>";
        using var rd = new StreamReader(st);
        return rd.ReadToEnd();
    }

    static long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    static string? OwnerOf(Assignment x, Student s) => x.Group ? (string.IsNullOrWhiteSpace(s.Group) ? null : s.Group) : s.Name;

    static bool IsLocked(Assignment x, OwnerRecord? rec) => x.Closed || (rec?.Final != null && !x.Resubmit);

    object DraftReply(Assignment x, OwnerRecord rec) => new
    {
        ver = rec.Ver, locked = IsLocked(x, rec), submitted = rec.Final != null, finalAt = rec.FinalAt,
        owner = rec.Owner, state = rec.Draft
    };

    OwnerRecord GetRec(Assignment x, string owner)
    {
        if (!x.Records.TryGetValue(owner, out var rec)) x.Records[owner] = rec = new OwnerRecord { Owner = owner };
        return rec;
    }

    static Dictionary<string, PageState> Clone(Dictionary<string, PageState> s) =>
        JsonSerializer.Deserialize<Dictionary<string, PageState>>(JsonSerializer.Serialize(s, J), J)!;

    /// <summary>合併：筆跡與圖片取聯集（同組多人同時畫不會互相蓋掉），移動以較新的為準，刪除以墓碑紀錄。</summary>
    static void Merge(Dictionary<string, PageState> dst, Dictionary<string, PageState> src)
    {
        foreach (var (k, sp) in src)
        {
            if (!dst.TryGetValue(k, out var dp)) dst[k] = dp = new PageState();
            foreach (var d in sp.Del) if (!dp.Del.Contains(d)) dp.Del.Add(d);
            foreach (var (i, m) in sp.Moves)
                if (!dp.Moves.TryGetValue(i, out var o) || m.T > o.T) dp.Moves[i] = m;
            var sids = dp.Strokes.Select(q => q.Id).ToHashSet();
            foreach (var st in sp.Strokes) if (sids.Add(st.Id)) dp.Strokes.Add(st);
            foreach (var im in sp.Imgs)
            {
                int ix = dp.Imgs.FindIndex(q => q.Id == im.Id);
                if (ix < 0) dp.Imgs.Add(im); else if (im.T > dp.Imgs[ix].T) dp.Imgs[ix] = im;
            }
            var del = dp.Del.ToHashSet();
            dp.Strokes.RemoveAll(q => del.Contains(q.Id));
            dp.Imgs.RemoveAll(q => del.Contains(q.Id));
        }
    }

    // ---------- 圖片檔 ----------
    static string SafeName(string s)
    {
        foreach (var c in Path.GetInvalidFileNameChars()) s = s.Replace(c, '_');
        return s;
    }

    static string ImgPath(Assignment x, string owner, string id) => Path.Combine(x.Dir, "imgs", SafeName(owner), id + ".img");

    public byte[]? ReadImg(Assignment x, string owner, string id)
    {
        try { var p = ImgPath(x, owner, id); return File.Exists(p) ? File.ReadAllBytes(p) : null; } catch { return null; }
    }

    // ---------- 老師端操作 ----------
    public List<Student> Students() { lock (gate) return byName.Values.OrderBy(s => s.Name, StringComparer.CurrentCulture).ToList(); }

    public void SetGroup(string name, string? group)
    {
        lock (gate) { if (byName.TryGetValue(name, out var s)) { s.Group = string.IsNullOrWhiteSpace(group) ? null : group.Trim(); SaveRosterLocked(); } }
        Raise();
    }

    public void ClearGroups()
    {
        lock (gate) { foreach (var s in byName.Values) s.Group = null; SaveRosterLocked(); }
        Raise();
    }

    public void RemoveStudent(string name)
    {
        lock (gate)
        {
            if (byName.Remove(name, out var s)) byToken.Remove(s.Token);
            SaveRosterLocked();
        }
        Raise();
    }

    public List<Assignment> Assignments() { lock (gate) return assignments.ToList(); }

    public void AddAssignment(Assignment a, Deck orig)
    {
        a.Orig = orig;
        Directory.CreateDirectory(a.Dir);
        File.WriteAllText(Path.Combine(a.Dir, "deck.json"), JsonSerializer.Serialize(orig, DeckJson));
        File.WriteAllText(Path.Combine(a.Dir, "assignment.json"), JsonSerializer.Serialize(a, J));
        lock (gate) assignments.Add(a);
        Raise();
    }

    public void SetClosed(Assignment a, bool closed)
    {
        lock (gate) { a.Closed = closed; SaveMetaLocked(a); }
        Raise();
    }

    public void DeleteAssignment(Assignment a)
    {
        lock (gate) assignments.Remove(a);
        try { Directory.Delete(a.Dir, true); } catch { }
        Raise();
    }

    /// <summary>某份作業的所有繳交紀錄（複製一份，可在 UI 執行緒安全使用）。</summary>
    public List<OwnerRecord> RecordsOf(Assignment a)
    {
        lock (gate)
            return a.Records.Values.Select(r => JsonSerializer.Deserialize<OwnerRecord>(JsonSerializer.Serialize(r, J), J)!)
                .OrderBy(r => r.Owner, StringComparer.CurrentCulture).ToList();
    }

    // 投票
    public void StartPoll(string[] opts) { lock (gate) { PollId++; PollOpen = true; pollOpts = opts; pollVotes.Clear(); PollAnswer = -1; } Raise(); }
    public void StopPoll() { lock (gate) PollOpen = false; Raise(); }
    public void SetPollAnswer(int i) { lock (gate) { PollOpen = false; PollAnswer = i >= 0 && i < pollOpts.Length ? i : -1; } Raise(); }
    public (string[] Opts, Dictionary<string, int> Votes) Poll() { lock (gate) return (pollOpts, new Dictionary<string, int>(pollVotes)); }

    // 搶答
    public void StartBuzz() { lock (gate) { BuzzId++; BuzzOpen = true; buzzQueue.Clear(); buzzWatch = System.Diagnostics.Stopwatch.StartNew(); } Raise(); }
    public void StopBuzz() { lock (gate) BuzzOpen = false; Raise(); }
    public List<BuzzEntry> BuzzQueue() { lock (gate) return buzzQueue.ToList(); }
    public void Call(string name) { lock (gate) { CallId++; CallName = name; } Raise(); }

    // ---------- 儲存 ----------
    string RosterPath => Path.Combine(Root, "students.json");

    void LoadRoster()
    {
        try
        {
            if (!File.Exists(RosterPath)) return;
            foreach (var s in JsonSerializer.Deserialize<List<Student>>(File.ReadAllText(RosterPath), J) ?? new())
            {
                byName[s.Name] = s;
                byToken[s.Token] = s;
            }
        }
        catch { }
    }

    void SaveRosterLocked()
    {
        try { File.WriteAllText(RosterPath, JsonSerializer.Serialize(byName.Values.ToList(), J)); } catch { }
    }

    void SaveMetaLocked(Assignment a)
    {
        try { File.WriteAllText(Path.Combine(a.Dir, "assignment.json"), JsonSerializer.Serialize(a, J)); } catch { }
    }

    void LoadAssignments()
    {
        try
        {
            foreach (var dir in Directory.GetDirectories(Root).OrderBy(d => d))
            {
                var meta = Path.Combine(dir, "assignment.json");
                if (!File.Exists(meta)) continue;
                try
                {
                    var a = JsonSerializer.Deserialize<Assignment>(File.ReadAllText(meta), J)!;
                    a.Dir = dir;
                    a.Orig = JsonSerializer.Deserialize<Deck>(File.ReadAllText(Path.Combine(dir, "deck.json")), DeckJson) ?? new Deck();
                    var rd = Path.Combine(dir, "records");
                    if (Directory.Exists(rd))
                        foreach (var f in Directory.GetFiles(rd, "*.json"))
                        {
                            var rec = JsonSerializer.Deserialize<OwnerRecord>(File.ReadAllText(f), J);
                            if (rec != null) a.Records[rec.Owner] = rec;
                        }
                    assignments.Add(a);
                }
                catch { }
            }
        }
        catch { }
    }

    public void Flush()
    {
        lock (gate)
            foreach (var a in assignments.Where(q => q.Dirty).ToList())
            {
                a.Dirty = false;
                try
                {
                    var rd = Path.Combine(a.Dir, "records");
                    Directory.CreateDirectory(rd);
                    foreach (var r in a.Records.Values)
                        File.WriteAllText(Path.Combine(rd, SafeName(r.Owner) + ".json"), JsonSerializer.Serialize(r, J));
                }
                catch { }
            }
    }
}
