let run;

try {
  const { dotnet } = await import('./_framework/dotnet.js');
  const runtime = await dotnet.withDiagnosticTracing(false).create();
  const exports = await runtime.getAssemblyExports(runtime.getConfig().mainAssemblyName);
  run = exports.Counterlight.Browser.Bridge.Run;
  if (typeof run !== 'function') throw new Error('Engine export missing.');
  self.postMessage({ kind: 'ready' });
} catch {
  self.postMessage({ kind: 'startupError', message: 'The .NET runtime could not load. Retry or use the native CLI.' });
}

self.addEventListener('message', ({ data }) => {
  if (data?.kind !== 'request' || typeof data.json !== 'string' || !run) return;
  try {
    self.postMessage({ kind: 'response', json: run(data.json) });
  } catch {
    self.postMessage({ kind: 'startupError', message: 'The engine stopped. Retry or use the native CLI.' });
  }
});
