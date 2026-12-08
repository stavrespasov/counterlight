using System.Globalization;
using Counterlight.Core;

if (args is ["--help"])
{
    Console.WriteLine("Usage: counterlight solve SCENARIO.json [--adaptive-states N] [--static-nodes N] [--certificate-bytes N]");
    return 0;
}

using var cancellation = new CancellationTokenSource();
Console.CancelKeyPress += (_, eventArgs) =>
{
    eventArgs.Cancel = true;
    cancellation.Cancel();
};

try
{
    if (args.Length < 2 || args[0] != "solve")
        throw new InputError("BAD_SCHEMA", "", "Expected solve SCENARIO.json. Use --help for usage.");

    var limits = ParseLimits(args.AsSpan(2));
    using var file = File.OpenRead(args[1]);
    var buffer = new byte[SolveRequest.MaxInputBytes + 1];
    var length = file.ReadAtLeast(buffer, buffer.Length, throwOnEndOfStream: false);
    Console.WriteLine(SolveRequest.Run(buffer.AsSpan(0, length), limits, cancellation.Token));
    return 0;
}
catch (InputError error)
{
    Console.WriteLine(SolveRequest.Error(error.Code, error.Path, error.Message));
    return 2;
}
catch (OperationCanceledException)
{
    Console.WriteLine(SolveRequest.Error("CANCELLED", "", "The solve was cancelled."));
    return 130;
}
catch (Exception error) when (error is IOException or UnauthorizedAccessException or ArgumentException)
{
    Console.WriteLine(SolveRequest.Error("INTERNAL", "", "Could not read the scenario file."));
    return 70;
}
catch (Exception)
{
    Console.WriteLine(SolveRequest.Error("INTERNAL", "", "The solver could not verify its result."));
    return 70;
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
            _ => throw new InputError("BAD_SCHEMA", "/limits", "Unknown solve option. Use --help for usage.")
        };
    }
    return limits;
}
