using System.Numerics;

namespace Counterlight.Core;

internal static class ProofChecks
{
    internal static void AdaptivePlan(Prediction prediction, AdaptivePlan plan, int cost)
    {
        var nodes = plan.Nodes.ToDictionary(node => node.Mask, StringComparer.Ordinal);
        var probes = prediction.Scenario.Probes.Select((probe, index) => (probe.Id, index))
            .ToDictionary(item => item.Id, item => item.index, StringComparer.Ordinal);
        var visited = new HashSet<ulong>();
        Require(plan.Root == Prediction.Format(prediction.Active));
        Require(Visit(prediction.Active) == cost && visited.Count == nodes.Count);

        int Visit(ulong mask)
        {
            Require(visited.Add(mask));
            var node = nodes[Prediction.Format(mask)];
            if (node.ClassId is not null)
            {
                Require(prediction.IsTerminal(mask) && node.ClassId == prediction.Label(mask)
                    && node.ProbeId is null && node.Zero is null && node.One is null);
                return 0;
            }

            var index = probes[node.ProbeId!];
            var (zero, one) = prediction.Split(mask, index);
            Require(zero != 0 && one != 0 &&
                node.Zero == Prediction.Format(zero) && node.One == Prediction.Format(one));
            return checked(prediction.Scenario.Probes[index].Cost + Math.Max(Visit(zero), Visit(one)));
        }
    }

    internal static void Bellman(
        Prediction prediction, IReadOnlyDictionary<ulong, AdaptiveChoice> values, int cost, SearchBudget budget)
    {
        var verified = new HashSet<ulong>();
        Require(Visit(prediction.Active) == cost && verified.Count == values.Count);

        int Visit(ulong mask)
        {
            var claimed = values[mask].Cost;
            if (!verified.Add(mask))
                return claimed;
            budget.Visit();

            if (prediction.IsTerminal(mask))
            {
                Require(claimed == 0);
                return 0;
            }

            var minimum = int.MaxValue;
            for (var probe = 0; probe < prediction.Ones.Length; probe++)
            {
                var ones = prediction.Ones[probe] & mask;
                var zeros = mask & ~ones;
                if (ones == 0 || zeros == 0)
                    continue;
                var worst = Math.Max(Visit(zeros), Visit(ones));
                minimum = Math.Min(minimum, checked(worst + prediction.Scenario.Probes[probe].Cost));
            }
            Require(claimed == minimum && minimum != int.MaxValue);
            return claimed;
        }
    }

    internal static void StaticPlan(StaticCover cover, int[] selected, int cost)
    {
        var covered = BigInteger.Zero;
        var total = 0;
        var previous = -1;
        foreach (var probe in selected)
        {
            Require(probe > previous && probe < cover.Probes.Length);
            previous = probe;
            total = checked(total + cover.Probes[probe].Cost);
            covered |= cover.Covers[probe];
        }
        Require(total == cost && covered == cover.AllPairs);
    }

    internal static void Enumerate(StaticCover cover, int goal, SearchBudget budget)
    {
        var subsets = 1 << cover.Probes.Length;
        for (var subset = 0; subset < subsets; subset++)
        {
            budget.Visit();
            var covered = BigInteger.Zero;
            var cost = 0;
            foreach (var probe in Prediction.Indices((ulong)subset))
            {
                cost = checked(cost + cover.Probes[probe].Cost);
                if (cost >= goal)
                    break;
                covered |= cover.Covers[probe];
            }
            Require(cost >= goal || covered != cover.AllPairs);
        }
    }

    internal static void StaticProof(StaticCover cover, string[] tokens, int goal, SearchBudget budget)
    {
        var next = 0;
        Visit(0, cover.AllPairs, 0);
        Require(next == tokens.Length);

        void Visit(int probe, BigInteger uncovered, int cost)
        {
            budget.Visit();
            Require(next < tokens.Length);
            var token = tokens[next++];
            switch (token)
            {
                case "cost":
                    Require(cost >= goal);
                    break;
                case "uncoverable":
                    Require(!uncovered.IsZero && (uncovered & cover.Suffix[probe]) != uncovered);
                    break;
                case "skipEmpty":
                    Require(probe < cover.Covers.Length && (uncovered & cover.Covers[probe]).IsZero);
                    Visit(probe + 1, uncovered, cost);
                    break;
                case "branch":
                    Require(probe < cover.Covers.Length && (uncovered & cover.Covers[probe]) != 0);
                    Visit(probe + 1, uncovered & ~cover.Covers[probe], checked(cost + cover.Probes[probe].Cost));
                    Visit(probe + 1, uncovered, cost);
                    break;
                default:
                    throw new InvalidOperationException("Unknown fixed-panel proof token.");
            }
        }
    }

    internal static void Require(bool condition)
    {
        if (!condition)
            throw new InvalidOperationException("Independent proof verification failed.");
    }
}
