using System.Text.Json;

namespace Counterlight.Core;

public readonly record struct SolveLimits(int AdaptiveStates, int StaticNodes, int CertificateBytes)
{
    public static SolveLimits Default { get; } = new(50_000, 100_000, 1_048_576);

    internal void Validate()
    {
        if (AdaptiveStates < 1 || AdaptiveStates > Default.AdaptiveStates ||
            StaticNodes < 1 || StaticNodes > Default.StaticNodes ||
            CertificateBytes < 1 || CertificateBytes > Default.CertificateBytes)
            throw new InputError("BAD_SCHEMA", "/limits", "Limits must be positive and no larger than their defaults.");
    }
}

public static class SolveRequest
{
    public const int MaxInputBytes = 1_048_576;
    private const string RequestId = "cli-solve";

    public static string Run(ReadOnlySpan<byte> scenarioJson, SolveLimits limits, CancellationToken token)
    {
        limits.Validate();
        var scenario = ScenarioInput.Read(scenarioJson);
        var result = Solve(scenario, limits, token);
        token.ThrowIfCancellationRequested();
        return JsonSerializer.Serialize(new Response(1, RequestId, true) { Result = result }, ScenarioInput.Json.Response);
    }

    public static string Error(string code, string path, string message) =>
        JsonSerializer.Serialize(new Response(1, RequestId, false) { Error = new(code, path, message) },
            ScenarioInput.Json.Response);

    private static SolveResult Solve(Scenario scenario, SolveLimits limits, CancellationToken token)
    {
        var prediction = new Prediction(scenario, Simulation.ObservePacked, token);
        var scalar = new Prediction(scenario, Simulation.ObserveScalar, token);
        ProofChecks.Require(prediction.Active == scalar.Active && prediction.Ones.SequenceEqual(scalar.Ones));
        var activeIds = Prediction.Indices(prediction.Active).Select(index => scenario.Worlds[index].Id).ToArray();
        var digest = ScenarioInput.Digest(scenario);
        var predictions = scenario.Worlds.Length * scenario.Probes.Length;
        if (prediction.Active == 0)
            return Terminal("inconsistent", null, null);
        if (prediction.IsTerminal(prediction.Active))
            return Terminal("notNeeded", 0, null);

        if (prediction.Witness() is { } pair)
        {
            var (first, second) = pair;
            ProofChecks.Require(scenario.Worlds[first].ClassId != scenario.Worlds[second].ClassId &&
                scalar.Ones.All(ones => ((ones >> first) & 1UL) == ((ones >> second) & 1UL)));
            return Terminal("impossible", null, new("witness")
            {
                WorldIds = [scenario.Worlds[first].Id, scenario.Worlds[second].Id]
            });
        }

        var cover = new StaticCover(prediction);
        var scalarCover = new StaticCover(scalar);
        var lowerBound = Enumerable.Range(0, cover.Probes.Length)
            .Where(probe => !cover.Covers[probe].IsZero).Min(probe => cover.Probes[probe].Cost);

        var adaptiveBudget = new SearchBudget(limits.AdaptiveStates, token);
        var staticBudget = new SearchBudget(limits.StaticNodes, token);
        var greedyAdaptive = Adaptive.Greedy(prediction);
        var greedyStatic = cover.Greedy();
        var remainingBytes = limits.CertificateBytes;

        var adaptive = SolveAdaptive();
        var staticPanel = SolveStatic();
        return new(digest, activeIds, adaptive, staticPanel,
            new(greedyAdaptive[prediction.Active].Cost, cover.Cost(greedyStatic)),
            new(predictions, adaptiveBudget.Count, staticBudget.Count, limits.CertificateBytes - remainingBytes));

        SolveResult Terminal(string status, int? cost, Certificate? certificate)
        {
            var bytes = 0;
            var adaptive = MakeObjective<AdaptivePlan>();
            var staticPanel = MakeObjective<StaticPlan>();
            return new(digest, activeIds, adaptive, staticPanel,
                new(cost, cost), new(predictions, 0, 0, bytes));

            Objective<T> MakeObjective<T>()
            {
                if (certificate is null)
                    return new(status, cost, cost);

                var size = SizeOf(certificate);
                if (size > limits.CertificateBytes - bytes)
                    return new("bounded", 0, null) { Reason = "certificateLimit" };

                bytes += size;
                return new(status, cost, cost) { Certificate = certificate };
            }
        }

        Objective<AdaptivePlan> SolveAdaptive()
        {
            var choices = greedyAdaptive;
            try
            {
                choices = Adaptive.Exact(prediction, adaptiveBudget);
            }
            catch (SearchLimit)
            {
                return Result("stateLimit");
            }

            var cost = choices[prediction.Active].Cost;
            var certificate = new Certificate("bellman")
            {
                Values = choices.OrderBy(entry => entry.Key)
                    .Select(entry => new BellmanValue(Prediction.Format(entry.Key), entry.Value.Cost)).ToArray()
            };
            var size = SizeOf(certificate);
            if (size > remainingBytes)
                return Result("certificateLimit");

            ProofChecks.Bellman(scalar, choices, cost, new(limits.AdaptiveStates, token));
            remainingBytes -= size;
            return Result(null, certificate);

            Objective<AdaptivePlan> Result(string? reason, Certificate? proof = null)
            {
                var plan = Adaptive.MakePlan(prediction, choices);
                var cost = choices[prediction.Active].Cost;
                ProofChecks.AdaptivePlan(scalar, plan, cost);
                return new(reason is null ? "optimal" : "bounded", reason is null ? cost : lowerBound, cost)
                    { Plan = plan, Certificate = proof, Reason = reason };
            }
        }

        Objective<StaticPlan> SolveStatic()
        {
            var (selected, complete) = cover.Exact(greedyStatic, staticBudget);
            var cost = cover.Cost(selected);
            ProofChecks.StaticPlan(scalarCover, selected, cost);
            if (!complete)
                return Result("nodeLimit");

            Certificate certificate;
            try
            {
                certificate = cover.Probes.Length <= 16
                    ? new("staticEnumerated")
                    : new("staticProof") { Tokens = cover.Prove(cost, staticBudget, remainingBytes) };
            }
            catch (SearchLimit)
            {
                return Result("nodeLimit");
            }
            catch (CertificateLimit)
            {
                return Result("certificateLimit");
            }

            var size = SizeOf(certificate);
            if (size > remainingBytes)
                return Result("certificateLimit");

            var verificationBudget = new SearchBudget(limits.StaticNodes, token);
            try
            {
                if (certificate.Tokens is { } tokens)
                    ProofChecks.StaticProof(scalarCover, tokens, cost, verificationBudget);
                else
                    ProofChecks.Enumerate(scalarCover, cost, verificationBudget);
            }
            catch (SearchLimit)
            {
                return Result("verificationLimit");
            }

            remainingBytes -= size;
            return Result(null, certificate);

            Objective<StaticPlan> Result(string? reason, Certificate? proof = null) =>
                new(reason is null ? "optimal" : "bounded", reason is null ? cost : lowerBound, cost)
                    { Plan = cover.MakePlan(selected), Certificate = proof, Reason = reason };
        }
    }

    private static int SizeOf(Certificate certificate) =>
        JsonSerializer.SerializeToUtf8Bytes(certificate, ScenarioInput.Json.Certificate).Length;
}
