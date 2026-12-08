using System.Globalization;
using Counterlight.Core;

if (args is ["--help"])
{
    Console.WriteLine("""
        counterlight solve SCENARIO.json [limits]
        counterlight verify SCENARIO.json REPORT.json [limits]
        counterlight simulate SCENARIO.json WORLD_ID PROBE_ID

        Limits: --adaptive-states N --static-nodes N --certificate-bytes N
        """);
    return 0;
}

using var cancellation = new CancellationTokenSource();
Console.CancelKeyPress += (_, eventArgs) =>
{
    eventArgs.Cancel = true;
    cancellation.Cancel();
};

var requestId = args.FirstOrDefault() switch
{
    "solve" => "cli-solve",
    "verify" => "cli-verify",
    "simulate" => "cli-simulate",
    _ => "invalid-request"
};

try
{
    var token = cancellation.Token;
    switch (args.FirstOrDefault())
    {
        case "solve" when args.Length >= 2:
            var solveLimits = ParseLimits(args.AsSpan(2));
            Console.WriteLine(EngineProtocol.Solve(ReadFile(args[1], EngineProtocol.ScenarioBytes),
                solveLimits, token));
            return 0;
        case "verify" when args.Length >= 3:
            var verifyLimits = ParseLimits(args.AsSpan(3));
            var (report, exitCode) = EngineProtocol.Verify(ReadFile(args[1], EngineProtocol.ScenarioBytes),
                ReadFile(args[2], EngineProtocol.ReportBytes), verifyLimits, token);
            Console.WriteLine(report);
            return exitCode;
        case "simulate" when args.Length == 4:
            Console.WriteLine(EngineProtocol.Simulate(ReadFile(args[1], EngineProtocol.ScenarioBytes),
                args[2], args[3], token));
            return 0;
        default:
            throw new InputError("BAD_SCHEMA", "", "Check the command and arguments with --help.");
    }
}
catch (InputError error)
{
    Console.WriteLine(EngineProtocol.Error(requestId, error.Code, error.Path, error.Message));
    return 2;
}
catch (OperationCanceledException)
{
    Console.WriteLine(EngineProtocol.Error(requestId, "CANCELLED", "", "The operation was cancelled."));
    return 130;
}
catch (Exception error) when (error is IOException or UnauthorizedAccessException)
{
    Console.WriteLine(EngineProtocol.Error(requestId, "INTERNAL", "", "Could not read the input file."));
    return 70;
}
catch (Exception)
{
    Console.WriteLine(EngineProtocol.Error(requestId, "INTERNAL", "", "The engine could not complete its checks."));
    return 70;
}

static byte[] ReadFile(string path, int maximum)
{
    if (string.IsNullOrEmpty(path))
        throw new InputError("BAD_SCHEMA", "", "Expected a file path.");
    using var file = File.OpenRead(path);
    var buffer = new byte[maximum + 1];
    var length = file.ReadAtLeast(buffer, buffer.Length, throwOnEndOfStream: false);
    return buffer[..length];
}

static SolveLimits ParseLimits(ReadOnlySpan<string> arguments)
{
    var limits = SolveLimits.Default;
    var seen = new HashSet<string>(StringComparer.Ordinal);
    for (var index = 0; index < arguments.Length; index += 2)
    {
        var flag = arguments[index];
        if (!seen.Add(flag) || index + 1 >= arguments.Length ||
            !int.TryParse(arguments[index + 1], NumberStyles.None, CultureInfo.InvariantCulture, out var value))
            throw new InputError("BAD_SCHEMA", "/limits", "Each limit requires one positive integer.");

        limits = flag switch
        {
            "--adaptive-states" => limits with { AdaptiveStates = value },
            "--static-nodes" => limits with { StaticNodes = value },
            "--certificate-bytes" => limits with { CertificateBytes = value },
            _ => throw new InputError("BAD_SCHEMA", "/limits", "Unknown option. Use --help for usage.")
        };
    }
    return limits;
}
