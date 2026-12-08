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

## Run the native CLI

Use the .NET 10 SDK pinned in `global.json`. Python 3.11 or later runs the independent fixture comparison.

```sh
dotnet restore Counterlight.slnx --locked-mode -m:1
dotnet build Counterlight.slnx -c Release --no-restore -m:1
dotnet run --project src/Counterlight.Cli -c Release --no-build -- solve fixtures/adaptive-gap.json
python3 tests/check_cli.py
```

The CLI accepts a schema-version 1 scenario JSON file. It reports the adaptive minimax cost under `result.adaptive` and the minimum fixed-panel cost under `result.staticPanel`. A verified optimum has equal lower and upper bounds. Indistinguishable classes produce a witness when it fits the certificate limit. If a search or verification limit is reached, read the reported bounds and reason.

This milestone ships the native `solve` command and a process-level comparison against the bundled Python oracle. It covers the seven bundled fixtures, including weighted multi-tick probes and latent initial states.
