# Counterlight release procedure

## Build and test from source

Use the .NET version in [global.json](../global.json), the Node version in [.node-version](../.node-version) and Python 3.11 or later. Native development has no WebAssembly workload dependency.

```sh
dotnet restore Counterlight.slnx --locked-mode -m:1
dotnet build Counterlight.slnx -c Release --no-restore -m:1
dotnet test Counterlight.slnx -c Release --no-build -m:1
python3 research/check_fixtures.py
python3 tests/check_cli.py

dotnet workload install wasm-tools wasm-experimental --skip-manifest-update
dotnet restore src/Counterlight.Browser --locked-mode -m:1
npm ci --prefix web
node scripts/build-web.mjs
npm --prefix web run build
npm --prefix web exec -- playwright install --with-deps chromium firefox webkit
npm --prefix web run test:e2e
```

The build copies the complete validated .NET 10 publish output from
`artifacts/wasm-publish/wwwroot/_framework` and writes a revision, SDK and runtime
hash in `web/dist/build-info.json`. Serve `web/dist` over HTTP with
`.wasm` as `application/wasm`. The app uses relative paths and works at the site
root or beneath a directory.

```sh
node scripts/serve-web.mjs 4173
```

The development server serves the same static files at `/` and
`/counterlight/` with the production test CSP. The built lab needs only its static
assets and runs entirely locally after loading. It needs no hosting API.

If a build environment rejects the .NET out-of-process task host with MSB4216,
set `COUNTERLIGHT_MSBUILD_IN_PROCESS=1` for `node scripts/build-web.mjs`.
This runs the same pinned WASM and linker tasks inside MSBuild.
The option is used only for the browser packaging step.

## Release gate

- Run the pinned CI workflow against the exact release commit. Native jobs
  build and run the self-contained Linux x64, Windows x64 and macOS ARM64
  binaries. The browser job tests Chromium, Firefox and WebKit and exports
  the static bundle.
- Review dependency audits, the static build manifest, the test results and
  the platform matrix. Reports and screenshots are local by default. Keep
  imported scenarios and unapproved holdout inputs out of the release.
- Archive the checked static directory and native binaries with their notices
  and checksums. Smoke-test from extracted copies, including the impossible
  witness and certificate verification. Keep the last known good full bundle.
- With maintainer approval, enable GitHub Actions as the Pages source and run
  **Publish Counterlight Pages** on `main`. That workflow reruns verification
  and publishes only the resulting static artifact. Tagging is a separate
  release action. Roll back by redeploying a known-good complete artifact.

For hosts with configurable headers, start with the policy in
[scripts/serve-web.mjs](../scripts/serve-web.mjs). No `unsafe-eval`, third-party
origins, or cross-origin isolation are required by the tested bundle.
