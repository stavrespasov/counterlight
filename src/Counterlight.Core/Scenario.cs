using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Counterlight.Core;

internal sealed record Scenario(
    int SchemaVersion, string Id, int Width, World[] Worlds, Probe[] Probes,
    Observation[] Observations);
internal sealed record World(string Id, string ClassId, int Rule, string Initial);
internal sealed record Probe(string Id, Edit[] Edits, int Tick, int Cell, int Cost);
internal sealed record Edit(int Cell, int Value);
internal sealed record Observation(string ProbeId, int Outcome);

public sealed class InputError(string code, string path, string message) : Exception(message)
{
    public string Code { get; } = code;
    public string Path { get; } = path;
}

internal static class ScenarioInput
{
    internal static readonly WireJson Json = new(new JsonSerializerOptions
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        RespectRequiredConstructorParameters = true,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        AllowDuplicateProperties = false,
        MaxDepth = 24
    });

    internal static Scenario Read(ReadOnlySpan<byte> utf8)
    {
        if (utf8.Length > EngineProtocol.ScenarioBytes)
            throw new InputError("INPUT_TOO_LARGE", "", "Scenario exceeds 1 MiB.");

        Scenario scenario;
        try
        {
            _ = new UTF8Encoding(false, true).GetCharCount(utf8);
            scenario = JsonSerializer.Deserialize(utf8, Json.Scenario)
                ?? throw new InputError("BAD_SCENARIO", "", "Expected a scenario object.");
        }
        catch (Exception error) when (error is JsonException or DecoderFallbackException)
        {
            throw new InputError("BAD_JSON", "", "Expected strict UTF-8 scenario JSON with all required fields.");
        }

        if (scenario.SchemaVersion != 1)
            throw new InputError("BAD_SCHEMA", "/schemaVersion", "Expected schema version 1.");

        Require(IsId(scenario.Id), "/id", "Invalid scenario ID.");
        var width = scenario.Width;
        Require(width is >= 3 and <= 64, "/width", "Width must be 3 through 64.");
        Require(scenario.Worlds is { Length: >= 1 and <= 64 }, "/worlds", "Expected 1 to 64 worlds.");
        Require(scenario.Probes is { Length: <= 128 }, "/probes", "Expected up to 128 probes.");
        Require(scenario.Observations is { Length: <= 128 }, "/observations", "Expected up to 128 observations.");

        var worldIds = new HashSet<string>(StringComparer.Ordinal);
        for (var index = 0; index < scenario.Worlds!.Length; index++)
        {
            var path = $"/worlds/{index}";
            var world = scenario.Worlds[index];
            Require(world is not null, path, "Expected a world object.");
            Require(IsId(world!.Id) && worldIds.Add(world.Id), path + "/id", "Expected a unique world ID.");
            Require(IsId(world.ClassId), path + "/classId", "Invalid class ID.");
            Require(world.Rule is >= 0 and <= 255, path + "/rule", "Rule must be 0 through 255.");
            Require(world.Initial is not null && world.Initial.Length == width &&
                    world.Initial.All(bit => bit is '0' or '1'), path + "/initial", "Expected a row of width ASCII bits.");
        }

        var probeIds = new HashSet<string>(StringComparer.Ordinal);
        for (var index = 0; index < scenario.Probes!.Length; index++)
        {
            var path = $"/probes/{index}";
            var probe = scenario.Probes[index];
            Require(probe is not null, path, "Expected a probe object.");
            Require(IsId(probe!.Id) && probeIds.Add(probe.Id), path + "/id", "Expected a unique probe ID.");
            Require(probe.Tick is >= 0 and <= 64, path + "/tick", "Tick must be 0 through 64.");
            Require(probe.Cell >= 0 && probe.Cell < width, path + "/cell", "Cell is outside the ring.");
            Require(probe.Cost is >= 1 and <= 1000, path + "/cost", "Cost must be 1 through 1000.");
            Require(probe.Edits is not null && probe.Edits.Length <= width, path + "/edits", "Expected at most one edit per cell.");

            var editedCells = new HashSet<int>();
            for (var editIndex = 0; editIndex < probe.Edits!.Length; editIndex++)
            {
                var editPath = $"{path}/edits/{editIndex}";
                var edit = probe.Edits[editIndex];
                Require(edit is not null, editPath, "Expected an edit object.");
                Require(edit!.Cell >= 0 && edit.Cell < width && editedCells.Add(edit.Cell),
                    editPath + "/cell", "Expected a unique cell within the ring.");
                Require(IsBit(edit.Value), editPath + "/value", "Expected 0 or 1.");
            }
        }

        var observedIds = new HashSet<string>(StringComparer.Ordinal);
        for (var index = 0; index < scenario.Observations!.Length; index++)
        {
            var path = $"/observations/{index}";
            var observation = scenario.Observations[index];
            Require(observation is not null, path, "Expected an observation object.");
            Require(IsId(observation!.ProbeId) && observedIds.Add(observation.ProbeId),
                path + "/probeId", "Expected a unique observed probe ID.");
            if (!probeIds.Contains(observation.ProbeId))
                throw new InputError("UNKNOWN_ID", path + "/probeId", "The observed probe is absent from the catalogue.");
            Require(IsBit(observation.Outcome), path + "/outcome", "Expected 0 or 1.");
        }

        return scenario with
        {
            Worlds = scenario.Worlds.OrderBy(world => world.Id, StringComparer.Ordinal).ToArray(),
            Probes = scenario.Probes.OrderBy(probe => probe.Id, StringComparer.Ordinal)
                .Select(probe => probe with { Edits = probe.Edits.OrderBy(edit => edit.Cell).ToArray() }).ToArray(),
            Observations = scenario.Observations.OrderBy(observation => observation.ProbeId, StringComparer.Ordinal).ToArray()
        };
    }

    internal static string Digest(Scenario scenario) =>
        Convert.ToHexStringLower(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(scenario, Json.Scenario)));

    internal static bool IsId(string? value) =>
        value is { Length: > 0 and <= 48 } && char.IsAsciiLetterOrDigit(value[0]) &&
        value.All(c => char.IsAsciiLetterOrDigit(c) || c is '_' or '-');

    private static bool IsBit(int value) => value is 0 or 1;

    private static void Require(bool condition, string path, string message)
    {
        if (!condition)
            throw new InputError("BAD_SCENARIO", path, message);
    }
}
