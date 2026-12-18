using System.Globalization;
using System.Windows;

namespace MacaronBoard;

public partial class App : Application
{
    public App()
    {
        CultureInfo.DefaultThreadCurrentCulture = CultureInfo.InvariantCulture;
        CultureInfo.CurrentCulture = CultureInfo.InvariantCulture;
        DispatcherUnhandledException += (_, e) =>
        {
            try { System.IO.File.AppendAllText(System.IO.Path.Combine(System.IO.Path.GetTempPath(), "MacaronBoard-error.log"), DateTime.Now + "\n" + e.Exception + "\n\n"); } catch { }
        };
    }
}
