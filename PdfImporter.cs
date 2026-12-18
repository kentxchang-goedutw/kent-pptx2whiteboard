using System.Runtime.InteropServices.WindowsRuntime;
using Windows.Data.Pdf;
using Windows.Storage;
using Windows.Storage.Streams;

namespace MacaronBoard;

/// <summary>用 Windows 內建的 PDF 轉譯器，把每一頁畫成圖片放進白板（圖片可移動、縮放）。</summary>
public static class PdfImporter
{
    public static async Task<Deck> ImportAsync(string path)
    {
        var file = await StorageFile.GetFileFromPathAsync(path);
        var doc = await PdfDocument.LoadFromFileAsync(file);
        var deck = new Deck();
        for (uint i = 0; i < doc.PageCount; i++)
        {
            using var page = doc.GetPage(i);
            var size = page.Size;
            if (i == 0)
            {
                double k0 = 1280 / Math.Max(size.Width, size.Height);
                deck.W = Math.Round(size.Width * k0);
                deck.H = Math.Round(size.Height * k0);
            }
            double k = Math.Min(deck.W / size.Width, deck.H / size.Height);
            double w = size.Width * k, h = size.Height * k;
            using var ms = new InMemoryRandomAccessStream();
            await page.RenderToStreamAsync(ms, new PdfPageRenderOptions
            {
                DestinationWidth = (uint)Math.Round(w * 2),
                BackgroundColor = Windows.UI.Color.FromArgb(255, 255, 255, 255)
            });
            ms.Seek(0);
            var bytes = new byte[ms.Size];
            await ms.ReadAsync(bytes.AsBuffer(), (uint)ms.Size, InputStreamOptions.None);
            var slide = Deck.BlankSlide();
            slide.Items.Add(new Item { Fill = new FillSpec { Image = bytes }, X = (deck.W - w) / 2, Y = (deck.H - h) / 2, W = w, H = h });
            deck.Slides.Add(slide);
        }
        if (deck.Slides.Count == 0) throw new InvalidDataException("這份 PDF 沒有任何頁面。");
        return deck;
    }
}
