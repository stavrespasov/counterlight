using System.Runtime.InteropServices.JavaScript;
using Counterlight.Core;

[assembly: System.Runtime.Versioning.SupportedOSPlatform("browser")]
internal static class Program
{
    private static void Main() { }
}

namespace Counterlight.Browser
{
    public partial class Bridge
    {
        [JSExport]
        public static string Run(string requestJson) => EngineProtocol.Run(requestJson);
    }
}
