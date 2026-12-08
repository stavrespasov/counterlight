using System.Text;
using System.Text.Json.Nodes;
using Counterlight.Core;

namespace Counterlight.Tests;

public class CertificateTests
{
    [Theory]
    [InlineData("adaptive-gap")]
    [InlineData("blindspot-k2")]
    [InlineData("weighted-multitick")]
    public void CorrectReportsCanBeVerified(string name)
    {
        var input = OptimalityTests.FixtureBytes(name);
        var result = EngineProtocol.Solve(input, SolveLimits.Default, CancellationToken.None);
        var (reply, code) = EngineProtocol.Verify(input, Encoding.UTF8.GetBytes(result),
            SolveLimits.Default, CancellationToken.None);
        Assert.Equal(0, code);
        Assert.Equal("valid", JsonNode.Parse(reply)!["result"]!["verdict"]!.GetValue<string>());
    }

    [Theory]
    [InlineData("witness")]
    [InlineData("digest")]
    [InlineData("wrongCost")]
    [InlineData("missingBellman")]
    [InlineData("extraBellman")]
    [InlineData("wrongEdge")]
    [InlineData("wrongPanel")]
    public void IncorrectClaimsAreRejected(string attack)
    {
        var input = OptimalityTests.FixtureBytes(attack == "witness" ? "blindspot-k2" : "adaptive-gap");
        var report = JsonNode.Parse(EngineProtocol.Solve(input, SolveLimits.Default, CancellationToken.None))!;
        var result = report["result"]!.AsObject();
        var adaptive = result["adaptive"]!.AsObject();
        var fixedPanel = result["staticPanel"]!.AsObject();
        switch (attack)
        {
            case "witness":
                adaptive["certificate"]!["worldIds"]![1] = "unknown";
                break;
            case "digest":
                result["scenarioDigest"] = new string('a', 64);
                break;
            case "wrongCost":
                adaptive["upperBound"] = 1;
                adaptive["lowerBound"] = 1;
                break;
            case "missingBellman":
                adaptive["certificate"]!["values"]!.AsArray().RemoveAt(0);
                break;
            case "extraBellman":
                adaptive["certificate"]!["values"]!.AsArray().Add(new JsonObject
                    { ["mask"] = "00000000000000ff", ["cost"] = 0 });
                break;
            case "wrongEdge":
                var nodes = adaptive["plan"]!["nodes"]!.AsArray();
                nodes.First(node => node!["probeId"] is not null)!["zero"] = "000000000000000f";
                break;
            case "wrongPanel":
                fixedPanel["plan"]!["probeIds"]!.AsArray().RemoveAt(0);
                break;
        }
        var (reply, code) = EngineProtocol.Verify(input, Encoding.UTF8.GetBytes(result.ToJsonString()),
            SolveLimits.Default, CancellationToken.None);
        Assert.Equal(3, code);
        Assert.Equal("invalid", JsonNode.Parse(reply)!["result"]!["verdict"]!.GetValue<string>());
    }

    [Fact]
    public void BoundedPlanVerifiesAndSmallProofBudgetIsInconclusive()
    {
        var scenario = OptimalityTests.FixtureBytes("adaptive-gap");
        var limited = SolveLimits.Default with { AdaptiveStates = 1, StaticNodes = 1 };
        var bounded = EngineProtocol.Solve(scenario, limited, CancellationToken.None);
        Assert.Equal("bounded", JsonNode.Parse(bounded)!["result"]!["adaptive"]!["status"]!.GetValue<string>());
        Assert.Equal(0, EngineProtocol.Verify(scenario, Encoding.UTF8.GetBytes(bounded),
            SolveLimits.Default, CancellationToken.None).ExitCode);
        var exact = EngineProtocol.Solve(scenario, SolveLimits.Default, CancellationToken.None);
        Assert.Equal(4, EngineProtocol.Verify(scenario, Encoding.UTF8.GetBytes(exact),
            limited, CancellationToken.None).ExitCode);
    }
}
