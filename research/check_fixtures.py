#!/usr/bin/env python3
"""Replay shipped JSON inputs with the independent scalar oracle (no .NET needed)."""
from pathlib import Path
import json
from phase0_reference import compare

root = Path(__file__).resolve().parents[1]
expected = {
    "adaptive-gap": (2, 3), "blindspot-k0": (None, None),
    "blindspot-k1": (None, None), "blindspot-k2": (None, None),
    "blindspot-k3": (1, 1), "hidden-start": (1, 1),
    "weighted-multitick": (8, 11),
}
for name, goal in expected.items():
    doc = json.loads((root / "fixtures" / (name + ".json")).read_bytes())
    assert doc["schemaVersion"] == 1 and not doc["observations"], name
    w = [(x["rule"], tuple(map(int, x["initial"]))) for x in doc["worlds"]]
    labels = [x["classId"] for x in doc["worlds"]]
    assert all(len(s) == doc["width"] for _, s in w), name
    p = [(tuple((e["cell"], e["value"]) for e in x["edits"]),
          x["tick"], x["cell"], x["cost"]) for x in doc["probes"]]
    result = compare(w, labels, p)
    actual = (result["adaptive"], result["static"])
    assert actual == goal, (name, actual, goal)
    if goal == (None, None):
        assert result["witness"] is not None, name
    print(name, actual)
