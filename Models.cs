using System.Text.Json.Serialization;
using System.Windows;

namespace MacaronBoard;

public enum Kind { Shape, Line, Ink, Table, Mask }

public class GradStop
{
    public double Pos { get; set; }
    public string Color { get; set; } = "#FFFFFFFF";
}

public class FillSpec
{
    public string? Color { get; set; }
    public List<GradStop>? Stops { get; set; }
    public double Angle { get; set; }
    public bool Radial { get; set; }
    public byte[]? Image { get; set; }

    public FillSpec Clone()
    {
        var c = (FillSpec)MemberwiseClone();
        c.Stops = Stops?.Select(g => new GradStop { Pos = g.Pos, Color = g.Color }).ToList();
        return c;   // Image 位元組共用（唯讀）
    }
}

public class TextRun
{
    public string Text { get; set; } = "";
    public double Size { get; set; } = 28;
    public bool Bold { get; set; }
    public bool Italic { get; set; }
    public bool Underline { get; set; }
    public string Color { get; set; } = "#FF4A4458";
    public string? Font { get; set; }

    public TextRun Clone() => (TextRun)MemberwiseClone();
}

public class TableCell
{
    public string Text { get; set; } = "";
    public string? Fill { get; set; }
    public string Color { get; set; } = "#FF4A4458";
    public double Size { get; set; } = 24;
    public bool Bold { get; set; }

    public TableCell Clone() => (TableCell)MemberwiseClone();
}

/// <summary>頁面上的一個物件（座標單位：像素，1280x720 = 16:9 投影片）。</summary>
public class Item
{
    public Kind Kind { get; set; }
    public string Geom { get; set; } = "rect";
    public string? PathData { get; set; }        // 0..100 正規化的路徑（自訂圖形、折線連接線）
    public double Adj { get; set; } = 0.16667;   // 圓角比例
    public double X { get; set; }
    public double Y { get; set; }
    public double W { get; set; }
    public double H { get; set; }
    public double Rot { get; set; }
    public bool Locked { get; set; }             // 鎖定：不可移動、縮放、旋轉
    public string? Grp { get; set; }             // 群組代號：同代號的物件一起移動
    public int? Ans { get; set; }                // 遊戲卡片：正確的區域編號
    public int? Zone { get; set; }               // 遊戲區域：區域編號
    public string? Link { get; set; }            // 超連結（網址）
    public string? Tag { get; set; }             // 教學工具箱：math|工具代號|實例|參數 JSON
    public bool FlipH { get; set; }
    public bool FlipV { get; set; }

    public FillSpec? Fill { get; set; }
    public double[]? Crop { get; set; }          // l,t,r,b（0..1）
    public string? Stroke { get; set; }
    public double StrokeW { get; set; }
    public string Dash { get; set; } = "solid";
    public bool HeadArrow { get; set; }
    public bool TailArrow { get; set; }

    public List<TextRun> Runs { get; set; } = new();
    public string Align { get; set; } = "l";
    public string Anchor { get; set; } = "t";
    public double[] Insets { get; set; } = { 9.6, 4.8, 9.6, 4.8 };
    public bool Wrap { get; set; } = true;

    public List<double>? Pts { get; set; }       // 筆跡：正規化 x,y 成對
    public List<List<TableCell>>? Cells { get; set; }
    public double[]? ColW { get; set; }
    public double[]? RowH { get; set; }

    [JsonIgnore] public bool HasText => Runs.Any(r => r.Text.Length > 0);
    [JsonIgnore] public bool IsTextBox => Kind == Kind.Shape && Fill == null && Stroke == null;

    /// <summary>沒有任何可見內容的物件不參與點選（例如空白的版面配置框）。</summary>
    [JsonIgnore]
    public bool Visible => Kind != Kind.Shape || Fill != null || (Stroke != null && StrokeW > 0) || HasText || PathData != null;

    public Item Clone()
    {
        var c = (Item)MemberwiseClone();
        c.Fill = Fill?.Clone();
        c.Crop = (double[]?)Crop?.Clone();
        c.Runs = Runs.Select(r => r.Clone()).ToList();
        c.Insets = (double[])Insets.Clone();
        c.Pts = Pts == null ? null : new List<double>(Pts);
        c.Cells = Cells?.Select(r => r.Select(x => x.Clone()).ToList()).ToList();
        c.ColW = (double[]?)ColW?.Clone();
        c.RowH = (double[]?)RowH?.Clone();
        return c;
    }

    public bool Hit(Point p, double tol = 0)
    {
        double cx = X + W / 2, cy = Y + H / 2, a = -Rot * Math.PI / 180;
        double dx = p.X - cx, dy = p.Y - cy;
        double lx = dx * Math.Cos(a) - dy * Math.Sin(a) + W / 2;
        double ly = dx * Math.Sin(a) + dy * Math.Cos(a) + H / 2;
        switch (Kind)
        {
            case Kind.Line:
            {
                double sx = FlipH ? W : 0, sy = FlipV ? H : 0, ex = FlipH ? 0 : W, ey = FlipV ? 0 : H;
                return DistSeg(lx, ly, sx, sy, ex, ey) <= Math.Max(8, StrokeW / 2 + 5) + tol;
            }
            case Kind.Ink:
            {
                if (Pts == null || Pts.Count < 2) return false;
                double r = StrokeW / 2 + 9 + tol;
                for (int i = 0; i + 1 < Pts.Count / 2 * 2; i += 2)
                {
                    double x1 = Pts[i] * W, y1 = Pts[i + 1] * H;
                    double x2 = i + 3 < Pts.Count ? Pts[i + 2] * W : x1, y2 = i + 3 < Pts.Count ? Pts[i + 3] * H : y1;
                    if (DistSeg(lx, ly, x1, y1, x2, y2) <= r) return true;
                }
                return false;
            }
            case Kind.Mask:
            {
                double rx = W / 2, ry = H / 2;
                if (rx <= 0 || ry <= 0) return false;
                double ux = (lx - rx) / rx, uy = (ly - ry) / ry;
                return ux * ux + uy * uy <= 1;
            }
            default:
                if (!Visible) return false;
                return lx >= -tol && lx <= W + tol && ly >= -tol && ly <= H + tol;
        }
    }

    static double DistSeg(double px, double py, double x1, double y1, double x2, double y2)
    {
        double vx = x2 - x1, vy = y2 - y1, l2 = vx * vx + vy * vy;
        double t = l2 == 0 ? 0 : Math.Clamp(((px - x1) * vx + (py - y1) * vy) / l2, 0, 1);
        double qx = x1 + t * vx, qy = y1 + t * vy;
        return Math.Sqrt((px - qx) * (px - qx) + (py - qy) * (py - qy));
    }
}

public class Slide
{
    public FillSpec? Bg { get; set; }
    public List<Item> BgItems { get; set; } = new();   // 母片／版面配置的裝飾（不可點選）
    public List<Item> Items { get; set; } = new();

    public Slide Clone() => new() { Bg = Bg?.Clone(), BgItems = BgItems, Items = Items.Select(i => i.Clone()).ToList() };
}

public class Deck
{
    public double W { get; set; } = 1280;
    public double H { get; set; } = 720;
    public List<Slide> Slides { get; set; } = new();

    public static Slide BlankSlide() => new() { Bg = new FillSpec { Color = "#FFFFFFFF" } };
}
