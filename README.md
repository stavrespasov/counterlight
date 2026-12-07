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

## Project status

The local reference has been checked against seven fixtures. The reference code and fixtures aren’t published in this repository yet. The next milestone is a C#/.NET CLI that reproduces those results from JSON inputs and checks its answers against the independent reference. The interactive browser lab comes after the CLI can do that reliably.
