# Engineering log

## Witness certificate byte limit

The minimal reproducer uses the two worlds and single probe in [blindspot-k0](../fixtures/blindspot-k0.json).

```sh
dotnet run --project src/Counterlight.Cli -c Release --no-build -- solve fixtures/blindspot-k0.json --certificate-bytes 1
python3 tests/check_cli.py
```

The regression first failed with `certificateBytes=86` and two `impossible` objectives. The early witness return bypassed certificate budget accounting. The fix reserves space for each witness before emitting it, in adaptive then fixed-panel order. An objective that cannot fit its witness is `bounded` with reason `certificateLimit`. The rerun emitted zero certificate bytes with a one-byte limit and passed the regression.

The CLI suite also covers a 64-cell ring, 64 active worlds and 128 probes in one scenario. The last cell wraps to cell zero, the highest world bit survives intact, and only the last probe separates the two classes.
