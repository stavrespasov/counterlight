using System.Globalization;
using System.Text.Json;

namespace Counterlight.Core;

internal static class ReportVerifier
{
    internal static VerifyResult Verify(
        Scenario scenario, SolveResult claim, SolveLimits limits, CancellationToken token)
    {
        var prediction = new Prediction(scenario, Simulation.ObserveScalar, token);
        var digest = ScenarioInput.Digest(scenario);
        var ids = Prediction.Indices(prediction.Active).Select(index => scenario.Worlds[index].Id);
        if (claim.ScenarioDigest != digest || claim.ActiveWorldIds is null || !ids.SequenceEqual(claim.ActiveWorldIds))
            return new(digest, "invalid", new("invalid", "invalid"),
                [new("/scenarioDigest", "The digest or surviving worlds do not match the scenario.")]);

        var issues = new List<VerifyIssue>();
        var cover = new StaticCover(prediction);
        var minimum = Enumerable.Range(0, cover.Probes.Length)
            .Where(i => !cover.Covers[i].IsZero).Select(i => cover.Probes[i].Cost).DefaultIfEmpty(0).Min();
        var remaining = limits.CertificateBytes;

        var adaptive = Check("/adaptive", () =>
        {
            var objective = claim.Adaptive;
            if (!CheckObjective(objective))
                return;
            if (objective.Plan is { } plan)
            {
                Require(Ordered(plan.Nodes.Select(node => node.Mask)));
                ProofChecks.AdaptivePlan(prediction, plan, objective.UpperBound!.Value);
            }
            if (objective.Status != "optimal")
                return;

            var proof = objective.Certificate!;
            Require(proof.Kind == "bellman" && proof.Values is not null &&
                proof.WorldIds is null && proof.Tokens is null);
            Reserve(proof);
            Require(Ordered(proof.Values!.Select(value => value.Mask)));
            var table = proof.Values!.ToDictionary(
                value => ParseMask(value.Mask), value => new AdaptiveChoice(value.Cost, -1));
            ProofChecks.Bellman(prediction, table, objective.UpperBound!.Value,
                new SearchBudget(limits.AdaptiveStates, token));
        });

        var fixedPanel = Check("/staticPanel", () =>
        {
            var objective = claim.StaticPanel;
            if (!CheckObjective(objective))
                return;
            if (objective.Plan is { } plan)
            {
                Require(Ordered(plan.ProbeIds));
                var selected = plan.ProbeIds.Select(id => Array.FindIndex(scenario.Probes, p => p.Id == id)).ToArray();
                ProofChecks.StaticPlan(cover, selected, objective.UpperBound!.Value);
            }
            if (objective.Status != "optimal")
                return;

            var proof = objective.Certificate!;
            Require(proof.WorldIds is null && proof.Values is null);
            Reserve(proof);
            var budget = new SearchBudget(limits.StaticNodes, token);
            var cost = objective.UpperBound!.Value;
            if (proof.Kind == "staticEnumerated" && proof.Tokens is null && cover.Probes.Length <= 16)
                ProofChecks.Enumerate(cover, cost, budget);
            else
            {
                Require(proof.Kind == "staticProof" && proof.Tokens is not null && cover.Probes.Length > 16);
                ProofChecks.StaticProof(cover, proof.Tokens!, cost, budget);
            }
        });

        var verdict = adaptive == "invalid" || fixedPanel == "invalid" ? "invalid"
            : adaptive == "inconclusive" || fixedPanel == "inconclusive" ? "inconclusive" : "valid";
        return new(digest, verdict, new(adaptive, fixedPanel), issues.ToArray());

        bool CheckObjective<T>(Objective<T> objective)
        {
            switch (objective.Status)
            {
                case "optimal":
                    Require(prediction.Active != 0 && !prediction.IsTerminal(prediction.Active)
                        && objective.LowerBound is > 0 && objective.LowerBound == objective.UpperBound
                        && objective.Plan is not null && objective.Certificate is not null && objective.Reason is null);
                    return true;
                case "bounded":
                    Require(!prediction.IsTerminal(prediction.Active) && objective.LowerBound >= 0
                        && objective.LowerBound <= minimum
                        && (objective.UpperBound is null ? objective.Plan is null
                            : objective.Plan is not null && objective.UpperBound >= objective.LowerBound)
                        && objective.Certificate is null && objective.Reason
                            is "stateLimit" or "nodeLimit" or "certificateLimit" or "verificationLimit");
                    return true;
                case "notNeeded":
                    Require(prediction.Active != 0 && prediction.IsTerminal(prediction.Active)
                        && objective.LowerBound == 0 && objective.UpperBound == 0
                        && objective.Plan is null && objective.Certificate is null && objective.Reason is null);
                    return false;
                case "inconsistent":
                    Require(prediction.Active == 0 && objective.LowerBound is null && objective.UpperBound is null
                        && objective.Plan is null && objective.Certificate is null && objective.Reason is null);
                    return false;
                case "impossible":
                    Require(objective.LowerBound is null && objective.UpperBound is null &&
                        objective.Plan is null && objective.Reason is null
                        && objective.Certificate is { Kind: "witness", Values: null, Tokens: null });
                    var proof = objective.Certificate!;
                    Require(proof.WorldIds is { Length: 2 } && Ordered(proof.WorldIds));
                    Reserve(proof);
                    var first = Array.FindIndex(scenario.Worlds, item => item.Id == proof.WorldIds![0]);
                    var second = Array.FindIndex(scenario.Worlds, item => item.Id == proof.WorldIds![1]);
                    Require(first >= 0 && second >= 0 && scenario.Worlds[first].ClassId != scenario.Worlds[second].ClassId
                        && (prediction.Active & (1UL << first)) != 0 && (prediction.Active & (1UL << second)) != 0
                        && prediction.Ones.All(ones => (((ones >> first) ^ (ones >> second)) & 1UL) == 0));
                    return false;
                default:
                    throw new InvalidOperationException();
            }
        }

        string Check(string path, Action check)
        {
            try
            {
                check();
                return "valid";
            }
            catch (Exception error) when (error is SearchLimit or CertificateLimit)
            {
                issues.Add(new(path, "The verification budget was reached."));
                return "inconclusive";
            }
            catch (Exception error) when (error is InvalidOperationException or NullReferenceException
                   or ArgumentException or FormatException or OverflowException or KeyNotFoundException or IndexOutOfRangeException)
            {
                issues.Add(new(path, "The objective or its evidence does not verify."));
                return "invalid";
            }
        }

        void Reserve(Certificate certificate)
        {
            var bytes = JsonSerializer.SerializeToUtf8Bytes(certificate, ScenarioInput.Json.Certificate).Length;
            if (bytes > remaining)
                throw new CertificateLimit();
            remaining -= bytes;
        }
    }

    private static bool Ordered(IEnumerable<string> values)
    {
        string? previous = null;
        foreach (var value in values)
        {
            if (value is null || StringComparer.Ordinal.Compare(previous, value) >= 0)
                return false;
            previous = value;
        }
        return true;
    }

    private static ulong ParseMask(string input)
    {
        var mask = ulong.Parse(input, NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture);
        Require(input == Prediction.Format(mask));
        return mask;
    }

    private static void Require(bool condition) => ProofChecks.Require(condition);
}
