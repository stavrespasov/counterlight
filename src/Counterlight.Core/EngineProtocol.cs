using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization.Metadata;

namespace Counterlight.Core;

public static class EngineProtocol
{
    public const int ScenarioBytes = 1_048_576;
    public const int ReportBytes = 3 * ScenarioBytes;

    private static readonly UTF8Encoding Utf8 = new(false, true);
    private static WireJson Json => ScenarioInput.Json;

    public static string Run(string requestJson)
    {
        var requestId = "invalid-request";
        try
        {
            if (requestJson.Length > ReportBytes || Utf8.GetByteCount(requestJson) > ReportBytes)
                throw new InputError("INPUT_TOO_LARGE", "", "Request exceeds 3 MiB.");

            var request = Read(Utf8.GetBytes(requestJson), Json.Request);
            if (!ScenarioInput.IsId(request.RequestId))
                throw new InputError("BAD_SCHEMA", "/requestId", "Invalid request ID.");
            requestId = request.RequestId;
            if (request.SchemaVersion != 1)
                throw new InputError("BAD_SCHEMA", "/schemaVersion", "Expected schema version 1.");
            if (request.Op != "verify" && Utf8.GetByteCount(requestJson) > ScenarioBytes)
                throw new InputError("INPUT_TOO_LARGE", "", "Request exceeds 1 MiB.");

            return request.Op switch
            {
                "solve" => SolveBrowser(requestId, Read(request.Payload, Json.SolvePayload)),
                "verify" => VerifyBrowser(requestId, Read(request.Payload, Json.VerifyPayload)),
                "simulate" => SimulateBrowser(requestId, Read(request.Payload, Json.SimulatePayload)),
                _ => throw new InputError("BAD_SCHEMA", "/op", "Expected solve, verify, or simulate.")
            };
        }
        catch (InputError error)
        {
            return Error(requestId, error.Code, error.Path, error.Message);
        }
        catch (EncoderFallbackException)
        {
            return Error(requestId, "BAD_JSON", "", "Expected valid Unicode.");
        }
        catch (Exception)
        {
            return Error(requestId, "INTERNAL", "", "The engine could not complete its checks.");
        }
    }

    public static string Solve(byte[] scenario, SolveLimits limits, CancellationToken token) =>
        Solve("cli-solve", scenario, limits, token);

    public static (string Json, int ExitCode) Verify(
        byte[] scenario, byte[] claim, SolveLimits limits, CancellationToken token) =>
        Verify("cli-verify", scenario, claim, limits, token);

    public static string Simulate(byte[] scenario, string worldId, string probeId, CancellationToken token) =>
        Simulate("cli-simulate", scenario, worldId, probeId, token);

    public static string Error(string requestId, string code, string path, string message) =>
        JsonSerializer.Serialize(new Response(1, requestId, false) { Error = new(code, path, message) }, Json.Response);

    private static string SolveBrowser(string id, SolvePayload payload) =>
        Solve(id, Bytes(payload.Scenario), ReadLimits(payload.Limits), CancellationToken.None);

    private static string VerifyBrowser(string id, VerifyPayload payload) =>
        Verify(id, Bytes(payload.Scenario), Bytes(payload.Claimed),
            ReadLimits(payload.Limits), CancellationToken.None).Json;

    private static string SimulateBrowser(string id, SimulatePayload payload) =>
        Simulate(id, Bytes(payload.Scenario), payload.WorldId, payload.ProbeId, CancellationToken.None);

    private static string Solve(string id, byte[] input, SolveLimits limits, CancellationToken token)
    {
        limits.Validate();
        var result = Solver.Solve(ScenarioInput.Read(input), limits, token);
        token.ThrowIfCancellationRequested();
        return Success(id, result, Json.SolveResult);
    }

    private static (string Json, int ExitCode) Verify(
        string id, byte[] input, byte[] claim, SolveLimits limits, CancellationToken token)
    {
        limits.Validate();
        var scenario = ScenarioInput.Read(input);
        if (claim.Length > ReportBytes)
            throw new InputError("INPUT_TOO_LARGE", "/claimed", "Report exceeds 3 MiB.");
        var doc = Read(claim, Json.JsonElement);
        if (doc.ValueKind != JsonValueKind.Object)
            throw new InputError("BAD_SCHEMA", "/claimed", "Expected a solve report.");
        if (doc.TryGetProperty("ok", out _))
        {
            var response = Read(doc, Json.Response);
            if (response.SchemaVersion != 1 || !ScenarioInput.IsId(response.RequestId) ||
                !response.Ok || response.Error is not null || response.Result is null)
                throw new InputError("BAD_SCHEMA", "/claimed", "Expected a successful solve response.");
            doc = response.Result.Value;
        }

        var result = ReportVerifier.Verify(scenario, Read(doc, Json.SolveResult), limits, token);
        token.ThrowIfCancellationRequested();
        var exitCode = result.Verdict switch { "valid" => 0, "invalid" => 3, _ => 4 };
        return (Success(id, result, Json.VerifyResult), exitCode);
    }

    private static string Simulate(string id, byte[] input, string worldId, string probeId, CancellationToken token)
    {
        var scenario = ScenarioInput.Read(input);
        var world = Array.Find(scenario.Worlds, item => item.Id == worldId)
            ?? throw new InputError("UNKNOWN_ID", "/worldId", "The world is absent from the scenario.");
        var probe = Array.Find(scenario.Probes, item => item.Id == probeId)
            ?? throw new InputError("UNKNOWN_ID", "/probeId", "The probe is absent from the catalogue.");
        var rows = Simulation.Trace(world, probe, scenario.Width);
        token.ThrowIfCancellationRequested();
        return Success(id, new SimulateResult(ScenarioInput.Digest(scenario), worldId, probeId,
            rows[^1][probe.Cell] - '0', rows), Json.SimulateResult);
    }

    private static SolveLimits ReadLimits(JsonElement source) =>
        source.ValueKind == JsonValueKind.Undefined ? SolveLimits.Default : Read(source, Json.SolveLimits);

    private static byte[] Bytes(JsonElement source) => Utf8.GetBytes(source.GetRawText());

    private static T Read<T>(JsonElement source, JsonTypeInfo<T> type) => Read(Bytes(source), type);

    private static T Read<T>(byte[] bytes, JsonTypeInfo<T> type)
    {
        try
        {
            _ = Utf8.GetCharCount(bytes);
            // Validate nested JsonElement payloads before dispatch or report unwrapping.
            using var document = JsonDocument.Parse(bytes, new JsonDocumentOptions
            {
                MaxDepth = 24,
                AllowDuplicateProperties = false
            });
            return document.RootElement.Deserialize(type)
                ?? throw new InputError("BAD_JSON", "", "Expected a JSON object.");
        }
        catch (Exception error) when (error is JsonException or DecoderFallbackException)
        {
            throw new InputError("BAD_JSON", "", "Expected strict UTF-8 JSON with all required fields.");
        }
    }

    private static string Success<T>(string id, T result, JsonTypeInfo<T> type) =>
        JsonSerializer.Serialize(new Response(1, id, true)
        {
            Result = JsonSerializer.SerializeToElement(result, type)
        }, Json.Response);
}
