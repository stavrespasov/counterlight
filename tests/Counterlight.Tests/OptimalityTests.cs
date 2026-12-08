using System.Text.Json;
using Counterlight.Core;

namespace Counterlight.Tests;

public class OptimalityTests
{
    [Fact]
    public void Switchboard_AdaptiveCostIs2_AnyStaticPanelNeeds3()
    {
        var result = Fixture("adaptive-gap");
        Assert.Equal(2, result.Adaptive.UpperBound);
        Assert.Equal(3, result.StaticPanel.UpperBound);
    }

    [Fact]
    public void BlindFringe_TwoEditsCannotSeparate_ThreeCan()
    {
        Assert.Equal("impossible", Fixture("blindspot-k2").Adaptive.Status);
        Assert.Equal(1, Fixture("blindspot-k3").Adaptive.UpperBound);
    }

    [Fact]
    public void OneThousandSmallScenariosAgreeWithExhaustiveReference()
    {
        var seeds = new ulong[] { 1, 0xC0FFEE, 0x1BADB002, 0xD1CEB00C, 0x9E3779B97F4A7C15 };
        foreach (var seed in seeds)
        {
            var generator = new SplitMix(seed);
            for (var i = 0; i < 200; i++)
            {
                var scenario = Generate(generator);
                var actual = Solver.Solve(scenario, SolveLimits.Default, CancellationToken.None);
                var expected = Reference(scenario);
                Assert.True(expected == (actual.Adaptive.UpperBound, actual.StaticPanel.UpperBound),
                    $"seed {seed:x}, case {i}: expected {expected}; " +
                    $"got {actual.Adaptive.UpperBound}, {actual.StaticPanel.UpperBound}");
                if (expected.Adaptive is not null)
                    Assert.True(expected.Adaptive <= expected.Fixed);
            }
        }
    }

    [Fact]
    public void RotationsScalingAndNuisanceDuplicationPreserveFiniteOptima()
    {
        var sample = ScenarioInput.Read(FixtureBytes("weighted-multitick"));
        var baseResult = Optima(sample);
        var rotated = sample with
        {
            Worlds = sample.Worlds.Select(w => w with { Initial = w.Initial[^1..] + w.Initial[..^1] }).ToArray(),
            Probes = sample.Probes.Select(p => p with
            {
                Cell = (p.Cell + 1) % sample.Width,
                Edits = p.Edits.Select(edit => edit with { Cell = (edit.Cell + 1) % sample.Width }).ToArray()
            }).ToArray()
        };
        Assert.Equal(baseResult, Optima(rotated));
        var doubled = sample with { Probes = sample.Probes.Select(p => p with { Cost = 2 * p.Cost }).ToArray() };
        Assert.Equal((baseResult.Adaptive * 2, baseResult.Fixed * 2), Optima(doubled));
        var duplicate = sample with { Worlds = [..sample.Worlds, sample.Worlds[0] with { Id = "z" }] };
        Assert.Equal(baseResult, Optima(duplicate));
        var increased = sample with { Probes = [sample.Probes[0] with { Cost = 50 }, .. sample.Probes[1..]] };
        var increasedCosts = Optima(increased);
        Assert.True(increasedCosts.Adaptive >= baseResult.Adaptive && increasedCosts.Fixed >= baseResult.Fixed);
    }

    private static (int? Adaptive, int? Fixed) Optima(Scenario scenario)
    {
        var result = Solver.Solve(scenario, SolveLimits.Default, CancellationToken.None);
        return (result.Adaptive.UpperBound, result.StaticPanel.UpperBound);
    }

    internal static byte[] FixtureBytes(string name) =>
        File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "fixtures", name + ".json"));

    private static SolveResult Fixture(string name)
    {
        using var root = JsonDocument.Parse(EngineProtocol.Solve(FixtureBytes(name), SolveLimits.Default, CancellationToken.None));
        return root.RootElement.GetProperty("result").Deserialize(ScenarioInput.Json.SolveResult)!;
    }

    private static Scenario Generate(SplitMix rng)
    {
        var width = 3 + rng.Choose(4);
        var worlds = Enumerable.Range(0, 3 + rng.Choose(4)).Select(i =>
            new World($"w{i}", $"c{rng.Choose(4)}", rng.Choose(256),
                new string(Enumerable.Range(0, width).Select(_ => rng.Choose(2) == 1 ? '1' : '0').ToArray()))).ToArray();
        var probes = Enumerable.Range(0, 1 + rng.Choose(6)).Select(i =>
            new Probe($"p{i}", Enumerable.Range(0, width).Where(_ => rng.Choose(4) == 0)
                .Select(cell => new Edit(cell, rng.Choose(2))).ToArray(),
                rng.Choose(5), rng.Choose(width), 1 + rng.Choose(8))).ToArray();
        return new(1, "generated", width, worlds, probes, []);
    }

    private static (int? Adaptive, int? Fixed) Reference(Scenario scenario)
    {
        var worlds = scenario.Worlds;
        var probes = scenario.Probes;
        var indices = Enumerable.Range(0, worlds.Length).ToArray();
        var matrix = worlds.Select(w => probes.Select(q => Simulation.ObserveScalar(w, q, scenario.Width)).ToArray()).ToArray();
        var fixedCost = int.MaxValue;
        for (var mask = 0; mask < 1 << probes.Length; mask++)
        {
            var tests = Enumerable.Range(0, probes.Length).Where(p => (mask & (1 << p)) != 0).ToArray();
            var classes = new Dictionary<int, string>();
            var separates = true;
            foreach (var world in indices)
            {
                var observed = tests.Aggregate(0, (key, p) => (key << 1) | matrix[world][p]);
                if (!classes.TryAdd(observed, worlds[world].ClassId) && classes[observed] != worlds[world].ClassId)
                {
                    separates = false;
                    break;
                }
            }
            if (separates)
                fixedCost = Math.Min(fixedCost, tests.Sum(p => probes[p].Cost));
        }

        return (ZeroOrCost(ExactTree(indices)), ZeroOrCost(fixedCost));

        int ExactTree(int[] remaining)
        {
            if (remaining.Select(i => worlds[i].ClassId).Distinct().Count() == 1)
                return 0;
            var best = int.MaxValue;
            for (var p = 0; p < probes.Length; p++)
            {
                var zero = remaining.Where(i => matrix[i][p] == 0).ToArray();
                var one = remaining.Where(i => matrix[i][p] == 1).ToArray();
                if (zero.Length == 0 || one.Length == 0)
                    continue;
                var branch = Math.Max(ExactTree(zero), ExactTree(one));
                if (branch != int.MaxValue)
                    best = Math.Min(best, probes[p].Cost + branch);
            }
            return best;
        }

        static int? ZeroOrCost(int cost) => cost == int.MaxValue ? null : cost;
    }

    private sealed class SplitMix(ulong state)
    {
        internal int Choose(int stop)
        {
            unchecked
            {
                state += 0x9E3779B97F4A7C15;
                var mix = state;
                mix = (mix ^ (mix >> 30)) * 0xBF58476D1CE4E5B9;
                mix = (mix ^ (mix >> 27)) * 0x94D049BB133111EB;
                return (int)((mix ^ (mix >> 31)) % (uint)stop);
            }
        }
    }
}
