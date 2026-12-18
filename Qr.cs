using System.Windows;
using System.Windows.Media;

namespace MacaronBoard;

/// <summary>極簡 QR Code 產生器：位元組模式、錯誤更正 L、版本 1–5（最長 106 位元組，足夠放區網網址）。</summary>
public static class Qr
{
    // 版本 → (資料碼字數, 更正碼字數)；這幾個版本在 L 等級都只有一個區塊
    static readonly (int Data, int Ec)[] Spec = { (19, 7), (34, 10), (55, 15), (80, 20), (108, 26) };
    static readonly int[][] Align = { Array.Empty<int>(), new[] { 6, 18 }, new[] { 6, 22 }, new[] { 6, 26 }, new[] { 6, 30 } };

    public static bool[,] Encode(string text)
    {
        var bytes = System.Text.Encoding.UTF8.GetBytes(text);
        int ver = -1;
        for (int v = 0; v < Spec.Length; v++) if (bytes.Length <= Spec[v].Data - 2) { ver = v; break; }
        if (ver < 0) throw new ArgumentException("網址太長，無法產生 QR Code");
        var (dataCw, ecCw) = Spec[ver];

        var bits = new List<bool>();
        void Put(int val, int len) { for (int i = len - 1; i >= 0; i--) bits.Add(((val >> i) & 1) != 0); }
        Put(4, 4);
        Put(bytes.Length, 8);
        foreach (var b in bytes) Put(b, 8);
        Put(0, Math.Min(4, dataCw * 8 - bits.Count));
        while (bits.Count % 8 != 0) bits.Add(false);
        var data = new List<byte>();
        for (int i = 0; i < bits.Count; i += 8) { int b = 0; for (int j = 0; j < 8; j++) b = (b << 1) | (bits[i + j] ? 1 : 0); data.Add((byte)b); }
        for (bool alt = false; data.Count < dataCw; alt = !alt) data.Add((byte)(alt ? 0x11 : 0xEC));
        data.AddRange(ReedSolomon(data.ToArray(), ecCw));

        int size = 17 + 4 * (ver + 1);
        var m = new bool[size, size];
        var fn = new bool[size, size];
        void Set(int x, int y, bool dark) { m[y, x] = dark; fn[y, x] = true; }

        for (int i = 0; i < size; i++) { Set(6, i, i % 2 == 0); Set(i, 6, i % 2 == 0); }
        void Finder(int cx, int cy)
        {
            for (int dy = -4; dy <= 4; dy++)
                for (int dx = -4; dx <= 4; dx++)
                {
                    int x = cx + dx, y = cy + dy;
                    if (x < 0 || y < 0 || x >= size || y >= size) continue;
                    int d = Math.Max(Math.Abs(dx), Math.Abs(dy));
                    Set(x, y, d != 2 && d != 4);
                }
        }
        Finder(3, 3); Finder(size - 4, 3); Finder(3, size - 4);
        var ap = Align[ver];
        foreach (var cy in ap)
            foreach (var cx in ap)
            {
                if ((cx == 6 && cy == 6) || (cx == 6 && cy == size - 7) || (cx == size - 7 && cy == 6)) continue;
                for (int dy = -2; dy <= 2; dy++)
                    for (int dx = -2; dx <= 2; dx++)
                        Set(cx + dx, cy + dy, Math.Max(Math.Abs(dx), Math.Abs(dy)) != 1);
            }
        // 預留格式資訊區
        for (int i = 0; i < 9; i++) { fn[8, i] = true; fn[i, 8] = true; }
        for (int i = 0; i < 8; i++) { fn[8, size - 1 - i] = true; fn[size - 1 - i, 8] = true; }
        Set(8, size - 8, true);

        // 放資料
        int idx = 0, total = data.Count * 8;
        for (int right = size - 1; right >= 1; right -= 2)
        {
            if (right == 6) right = 5;
            for (int vert = 0; vert < size; vert++)
                for (int j = 0; j < 2; j++)
                {
                    int x = right - j;
                    bool up = ((right + 1) & 2) == 0;
                    int y = up ? size - 1 - vert : vert;
                    if (!fn[y, x] && idx < total) { m[y, x] = ((data[idx >> 3] >> (7 - (idx & 7))) & 1) != 0; idx++; }
                }
        }

        // 挑罰分最低的遮罩
        bool[,]? best = null;
        int bestScore = int.MaxValue;
        for (int mask = 0; mask < 8; mask++)
        {
            var t = (bool[,])m.Clone();
            for (int y = 0; y < size; y++)
                for (int x = 0; x < size; x++)
                    if (!fn[y, x] && Masked(mask, x, y)) t[y, x] = !t[y, x];
            DrawFormat(t, size, mask);
            int s = Penalty(t, size);
            if (s < bestScore) { bestScore = s; best = t; }
        }
        return best!;
    }

    static bool Masked(int mask, int x, int y) => mask switch
    {
        0 => (x + y) % 2 == 0,
        1 => y % 2 == 0,
        2 => x % 3 == 0,
        3 => (x + y) % 3 == 0,
        4 => (x / 3 + y / 2) % 2 == 0,
        5 => x * y % 2 + x * y % 3 == 0,
        6 => (x * y % 2 + x * y % 3) % 2 == 0,
        _ => ((x + y) % 2 + x * y % 3) % 2 == 0
    };

    static void DrawFormat(bool[,] m, int size, int mask)
    {
        int d = (1 << 3) | mask, rem = d;
        for (int i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
        int bits = ((d << 10) | rem) ^ 0x5412;
        bool B(int i) => ((bits >> i) & 1) != 0;
        for (int i = 0; i <= 5; i++) m[i, 8] = B(i);
        m[7, 8] = B(6); m[8, 8] = B(7); m[8, 7] = B(8);
        for (int i = 9; i < 15; i++) m[8, 14 - i] = B(i);
        for (int i = 0; i < 8; i++) m[8, size - 1 - i] = B(i);
        for (int i = 8; i < 15; i++) m[size - 15 + i, 8] = B(i);
        m[size - 8, 8] = true;
    }

    static int Penalty(bool[,] m, int n)
    {
        int score = 0;
        for (int pass = 0; pass < 2; pass++)
        {
            for (int a = 0; a < n; a++)
            {
                var sb = new System.Text.StringBuilder(n);
                int run = 1;
                for (int b = 0; b < n; b++)
                {
                    bool v = pass == 0 ? m[a, b] : m[b, a];
                    sb.Append(v ? '1' : '0');
                    if (b > 0)
                    {
                        bool pv = pass == 0 ? m[a, b - 1] : m[b - 1, a];
                        if (v == pv) { run++; if (run == 5) score += 3; else if (run > 5) score++; } else run = 1;
                    }
                }
                var s = sb.ToString();
                foreach (var pat in new[] { "10111010000", "00001011101" })
                    for (int i = s.IndexOf(pat, StringComparison.Ordinal); i >= 0; i = s.IndexOf(pat, i + 1, StringComparison.Ordinal)) score += 40;
            }
        }
        for (int y = 0; y < n - 1; y++)
            for (int x = 0; x < n - 1; x++)
                if (m[y, x] == m[y, x + 1] && m[y, x] == m[y + 1, x] && m[y, x] == m[y + 1, x + 1]) score += 3;
        int dark = 0;
        foreach (var v in m) if (v) dark++;
        int k = (int)Math.Ceiling(Math.Abs(dark * 20.0 - n * n * 10) / (n * n)) - 1;
        return score + Math.Max(0, k) * 10;
    }

    static byte[] ReedSolomon(byte[] data, int ec)
    {
        var exp = new int[512];
        var log = new int[256];
        for (int i = 0, x = 1; i < 255; i++) { exp[i] = x; log[x] = i; x <<= 1; if (x >= 256) x ^= 0x11D; }
        for (int i = 255; i < 512; i++) exp[i] = exp[i - 255];
        int Mul(int a, int b) => a == 0 || b == 0 ? 0 : exp[log[a] + log[b]];
        var div = new int[ec];
        div[ec - 1] = 1;
        int root = 1;
        for (int i = 0; i < ec; i++)
        {
            for (int j = 0; j < ec; j++)
            {
                div[j] = Mul(div[j], root);
                if (j + 1 < ec) div[j] ^= div[j + 1];
            }
            root = Mul(root, 2);
        }
        var res = new int[ec];
        foreach (var b in data)
        {
            int f = b ^ res[0];
            Array.Copy(res, 1, res, 0, ec - 1);
            res[ec - 1] = 0;
            for (int j = 0; j < ec; j++) res[j] ^= Mul(div[j], f);
        }
        return res.Select(v => (byte)v).ToArray();
    }

    /// <summary>畫成向量圖（含 4 格留白），任何大小都清楚。</summary>
    public static DrawingImage Render(string text)
    {
        var m = Encode(text);
        int n = m.GetLength(0), q = 4, total = n + 2 * q;
        var geo = new StreamGeometry();
        using (var c = geo.Open())
            for (int y = 0; y < n; y++)
                for (int x = 0; x < n; x++)
                    if (m[y, x])
                    {
                        c.BeginFigure(new Point(x + q, y + q), true, true);
                        c.LineTo(new Point(x + q + 1, y + q), false, false);
                        c.LineTo(new Point(x + q + 1, y + q + 1), false, false);
                        c.LineTo(new Point(x + q, y + q + 1), false, false);
                    }
        geo.Freeze();
        var g = new DrawingGroup();
        g.Children.Add(new GeometryDrawing(Brushes.White, null, new RectangleGeometry(new Rect(0, 0, total, total))));
        g.Children.Add(new GeometryDrawing(Brushes.Black, null, geo));
        g.Freeze();
        var img = new DrawingImage(g);
        img.Freeze();
        return img;
    }
}
