#!/usr/bin/env python3
"""Archive the tested static bundle and Linux x64 CLI with constituent checksums."""
import hashlib
from pathlib import Path
import shutil
import stat
import sys
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parents[1]
output = Path(sys.argv[1]).resolve()
builds = root / "artifacts"
web = root / "web/dist"
native = builds / "native"
assert (web / "runtime/_framework/dotnet.js").is_file(), "Build the browser bundle first."
assert (web / "notices/dotnet-ThirdPartyNotices.txt").is_file(), "The web bundle requires .NET notices."
assert (native / "Counterlight.Cli").is_file(), "Publish the self-contained Linux x64 CLI first."

with TemporaryDirectory(prefix="counterlight-archive-") as path:
    staging = Path(path)
    shutil.copytree(web, staging / "web")
    shutil.copytree(native, staging / "cli-linux-x64")
    (staging / "cli-linux-x64/Counterlight.Cli").rename(staging / "cli-linux-x64/counterlight")
    shutil.copytree(root / "fixtures", staging / "fixtures")
    shutil.copy2(root / "LICENSE", staging / "LICENSE.txt")
    shutil.copy2(web / "notices/dotnet-LICENSE.txt", staging / "cli-linux-x64/dotnet-LICENSE.txt")
    shutil.copy2(web / "notices/dotnet-ThirdPartyNotices.txt", staging / "cli-linux-x64/dotnet-ThirdPartyNotices.txt")
    (staging / "README.txt").write_text(
        "Counterlight 0.1.0 release candidate\n\n"
        "Browser: from this directory run python3 -m http.server 4173 --bind 127.0.0.1 --directory web\n"
        "Open http://127.0.0.1:4173/ in a browser. The static files include the WASM engine.\n\n"
        "Linux x64 CLI: ./cli-linux-x64/counterlight solve fixtures/adaptive-gap.json\n"
        "The CLI also supports verify and simulate. Use --help for the commands.\n\n"
        "SHA256SUMS checks the files in this archive. From the extracted directory, run sha256sum -c SHA256SUMS.\n",
        encoding="utf-8",
    )
    files = sorted(file for file in staging.rglob("*") if file.is_file())
    checksums = "\n".join(f"{hashlib.sha256(file.read_bytes()).hexdigest()}  {file.relative_to(staging).as_posix()}"
                          for file in files)
    (staging / "SHA256SUMS").write_text(checksums + "\n", encoding="utf-8")
    with ZipFile(output, "w", compression=ZIP_DEFLATED, compresslevel=6) as archive:
        for file in [*files, staging / "SHA256SUMS"]:
            info = ZipInfo(file.relative_to(staging).as_posix())
            info.create_system = 3
            info.external_attr = (stat.S_IFREG | stat.S_IMODE(file.stat().st_mode)) << 16
            archive.writestr(info, file.read_bytes(), compress_type=ZIP_DEFLATED)
print(output)
