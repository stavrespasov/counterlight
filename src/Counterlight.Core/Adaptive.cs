namespace Counterlight.Core;

internal sealed record AdaptiveChoice(int Cost, int Probe);

internal static class Adaptive
{
    internal static Dictionary<ulong, AdaptiveChoice> Greedy(Prediction prediction)
    {
        var choices = new Dictionary<ulong, AdaptiveChoice>();
        Choose(prediction.Active);
        return choices;

        int Choose(ulong mask)
        {
            if (prediction.IsTerminal(mask))
            {
                choices.Add(mask, new(0, -1));
                return 0;
            }

            var bestProbe = -1;
            var bestCuts = 0;
            var bestCost = 1;
            for (var probe = 0; probe < prediction.Ones.Length; probe++)
            {
                var (zero, one) = prediction.Split(mask, probe);
                var cuts = prediction.CrossClassCuts(zero, one);
                var cost = prediction.Scenario.Probes[probe].Cost;
                if (cuts > 0 && (cuts * bestCost > bestCuts * cost ||
                    (cuts * bestCost == bestCuts * cost && cost < bestCost)))
                {
                    bestProbe = probe;
                    bestCuts = cuts;
                    bestCost = cost;
                }
            }

            var (left, right) = prediction.Split(mask, bestProbe);
            var total = checked(bestCost + Math.Max(Choose(left), Choose(right)));
            choices.Add(mask, new(total, bestProbe));
            return total;
        }
    }

    internal static Dictionary<ulong, AdaptiveChoice> Exact(Prediction prediction, SearchBudget budget)
    {
        var choices = new Dictionary<ulong, AdaptiveChoice>();
        Visit(prediction.Active);
        return choices;

        int Visit(ulong mask)
        {
            if (choices.TryGetValue(mask, out var saved))
                return saved.Cost;
            budget.Visit();

            if (prediction.IsTerminal(mask))
            {
                choices.Add(mask, new(0, -1));
                return 0;
            }

            var best = new AdaptiveChoice(int.MaxValue, -1);
            for (var probe = 0; probe < prediction.Ones.Length; probe++)
            {
                var (zero, one) = prediction.Split(mask, probe);
                if (zero == 0 || one == 0)
                    continue;

                var cost = checked(prediction.Scenario.Probes[probe].Cost + Math.Max(Visit(zero), Visit(one)));
                if (cost < best.Cost)
                    best = new(cost, probe);
            }
            choices.Add(mask, best);
            return best.Cost;
        }
    }

    internal static AdaptivePlan MakePlan(Prediction prediction, IReadOnlyDictionary<ulong, AdaptiveChoice> choices)
    {
        var nodes = new SortedDictionary<ulong, PlanNode>();
        Visit(prediction.Active);
        return new(Prediction.Format(prediction.Active), nodes.Values.ToArray());

        void Visit(ulong mask)
        {
            if (nodes.ContainsKey(mask))
                return;

            var probe = choices[mask].Probe;
            var node = new PlanNode(Prediction.Format(mask));
            if (probe < 0)
            {
                nodes.Add(mask, node with { ClassId = prediction.Label(mask) });
                return;
            }

            var (zero, one) = prediction.Split(mask, probe);
            nodes.Add(mask, node with
            {
                ProbeId = prediction.Scenario.Probes[probe].Id,
                Zero = Prediction.Format(zero),
                One = Prediction.Format(one)
            });
            Visit(zero);
            Visit(one);
        }
    }
}
