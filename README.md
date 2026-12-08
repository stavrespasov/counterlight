# Counterlight

**What’s the cheapest experiment that can tell two simulated worlds apart?**

I started exploring this question locally in October 2025. I’m putting Counterlight on GitHub now to finally share what I’ve worked on, show the first results, and build the C#/.NET version in the open.

## What it does

Counterlight studies tiny simulated worlds that evolve by different rules. Given a set of allowed experiments, it compares two strategies: pick every test up front, or choose each next test after seeing the previous result. If no allowed experiment separates two candidate rules, the reference checker can show a pair that gives the same answer to every test.

## First results

| Scenario | Adaptive | Fixed in advance |
| --- | ---: | ---: |
| Four rules, three equally priced probes | 2 | 3 |
| Weighted probes with unknown starting states | 8 | 11 |

These are exact worst-case costs for the specified examples, checked by exhaustive enumeration in the local Python reference. They aren’t performance benchmarks or claims about all simulations.

## Use the lab

**Switchboard** compares an adaptive policy costing 2 with a fixed panel costing
3. Replay each branch and inspect its probes. **Blind Fringe** shows two
differently labelled worlds with identical signatures. Raise the edit cap from
two to three to expose the distinguishing response.

The browser runs the same C# engine as the CLI in a dedicated WebAssembly
worker. Create or import a scenario, inspect real traces, and export a scenario
or locally verified report. The lab works from same-origin static files and
keeps scenarios on the device.

## Run the native CLI

Use the .NET SDK pinned in `global.json`. Python 3.11 or later runs the independent
fixture comparison.

```sh
dotnet restore Counterlight.slnx --locked-mode -m:1
dotnet build Counterlight.slnx -c Release --no-restore -m:1
dotnet test Counterlight.slnx -c Release --no-build -m:1
python3 tests/check_cli.py

dotnet run --project src/Counterlight.Cli -c Release --no-build -- solve fixtures/adaptive-gap.json > report.json
dotnet run --project src/Counterlight.Cli -c Release --no-build -- verify fixtures/adaptive-gap.json report.json
dotnet run --project src/Counterlight.Cli -c Release --no-build -- simulate fixtures/adaptive-gap.json r0 pattern-111
```

The versioned JSON result reports adaptive minimax cost under
`result.adaptive` and fixed total cost under `result.staticPanel`. A verified
optimum has equal lower and upper bounds. An impossible result includes a
cross-class witness. A bounded result includes the available guarantees and
the reason the search or certificate check ended.

## Build and verify the browser release

Follow [the release procedure](docs/release.md) to assemble and serve the
static files, test the worker against the CLI, and package the native release.
The [v1 data contract](docs/data-contracts.md) defines scenarios and reports.
See [security](SECURITY.md) for the application boundaries and
[the engineering log](docs/engineering-log.md) for regressions and reproduction.
