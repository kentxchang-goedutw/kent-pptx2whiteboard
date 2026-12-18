using System.Globalization;
using System.Text;

namespace MacaronBoard;

/// <summary>極簡 PDF 寫入器：每頁一張 JPEG 圖片（頁面內容以圖片方式保存）。</summary>
public static class PdfWriter
{
    public sealed record PageImage(byte[] Jpeg, int PxW, int PxH, double WPt, double HPt);

    static string N(double v) => v.ToString("0.##", CultureInfo.InvariantCulture);

    public static void Write(string path, IReadOnlyList<PageImage> pages)
    {
        using var ms = new MemoryStream();
        var offsets = new List<long>();
        void Raw(string s) { var b = Encoding.Latin1.GetBytes(s); ms.Write(b, 0, b.Length); }
        void Begin(int id) { offsets.Add(ms.Position); Raw($"{id} 0 obj\n"); }

        Raw("%PDF-1.4\n");
        Begin(1); Raw("<</Type/Catalog/Pages 2 0 R>>\nendobj\n");
        Begin(2);
        Raw("<</Type/Pages/Count " + pages.Count + "/Kids[" + string.Join(" ", pages.Select((_, i) => $"{3 + i * 3} 0 R")) + "]>>\nendobj\n");
        for (int i = 0; i < pages.Count; i++)
        {
            var p = pages[i];
            int pg = 3 + i * 3, ct = pg + 1, im = pg + 2;
            Begin(pg);
            Raw($"<</Type/Page/Parent 2 0 R/MediaBox[0 0 {N(p.WPt)} {N(p.HPt)}]/Resources<</XObject<</Im0 {im} 0 R>>>>/Contents {ct} 0 R>>\nendobj\n");
            var content = $"q {N(p.WPt)} 0 0 {N(p.HPt)} 0 0 cm /Im0 Do Q";
            Begin(ct);
            Raw($"<</Length {content.Length}>>\nstream\n{content}\nendstream\nendobj\n");
            Begin(im);
            Raw($"<</Type/XObject/Subtype/Image/Width {p.PxW}/Height {p.PxH}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length {p.Jpeg.Length}>>\nstream\n");
            ms.Write(p.Jpeg, 0, p.Jpeg.Length);
            Raw("\nendstream\nendobj\n");
        }
        long xref = ms.Position;
        Raw($"xref\n0 {offsets.Count + 1}\n0000000000 65535 f \n");
        foreach (var o in offsets) Raw($"{o:D10} 00000 n \n");
        Raw($"trailer\n<</Size {offsets.Count + 1}/Root 1 0 R>>\nstartxref\n{xref}\n%%EOF");
        File.WriteAllBytes(path, ms.ToArray());
    }
}
