import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const project = join(root, 'src/Counterlight.Browser/Counterlight.Browser.csproj');
const published = join(root, 'artifacts/wasm-publish');
const runtime = join(root, 'web/public/runtime/_framework');
const manifest = join(root, 'web/public/build-info.json');
rmSync(published, { recursive: true, force: true });
rmSync(runtime, { recursive: true, force: true });
rmSync(manifest, { force: true });
const command = (file, args) => execFileSync(file, args, { cwd: root, encoding: 'utf8' }).trim();
const publish = ['publish', project, '-c', 'Release', '--no-restore', '-o', published, '-m:1'];
if (process.env.COUNTERLIGHT_MSBUILD_IN_PROCESS === '1')
  publish.push(`-p:CustomAfterMicrosoftCommonTargets=${join(root, 'scripts/wasm-in-process.targets')}`);
execFileSync('dotnet', publish, { cwd: root, stdio: 'inherit' });

function folders(path) {
  return [path, ...readdirSync(path, { withFileTypes: true })
    .filter(entry => entry.isDirectory()).flatMap(entry => folders(join(path, entry.name)))];
}

function digest(directory) {
  const aggregate = createHash('sha256');
  const files = folders(directory).flatMap(folder => readdirSync(folder, { withFileTypes: true })
    .filter(entry => entry.isFile()).map(entry => join(folder, entry.name))).sort();
  for (const file of files) {
    const name = relative(directory, file).replaceAll('\\', '/');
    const hash = createHash('sha256').update(readFileSync(file)).digest('hex');
    aggregate.update(`${name}\0${hash}\n`);
  }
  return aggregate.digest('hex');
}

const candidates = folders(published).filter(directory => {
  if (!directory.endsWith('_framework')) return false;
  const files = readdirSync(directory);
  return files.includes('dotnet.js') && files.some(file => file.endsWith('.wasm')) &&
    files.some(file => /^dotnet\.runtime.*\.js$|^blazor\.boot\.json$/.test(file));
});
const hashes = candidates.map(digest);
if (!candidates.length || new Set(hashes).size !== 1)
  throw new Error(`Expected one runtime bundle, found ${JSON.stringify(candidates.map(x => relative(root, x)))}`);

mkdirSync(join(runtime, '..'), { recursive: true });
cpSync(candidates[0], runtime, { recursive: true });
const sdk = command('dotnet', ['--version']);
const sdkLine = command('dotnet', ['--list-sdks']).split('\n').find(line => line.startsWith(sdk + ' '));
const sdkRoot = sdkLine?.match(/\[(.*)\]/)?.[1];
if (!sdkRoot) throw new Error('Cannot locate the selected .NET SDK notices.');
const notices = join(root, 'web/public/notices');
mkdirSync(notices, { recursive: true });
cpSync(join(root, 'LICENSE'), join(notices, 'Counterlight-LICENSE.txt'));
cpSync(join(sdkRoot, '..', 'LICENSE.txt'), join(notices, 'dotnet-LICENSE.txt'));
cpSync(join(sdkRoot, '..', 'ThirdPartyNotices.txt'), join(notices, 'dotnet-ThirdPartyNotices.txt'));
writeFileSync(manifest, JSON.stringify({
  schemaVersion: 1, revision: command('git', ['rev-parse', 'HEAD']),
  sdk, node: process.version,
  frameworkSha256: hashes[0],
}, null, 2) + '\n');
console.log(`Packaged runtime from ${relative(root, candidates[0])}`);
