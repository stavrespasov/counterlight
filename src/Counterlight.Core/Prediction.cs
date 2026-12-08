using System.Numerics;

namespace Counterlight.Core;

internal sealed class Prediction
{
    internal Scenario Scenario { get; }
    internal ulong[] Ones { get; }
    internal ulong Active { get; }

    private readonly ulong[] classMasks;

    internal Prediction(Scenario scenario, Func<World, Probe, int, int> observe, CancellationToken token)
    {
        Scenario = scenario;
        Ones = new ulong[scenario.Probes.Length];
        for (var probe = 0; probe < Ones.Length; probe++)
        {
            token.ThrowIfCancellationRequested();
            for (var world = 0; world < scenario.Worlds.Length; world++)
                Ones[probe] |= (ulong)observe(scenario.Worlds[world], scenario.Probes[probe], scenario.Width) << world;
        }

        Active = scenario.Worlds.Length == 64 ? ulong.MaxValue : (1UL << scenario.Worlds.Length) - 1;
        var probeIndices = scenario.Probes.Select((probe, index) => (probe.Id, index))
            .ToDictionary(item => item.Id, item => item.index, StringComparer.Ordinal);
        foreach (var observation in scenario.Observations)
        {
            var ones = Ones[probeIndices[observation.ProbeId]];
            Active &= observation.Outcome == 1 ? ones : ~ones;
        }

        var masks = new Dictionary<string, ulong>(StringComparer.Ordinal);
        foreach (var world in Indices(Active))
        {
            var label = scenario.Worlds[world].ClassId;
            masks[label] = masks.GetValueOrDefault(label) | 1UL << world;
        }
        classMasks = scenario.Worlds.Select(world => masks.GetValueOrDefault(world.ClassId)).ToArray();
    }

    internal bool IsTerminal(ulong mask) =>
        mask == 0 || (mask & ~classMasks[BitOperations.TrailingZeroCount(mask)]) == 0;

    internal string Label(ulong mask) => Scenario.Worlds[BitOperations.TrailingZeroCount(mask)].ClassId;

    internal (ulong Zero, ulong One) Split(ulong mask, int probe)
    {
        var one = mask & Ones[probe];
        return (mask ^ one, one);
    }

    internal (int First, int Second)? Witness()
    {
        foreach (var first in Indices(Active))
        {
            foreach (var second in Indices(Active & ~classMasks[first]))
            {
                if (second > first && Ones.All(ones => (((ones >> first) ^ (ones >> second)) & 1UL) == 0))
                    return (first, second);
            }
        }
        return null;
    }

    internal int CrossClassCuts(ulong zero, ulong one)
    {
        var cuts = 0;
        foreach (var world in Indices(zero))
            cuts += BitOperations.PopCount(one & ~classMasks[world]);
        return cuts;
    }

    internal static IEnumerable<int> Indices(ulong mask)
    {
        while (mask != 0)
        {
            yield return BitOperations.TrailingZeroCount(mask);
            mask &= mask - 1;
        }
    }

    internal static string Format(ulong mask) => mask.ToString("x16", System.Globalization.CultureInfo.InvariantCulture);
}
