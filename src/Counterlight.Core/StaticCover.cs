using System.Numerics;

namespace Counterlight.Core;

internal sealed class StaticCover
{
    internal BigInteger[] Covers { get; }
    internal BigInteger[] Suffix { get; }
    internal BigInteger AllPairs { get; }
    internal Probe[] Probes { get; }

    internal StaticCover(Prediction prediction)
    {
        Probes = prediction.Scenario.Probes;
        var worlds = prediction.Scenario.Worlds;
        var active = Prediction.Indices(prediction.Active).ToArray();
        var pairs = (from first in active
                     from second in active
                     where first < second && worlds[first].ClassId != worlds[second].ClassId
                     select (first, second)).ToArray();

        AllPairs = (BigInteger.One << pairs.Length) - 1;
        Covers = new BigInteger[Probes.Length];
        Suffix = new BigInteger[Probes.Length + 1];
        for (var probe = Covers.Length - 1; probe >= 0; probe--)
        {
            var ones = prediction.Ones[probe];
            for (var index = 0; index < pairs.Length; index++)
            {
                var (first, second) = pairs[index];
                if ((((ones >> first) ^ (ones >> second)) & 1UL) != 0)
                    Covers[probe] |= BigInteger.One << index;
            }
            Suffix[probe] = Suffix[probe + 1] | Covers[probe];
        }
    }

    internal int[] Greedy()
    {
        var uncovered = AllPairs;
        var selected = new List<int>();
        while (!uncovered.IsZero)
        {
            var bestProbe = -1;
            var bestCount = 0;
            var bestCost = 1;
            for (var probe = 0; probe < Covers.Length; probe++)
            {
                var count = (int)BigInteger.PopCount(uncovered & Covers[probe]);
                var cost = Probes[probe].Cost;
                if (count > 0 && (count * bestCost > bestCount * cost ||
                    (count * bestCost == bestCount * cost && cost < bestCost)))
                {
                    bestProbe = probe;
                    bestCount = count;
                    bestCost = cost;
                }
            }
            selected.Add(bestProbe);
            uncovered &= ~Covers[bestProbe];
        }
        selected.Sort();
        return selected.ToArray();
    }

    internal (int[] Selected, bool Complete) Exact(int[] incumbent, SearchBudget budget)
    {
        var bestCost = Cost(incumbent);
        var selected = new List<int>();
        try
        {
            Visit(0, AllPairs, 0);
            return (incumbent, true);
        }
        catch (SearchLimit)
        {
            return (incumbent, false);
        }

        void Visit(int probe, BigInteger uncovered, int cost)
        {
            budget.Visit();
            if (cost >= bestCost)
                return;
            if (uncovered.IsZero)
            {
                incumbent = selected.ToArray();
                bestCost = cost;
                return;
            }
            if (!CanCover(probe, uncovered))
                return;

            if ((uncovered & Covers[probe]) != 0)
            {
                selected.Add(probe);
                Visit(probe + 1, uncovered & ~Covers[probe], checked(cost + Probes[probe].Cost));
                selected.RemoveAt(selected.Count - 1);
            }
            Visit(probe + 1, uncovered, cost);
        }
    }

    internal string[] Prove(int goal, SearchBudget budget, int byteBudget)
    {
        var tokens = new List<string>();
        var bytes = """{"kind":"staticProof","tokens":[]}""".Length;
        Visit(0, AllPairs, 0);
        return tokens.ToArray();

        void Add(string token)
        {
            bytes += token.Length + (tokens.Count == 0 ? 2 : 3);
            if (bytes > byteBudget)
                throw new CertificateLimit();
            tokens.Add(token);
        }

        void Visit(int probe, BigInteger uncovered, int cost)
        {
            budget.Visit();
            if (cost >= goal)
            {
                Add("cost");
                return;
            }
            if (uncovered.IsZero)
                throw new InvalidOperationException("The alleged fixed-panel optimum can be improved.");
            if (!CanCover(probe, uncovered))
            {
                Add("uncoverable");
                return;
            }
            if ((uncovered & Covers[probe]).IsZero)
                Add("skipEmpty");
            else
            {
                Add("branch");
                Visit(probe + 1, uncovered & ~Covers[probe], checked(cost + Probes[probe].Cost));
            }
            Visit(probe + 1, uncovered, cost);
        }
    }

    internal bool CanCover(int probe, BigInteger uncovered) => (uncovered & ~Suffix[probe]).IsZero;
    internal int Cost(IEnumerable<int> selected) => selected.Sum(probe => Probes[probe].Cost);
    internal StaticPlan MakePlan(IEnumerable<int> selected) => new(selected.Select(probe => Probes[probe].Id).ToArray());
}

internal sealed class CertificateLimit : Exception;
