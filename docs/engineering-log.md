# Engineering log

## Witness certificate byte limit

The minimal reproducer uses the two worlds and single probe in [blindspot-k0](../fixtures/blindspot-k0.json).

```sh
dotnet run --project src/Counterlight.Cli -c Release --no-build -- solve fixtures/blindspot-k0.json --certificate-bytes 1
python3 tests/check_cli.py
```

The regression first failed with `certificateBytes=86` and two `impossible` objectives. The early witness return bypassed certificate budget accounting. The fix reserves space for each witness before emitting it, in adaptive then fixed-panel order. An objective that cannot fit its witness is `bounded` with reason `certificateLimit`. The rerun emitted zero certificate bytes with a one-byte limit and passed the regression.

The CLI suite also covers a 64-cell ring, 64 active worlds and 128 probes in one scenario. The last cell wraps to cell zero, the highest world bit survives intact, and only the last probe separates the two classes.

## Release candidate checks

- The native suite exercises every rule byte and every starting tape on rings of
  width 3 through 6, plus 1,000 deterministic small cost problems and imported
  report mutations. The Python process suite independently checks the seven
  bundled fixture outcomes.
- The first wrong-cost mutation test failed before reaching the verifier.
  Chained assignment attached the same `JsonNode` to two properties. Assigning
  two independent values reproduced the intended report mutation and the
  verifier rejected it. Run
  `dotnet test Counterlight.slnx -c Release -m:1 --filter IncorrectClaimsAreRejected`.
- The browser suite tests the actual packaged WASM worker on Chromium, Firefox
  and WebKit with the same-origin CSP, both root and nested URLs, 360 px
  keyboard use, native parity, file round trips, cancellation and staleness.
  A result received after a draft edit cannot populate the new revision.
- The local SDK install could not establish its out-of-process build task
  connection (MSB4216). `scripts/wasm-in-process.targets` runs the same native
  SDK tasks in MSBuild when explicitly enabled. The ordinary SDK path remains
  the default for CI.

## Native process latency sample

Run `python3 experiments/benchmark.py` from the repository root after building
Release. The sample below includes process startup and JSON output on the local
Linux x86_64 workspace with SDK 10.0.404. Each row represents five launches and
a byte-identical result across all five. Browser latency was outside this sample.

| Scenario | Adaptive | Fixed | Median ms | Min–max ms |
| --- | ---: | ---: | ---: | ---: |
| Switchboard | 2 | 3 | 184.9 | 171.0–280.8 |
| Weighted multi-tick | 8 | 11 | 190.2 | 183.4–248.8 |
| Generated 16-world case | 7 | 8 | 222.1 | 214.1–274.8 |

The benchmark reports the current machine's observations. The tests assert
deterministic correctness and carry no elapsed-time pass thresholds.
