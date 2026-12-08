using System.Text.Json;
using System.Text.Json.Serialization;

namespace Counterlight.Core;

internal sealed record Request(int SchemaVersion, string RequestId, string Op, JsonElement Payload);
internal sealed record SolvePayload(JsonElement Scenario, JsonElement Limits = default);
internal sealed record VerifyPayload(JsonElement Scenario, JsonElement Claimed, JsonElement Limits = default);
internal sealed record SimulatePayload(JsonElement Scenario, string WorldId, string ProbeId);
internal sealed record VerifyResult(string ScenarioDigest, string Verdict, VerifiedObjectives Objectives, VerifyIssue[] Issues);
internal sealed record VerifiedObjectives(string Adaptive, string StaticPanel);
internal sealed record VerifyIssue(string Path, string Message);
internal sealed record SimulateResult(string ScenarioDigest, string WorldId, string ProbeId, int Outcome, string[] Rows);

internal sealed record Response(int SchemaVersion, string RequestId, bool Ok)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public JsonElement? Result { get; init; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public WireError? Error { get; init; }
}

internal sealed record WireError(string Code, string Path, string Message);
internal sealed record SolveResult(
    string ScenarioDigest, string[] ActiveWorldIds, Objective<AdaptivePlan> Adaptive,
    Objective<StaticPlan> StaticPanel, Baselines Baselines, Stats Stats);

internal sealed record Objective<T>(string Status, int? LowerBound, int? UpperBound)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public T? Plan { get; init; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public Certificate? Certificate { get; init; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Reason { get; init; }
}

internal sealed record AdaptivePlan(string Root, PlanNode[] Nodes);
internal sealed record PlanNode(string Mask)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? ClassId { get; init; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? ProbeId { get; init; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Zero { get; init; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? One { get; init; }
}

internal sealed record StaticPlan(string[] ProbeIds);
internal sealed record Certificate(string Kind)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string[]? WorldIds { get; init; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public BellmanValue[]? Values { get; init; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string[]? Tokens { get; init; }
}

internal sealed record BellmanValue(string Mask, int Cost);
internal sealed record Baselines(int? AdaptiveCost, int? StaticCost);
internal sealed record Stats(int Predictions, int AdaptiveStates, int StaticNodes, int CertificateBytes);

[JsonSerializable(typeof(Scenario))]
[JsonSerializable(typeof(Request))]
[JsonSerializable(typeof(JsonElement))]
[JsonSerializable(typeof(SolvePayload))]
[JsonSerializable(typeof(VerifyPayload))]
[JsonSerializable(typeof(SimulatePayload))]
[JsonSerializable(typeof(SolveLimits))]
[JsonSerializable(typeof(SolveResult))]
[JsonSerializable(typeof(VerifyResult))]
[JsonSerializable(typeof(SimulateResult))]
[JsonSerializable(typeof(Response))]
[JsonSerializable(typeof(Certificate))]
internal sealed partial class WireJson : JsonSerializerContext;
