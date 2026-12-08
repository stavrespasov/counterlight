#!/usr/bin/env python3
"""Check all three commands from an extracted or published native build."""
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

package = Path(sys.argv[1]).resolve()
binary = package / ("Counterlight.Cli.exe" if sys.platform == "win32" else "Counterlight.Cli")
fixture = Path(__file__).resolve().parents[1] / "fixtures" / "adaptive-gap.json"
if not binary.is_file():
    binary = binary.with_name("counterlight.exe" if sys.platform == "win32" else "counterlight")


def run(*arguments):
    return json.loads(subprocess.check_output([binary, *arguments], cwd=package, text=True, timeout=30))


solved = run("solve", fixture)
assert solved["ok"] and tuple(solved["result"][key]["upperBound"] for key in ("adaptive", "staticPanel")) == (2, 3)
with TemporaryDirectory(prefix="counterlight release ") as temporary:
    report = Path(temporary) / "solve report.json"
    report.write_text(json.dumps(solved), encoding="utf-8")
    assert run("verify", fixture, report)["result"]["verdict"] == "valid"
assert run("simulate", fixture, "r0", "pattern-111")["result"]["rows"] == ["0011100", "0000000"]
print("PASS packaged native CLI solve, verify (path with spaces), and simulate")
