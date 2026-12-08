#!/usr/bin/env python3
"""Compare the release CLI with the bundled independent Python oracle."""
from copy import deepcopy
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "research"))
from phase0_reference import compare

CLI = ROOT / "src/Counterlight.Cli/bin/Release/net10.0/Counterlight.Cli.dll"


def run(path, *args, exit_code=0):
    process = subprocess.run(
        ["dotnet", str(CLI), "solve", str(path), *args],
        capture_output=True, text=True, timeout=30, check=False,
    )
    assert process.returncode == exit_code, (path, process.stdout, process.stderr)
    reply = json.loads(process.stdout)
    assert reply["schemaVersion"] == 1 and reply["requestId"] == "cli-solve", reply
    assert reply["ok"] == (exit_code == 0), reply
    return reply["result"] if exit_code == 0 else reply["error"]


def check_fixtures():
    fixtures = sorted((ROOT / "fixtures").glob("*.json"))
    assert len(fixtures) == 7, fixtures
    for path in fixtures:
        scenario = json.loads(path.read_bytes())
        assert not scenario["observations"], path
        worlds = [(world["rule"], tuple(map(int, world["initial"]))) for world in scenario["worlds"]]
        labels = [world["classId"] for world in scenario["worlds"]]
        probes = [(tuple((edit["cell"], edit["value"]) for edit in probe["edits"]),
                   probe["tick"], probe["cell"], probe["cost"]) for probe in scenario["probes"]]
        oracle = compare(worlds, labels, probes)

        actual = run(path)
        for key, oracle_key in (("adaptive", "adaptive"), ("staticPanel", "static")):
            objective = actual[key]
            expected_cost = oracle[oracle_key]
            assert objective["lowerBound"] == objective["upperBound"] == expected_cost, (path, objective, oracle)
            if expected_cost is None:
                assert objective["status"] == "impossible", (path, objective)
                witness = objective["certificate"]
                indices = {world["id"]: index for index, world in enumerate(scenario["worlds"])}
                first, second = (indices[world_id] for world_id in witness["worldIds"])
                assert witness["kind"] == "witness" and first != second, (path, witness)
                assert labels[first] != labels[second], (path, witness)
                assert oracle["matrix"][first] == oracle["matrix"][second], (path, witness)
            else:
                assert objective["status"] == "optimal", (path, objective)

        print(f"PASS {path.stem}: adaptive={actual['adaptive']['upperBound']}, "
              f"fixed={actual['staticPanel']['upperBound']} (Python agrees)", flush=True)
    print(f"{len(fixtures)}/{len(fixtures)} bundled fixtures agree with the Python reference.", flush=True)


def check_cli_edges(directory):
    path = directory / "limits-case.json"
    initial = "0" * 64
    scenario = {
        "schemaVersion": 1, "id": "ring-boundaries", "width": 64,
        "worlds": [{"id": f"h{index:02}", "classId": "zero", "rule": 240, "initial": initial}
                   for index in range(63)] +
                  [{"id": "h63", "classId": "one", "rule": 240, "initial": initial[:-1] + "1"}],
        "probes": [{"id": f"q{index:03}", "edits": [{"cell": 63, "value": 0}],
                    "tick": 1, "cell": 0, "cost": 1} for index in range(127)] +
                  [{"id": "q127", "edits": [], "tick": 1, "cell": 0, "cost": 7}],
        "observations": [],
    }

    def write(doc):
        path.write_text(json.dumps(doc), encoding="utf-8")

    write(scenario)
    original = run(path)
    assert len(original["activeWorldIds"]) == 64, original
    assert original["adaptive"]["plan"]["root"] == "ffffffffffffffff", original
    assert original["adaptive"]["upperBound"] == original["staticPanel"]["upperBound"] == 7, original
    assert original["adaptive"]["status"] == original["staticPanel"]["status"] == "optimal", original
    assert original["staticPanel"]["certificate"]["kind"] == "staticProof", original
    assert original["staticPanel"]["plan"]["probeIds"] == ["q127"], original
    print("PASS 64-cell wrap, world bit 63, and probe 128 with a verified fixed-panel proof", flush=True)

    reordered = deepcopy(scenario)
    reordered["worlds"].reverse()
    reordered["probes"].reverse()
    write(reordered)
    assert run(path) == original
    print("PASS reordered input produces the same digest, policy, and certificate", flush=True)

    scenario["observations"] = [{"probeId": "q127", "outcome": 0}]
    write(scenario)
    actual = run(path)
    assert actual["adaptive"]["status"] == actual["staticPanel"]["status"] == "notNeeded", actual
    assert actual["adaptive"]["upperBound"] == actual["staticPanel"]["upperBound"] == 0, actual
    scenario["observations"].append({"probeId": "q000", "outcome": 1})
    write(scenario)
    actual = run(path)
    assert actual["activeWorldIds"] == [], actual
    assert actual["adaptive"]["status"] == actual["staticPanel"]["status"] == "inconsistent", actual
    print("PASS observations distinguish one surviving class from contradictory results", flush=True)

    scenario["observations"].clear()
    scenario["probes"][-1].update({"tick": 0, "cell": 63})
    write(scenario)
    actual = run(path, "--adaptive-states", "1", "--static-nodes", "1")
    for key, reason in (("adaptive", "stateLimit"), ("staticPanel", "nodeLimit")):
        objective = actual[key]
        assert objective["status"] == "bounded" and objective["reason"] == reason, actual
        assert objective["upperBound"] == 7 and "certificate" not in objective, actual
    print("PASS both work caps produce bounded plans, including a tick-zero measurement", flush=True)

    path.write_bytes(b'{"schemaVersion":1,"schemaVersion":1}')
    assert run(path, exit_code=2)["code"] == "BAD_JSON"
    print("PASS duplicate JSON keys are rejected", flush=True)


def check_witness_certificate_limit():
    result = run(ROOT / "fixtures/blindspot-k0.json", "--certificate-bytes", "1")
    assert result["stats"]["certificateBytes"] <= 1, result
    for key in ("adaptive", "staticPanel"):
        objective = result[key]
        assert objective["status"] == "bounded" and objective["reason"] == "certificateLimit", result
        assert "certificate" not in objective and objective["upperBound"] is None, result
    print("PASS a witness is withheld when its certificate exceeds the byte limit", flush=True)


if __name__ == "__main__":
    check_fixtures()
    with TemporaryDirectory() as directory:
        check_cli_edges(Path(directory))
    check_witness_certificate_limit()
