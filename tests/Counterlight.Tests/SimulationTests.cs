using Counterlight.Core;

namespace Counterlight.Tests;

public class SimulationTests
{
    [Fact]
    public void ScalarAndPackedAgreeForEveryRuleAndSmallTape()
    {
        for (var width = 3; width <= 6; width++)
        for (var pattern = 0; pattern < 1 << width; pattern++)
        for (var rule = 0; rule <= byte.MaxValue; rule++)
        {
            var initial = Convert.ToString(pattern, 2).PadLeft(width, '0');
            var world = new World("w", "target", rule, initial);
            var zero = new Probe("p", [], 4, 0, 1);
            var trace = Simulation.Trace(world, zero, width);
            for (var tick = 0; tick <= 4; tick++)
            for (var cell = 0; cell < width; cell++)
            {
                var packed = Simulation.ObservePacked(world, zero with { Tick = tick, Cell = cell }, width);
                if (packed != trace[tick][cell] - '0')
                    Assert.Fail($"Rule {rule}, tape {initial}, tick {tick}, cell {cell}");
            }
        }
    }

    [Theory]
    [InlineData(63, 240, 62, 0)]
    [InlineData(63, 170, 0, 62)]
    [InlineData(64, 240, 63, 0)]
    [InlineData(64, 170, 0, 63)]
    public void WrappedMovementAndResetUseBothEnds(int width, int rule, int from, int to)
    {
        var world = new World("w", "target", rule, new string('0', width));
        var probe = new Probe("p", [new(from, 1)], 1, to, 1);
        Assert.Equal(1, Simulation.ObservePacked(world, probe, width));
        Assert.Equal(0, Simulation.ObservePacked(world, probe with { Edits = [] }, width));
        var longProbe = probe with { Tick = 64 };
        Assert.Equal(Simulation.ObserveScalar(world, longProbe, width), Simulation.ObservePacked(world, longProbe, width));
    }

    [Theory]
    [InlineData(0, "00000")]
    [InlineData(204, "10100")]
    [InlineData(255, "11111")]
    public void KnownRulesHaveHandCalculatedTrajectories(int rule, string expected)
    {
        var world = new World("w", "class", rule, "00100");
        var probe = new Probe("p", [new(0, 1)], 1, 0, 1);
        Assert.Equal(["10100", expected], Simulation.Trace(world, probe, 5));
    }
}
