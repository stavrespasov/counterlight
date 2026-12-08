#!/usr/bin/env python3
"""Measure repeatable native CLI process latency on shipped and generated cases."""
import hashlib
import json
from pathlib import Path
import platform
from random import Random
from statistics import median
import subprocess
from tempfile import TemporaryDirectory
from time import perf_counter

root = Path(__file__).resolve().parents[1]
cli = root / "src/Counterlight.Cli/bin/Release/net10.0/Counterlight.Cli.dll"


def stress_scenario():
    rng = Random(0xC0FFEE)
    worlds = [
        {"id": f"h{i:02}", "classId": f"class-{i // 2}", "rule": 204,
         "initial": f"{i:04b}" + "".join(str(rng.randrange(2)) for _ in range(8))}
        for i in range(16)
    ]
    probes = [
        {"id": f"p{i:02}", "edits": [], "tick": i % 4,
         "cell": i, "cost": 1 + rng.randrange(5)}
        for i in range(12)
    ]
    return {"schemaVersion": 1, "id": "benchmark-16", "width": 12,
            "worlds": worlds, "probes": probes, "observations": []}


def measure(path):
    times, digests = [], []
    for _ in range(5):
        start = perf_counter()
        raw = subprocess.check_output(["dotnet", str(cli), "solve", str(path)], timeout=30)
        times.append(round(1000 * (perf_counter() - start), 1))
        digests.append(hashlib.sha256(raw).hexdigest())
    assert len(set(digests)) == 1, path
    result = json.loads(raw)["result"]
    objective = [result[k] for k in ("adaptive", "staticPanel")]
    return {"scenario": path.stem, "adaptive": objective[0]["upperBound"],
            "fixed": objective[1]["upperBound"], "statuses": [item["status"] for item in objective],
            "medianMs": median(times), "minMs": min(times), "maxMs": max(times)}


with TemporaryDirectory() as temporary:
    generated = Path(temporary) / "benchmark-16.json"
    generated.write_text(json.dumps(stress_scenario()), encoding="utf-8")
    print(json.dumps({"scope": "Native process startup plus solve, five repetitions",
                      "platform": f"{platform.system()} {platform.machine()}",
                      "sdk": subprocess.check_output(["dotnet", "--version"], text=True).strip(),
                      "results": [measure(path) for path in [
                          root / "fixtures/adaptive-gap.json", root / "fixtures/weighted-multitick.json",
                          generated]]}, indent=2))
