import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const root = fileURLToPath(new URL('../../', import.meta.url));
const cli = fileURLToPath(new URL('../../src/Counterlight.Cli/bin/Release/net10.0/Counterlight.Cli.dll', import.meta.url));
const base = '/counterlight/';

const cost = (page: Page, heading: string) => page.locator('.cost-card')
  .filter({ has: page.getByRole('heading', { name: heading, exact: true }) }).locator('.metric');

async function exact(page: Page, adaptive: string, panel: string) {
  await expect(cost(page, 'Adaptive')).toHaveText(adaptive);
  await expect(cost(page, 'Fixed panel')).toHaveText(panel);
  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeHidden();
}

test('loads no runtime on landing, then replays, verifies and exports a real result', async ({ page }) => {
  const sources: string[] = [];
  page.on('request', request => sources.push(request.url()));
  await page.goto(base);
  await expect(page.getByRole('heading', { name: 'Find the experiment that tells two worlds apart.' })).toBeVisible();
  expect(sources.some(url => url.includes('/runtime/'))).toBe(false);
  await page.getByRole('link', { name: 'Run the 2-vs-3 experiment' }).click();
  await exact(page, '2', '3');
  await expect(page.getByRole('heading', { name: 'r0 · Rule 0 Read 0' })).toBeVisible();
  await page.getByRole('button', { name: 'Outcome 0', exact: true }).click();
  await expect(page.locator('.decision-path')).toContainText('pattern-111 → 0');
  await page.getByRole('button', { name: 'Outcome 1', exact: true }).click();
  await expect(page.locator('.decision-path')).toContainText('Class rule-64');
  await page.getByRole('button', { name: 'Reset branch' }).click();
  await page.getByRole('button', { name: 'Verify evidence' }).click();
  await expect(page.getByText('Evidence verified locally.', { exact: true }).first()).toBeVisible();
  const exportedReport = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export report' }).click();
  const report = await exportedReport;
  expect(report.suggestedFilename()).toBe('adaptive-gap-report.json');
  await page.locator('#report-file').setInputFiles(await report.path());
  await expect(page.getByText('Imported report · valid')).toBeVisible();
  expect(sources.some(url => url.endsWith('.wasm'))).toBe(true);
  expect(sources.every(url => new URL(url).hostname === '127.0.0.1')).toBe(true);
});

test('exhibits an actual collision and separates it at edit cap three', async ({ page }) => {
  await page.goto(base + '#/lab?fixture=blindspot-k2');
  await exact(page, '—', '—');
  await expect(page.getByText('r0 and r128 match on every included probe and have different target classes.').first()).toBeVisible();
  await page.getByText('Response signatures', { exact: true }).click();
  const signatures = page.getByRole('region', { name: 'Response signatures' });
  await expect(signatures).toBeVisible();
  const rows = signatures.getByRole('rowgroup').nth(1).getByRole('row');
  await expect(rows).toHaveCount(2);
  const first = rows.nth(0).getByRole('cell');
  const second = rows.nth(1).getByRole('cell');
  const cells = await first.count();
  expect(cells).toBeGreaterThan(2);
  for (let index = 2; index < cells; index++)
    expect(await first.nth(index).innerText()).toBe(await second.nth(index).innerText());
  await page.getByLabel('Edit cap').selectOption('3');
  await exact(page, '1', '1');
  await expect(page.locator('.trace-plate').filter({ hasText: 'r128 · Rule 128' })).toContainText('Read 1');
});

test('matches native payloads for all fixture reports with external requests blocked', async ({ page }) => {
  await page.route('**/*', route => {
    if (new URL(route.request().url()).hostname !== '127.0.0.1') return route.abort('blockedbyclient');
    return route.continue();
  });
  const fixtures = (await readdir(root + 'fixtures')).filter(name => name.endsWith('.json')).sort();
  const scenarios = await Promise.all(fixtures.map(name => readFile(root + 'fixtures/' + name, 'utf8').then(JSON.parse)));
  await page.goto(base);
  const responses = await page.evaluate(async scenarios => {
    const worker = new Worker(new URL('runtime/worker.js', location.href), { type: 'module' });
    const output = [];
    async function listen(expected: string) {
      return new Promise<any>((resolve, reject) => {
        worker.addEventListener('message', ({ data }) => {
          if (data.kind === 'startupError') reject(new Error(data.message));
          else if (data.kind === expected) resolve(data);
          else reject(new Error(`Unexpected worker message ${data.kind}`));
        }, { once: true });
        worker.addEventListener('error', () => reject(new Error('Worker error')), { once: true });
      });
    }
    await listen('ready');
    for (const [index, scenario] of scenarios.entries()) {
      const session = listen('response');
      worker.postMessage({ kind: 'request', json: JSON.stringify({
        schemaVersion: 1, requestId: `test-${index}`, op: 'solve', payload: { scenario },
      }) });
      const reply = JSON.parse((await session).json);
      if (!reply.ok) throw new Error(JSON.stringify(reply.error));
      output.push(reply.result);
    }
    const last = scenarios[0];
    const session = listen('response');
    worker.postMessage({ kind: 'request', json: JSON.stringify({
      schemaVersion: 1, requestId: 'test-trace', op: 'simulate',
      payload: { scenario: last, worldId: 'r0', probeId: 'pattern-111' },
    }) });
    output.push(JSON.parse((await session).json).result);
    worker.terminate();
    return output;
  }, scenarios);
  const native = fixtures.map(name => JSON.parse(execFileSync('dotnet', [cli, 'solve', root + 'fixtures/' + name], { encoding: 'utf8' })).result);
  native.push(JSON.parse(execFileSync('dotnet', [cli, 'simulate', root + 'fixtures/adaptive-gap.json', 'r0', 'pattern-111'],
    { encoding: 'utf8' })).result);
  expect(responses).toEqual(native);
});

test('cancels a booting worker and recovers on the next run', async ({ page }) => {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  let first = true;
  await page.route('**/runtime/_framework/dotnet.js', async route => {
    if (first) {
      first = false;
      await wait;
    }
    await route.continue().catch(() => undefined);
  });
  await page.goto(base + '#/lab');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('status').first()).toContainText('Cancelled');
  await expect(page.locator('.cost-card')).toHaveCount(0);
  release();
  await page.getByRole('button', { name: 'Run analysis' }).click();
  await exact(page, '2', '3');
});

test('a missing runtime shows a real error and retains the draft for retry', async ({ page }) => {
  const block = '**/runtime/_framework/dotnet.js';
  await page.route(block, route => route.abort());
  await page.goto(base + '#/lab');
  await expect(page.locator('#lab-error')).toContainText(/runtime|worker/i);
  await expect(page.locator('.cost-card')).toHaveCount(0);
  await page.unroute(block);
  await page.getByRole('button', { name: 'Run analysis' }).click();
  await exact(page, '2', '3');
});

test('keyboard entry, narrow layout, import and invalid input handling', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const launch = page.getByRole('link', { name: 'Run the 2-vs-3 experiment' });
  await launch.focus();
  await page.keyboard.press('Enter');
  await exact(page, '2', '3');
  await expect(page.getByRole('navigation', { name: 'Lab sections' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.locator('#scenario-file').setInputFiles({
    name: 'duplicate.json', mimeType: 'application/json', buffer: Buffer.from('{"schemaVersion":1,"schemaVersion":1}'),
  });
  await expect(page.locator('#lab-error')).toContainText('Duplicate JSON key');
  await page.locator('#scenario-file').setInputFiles(root + 'fixtures/weighted-multitick.json');
  await expect(page.locator('#revision')).toContainText('RESULTS OUT OF DATE');
  await page.getByRole('button', { name: 'Run analysis' }).click();
  await exact(page, '8', '11');
});

test('editing during startup cannot publish a result for the previous revision', async ({ page }) => {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/runtime/_framework/dotnet.js', async route => {
    await wait;
    await route.continue().catch(() => undefined);
  }, { times: 1 });
  await page.goto(base + '#/lab');
  await page.getByLabel('Scenario ID').fill('changed-during-run');
  await page.getByLabel('Scenario ID').press('Tab');
  await expect(page.locator('#revision')).toHaveText('REVISION 2');
  release();
  await expect(page.locator('#engine-status')).toContainText('Draft changed during the solve');
  await expect(page.locator('.cost-card')).toHaveCount(0);
  await page.getByRole('button', { name: 'Run analysis' }).click();
  await exact(page, '2', '3');
});
