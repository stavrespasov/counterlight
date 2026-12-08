import type { Limits, Scenario, Trace } from './contracts';
import { button, cells, download, el, select, table } from './dom';
import { editor } from './editor';
import { Cancelled, Engine } from './engine';
import { certificateNote, drawPanel, objectiveInfo, Playback } from './evidence';
import { blindFixture, blindScenario, choices, defaultFixture, fixtureName, loadFixture, maxReportBytes,
  maxScenarioBytes, readJson, scenarioFrom } from './scenarios';
import { renderTraces } from './stage';
import { reduce, type Action, type State } from './state';

type Operation = 'solve' | 'simulate' | 'verify' | 'signatures';
const storedKey = 'counterlight-draft-v1';

export function lab(main: HTMLElement, requested: string | null, retained?: State) {
  const engine = new Engine();
  const fixture = requested && fixtureName(requested) ? requested : defaultFixture;
  let state: State = {
    draft: loadFixture(fixture), fixture, dirty: false, revision: 1, history: [],
  };
  if (!requested) {
    if (retained) state = retained;
    else {
      try {
        const saved = localStorage.getItem(storedKey);
        if (saved) state = { ...state, draft: scenarioFrom(JSON.parse(saved)), fixture: 'custom', dirty: true };
      } catch {
        // An unavailable or incompatible saved draft does not prevent the lab from opening.
      }
    }
  }

  let invalidEditor = false;
  let operation: Operation | undefined;
  let serial = 0;
  let disposed = false;
  let worldId = state.draft.worlds[0].id;
  let compareId = state.draft.worlds[1]?.id ?? '';
  let probeId = state.draft.probes[0]?.id ?? '';
  let replacement: (() => void) | undefined;
  let traceKey = '';
  let playback: Playback | undefined;

  main.innerHTML = `
    <div class="lab wrap">
      <div class="lab-heading">
        <div><p class="eyebrow"><span class="signal" aria-hidden="true"></span> WORKBENCH</p><h1>Experiment lab</h1></div>
        <a href="#/methods?at=objectives" class="method-link">How costs are computed <span aria-hidden="true" class="arrow-diagonal"></span></a>
      </div>
      <div class="toolbar">
        <div class="toolbar-start"><label>Scenario <span id="fixture-slot"></span></label>
          <button type="button" id="import">Import JSON</button>
          <input type="file" id="scenario-file" accept=".json,application/json" hidden>
          <button type="button" id="undo">Undo</button><button type="button" id="reset">Reset</button>
        </div>
        <div class="toolbar-end"><button type="button" id="run" class="primary">Run analysis <span aria-hidden="true" class="run-mark"></span></button>
          <button type="button" id="cancel" hidden>Cancel</button></div>
      </div>
      <div id="confirm-replace" class="confirmation" hidden></div>
      <div class="engine-strip"><span id="engine-status" role="status">Loading .NET runtime</span><span id="revision"></span></div>
      <div class="lab-error" id="lab-error" role="alert" tabindex="-1" hidden></div>
      <nav class="lab-jumps" aria-label="Lab sections"><button type="button" data-jump="experiment">Experiment</button><button type="button" data-jump="evidence">Evidence</button><button type="button" data-jump="configure">Edit</button></nav>
      <div class="lab-grid">
        <aside class="editor-rail" id="configure" aria-labelledby="editor-heading">
          <div class="pane-title"><h2 id="editor-heading">Configuration</h2><span id="catalogue-size"></span></div>
          <div id="blind-selector"></div><div id="editor"></div>
        </aside>
        <section class="work-stage" id="experiment" aria-labelledby="stage-heading">
          <div class="pane-title"><h2 id="stage-heading">Experiment</h2><span>PERIODIC RING</span></div>
          <div id="trace-controls" class="trace-controls"></div>
          <div id="traces" class="traces"><p class="empty">The simulation will appear here after the engine loads.</p></div>
          <section aria-labelledby="comparison-heading" class="comparison">
            <div class="pane-title"><h2 id="comparison-heading">Cost comparison</h2><span>EXPERIMENT COST</span></div>
            <div id="comparison"></div>
          </section>
        </section>
        <aside class="audit" id="evidence" aria-labelledby="audit-heading">
          <div class="pane-title"><h2 id="audit-heading">Evidence</h2><span id="audit-state"></span></div>
          <div id="audit-evidence"></div>
          <details class="audit-section">
            <summary>Search limits</summary>
            <label>Adaptive states <input id="limit-adaptive" type="number" min="1" max="50000" value="50000" required></label>
            <label>Fixed search nodes <input id="limit-fixed" type="number" min="1" max="100000" value="100000" required></label>
            <label>Certificate bytes <input id="limit-bytes" type="number" min="1" max="1048576" value="1048576" required></label>
          </details>
          <section class="audit-actions" aria-label="Export and verify evidence">
            <button type="button" id="export-scenario">Export scenario</button>
            <button type="button" id="verify">Verify evidence</button>
            <button type="button" id="export-report">Export report</button>
            <button type="button" id="import-report">Verify imported report</button>
            <input id="report-file" type="file" accept=".json,application/json" hidden>
            <p id="file-result" class="small" role="status"></p>
          </section>
          <label class="save-setting"><input type="checkbox" id="remember"> Remember this draft on this device</label>
        </aside>
        <section class="details-zone" aria-label="Decision and signature evidence">
          <div class="strategy-grid"><section id="policy"></section><div id="panel"></div></div>
          <details id="signature">
            <summary>Response signatures</summary>
            <div id="signature-content"></div>
          </details>
        </section>
      </div>
    </div>`;

  const get = <T extends HTMLElement = HTMLElement>(id: string) => main.querySelector<T>(`#${id}`)!;
  const runButton = get<HTMLButtonElement>('run');
  const cancelButton = get<HTMLButtonElement>('cancel');
  const undoButton = get<HTMLButtonElement>('undo');
  const scenarioFile = get<HTMLInputElement>('scenario-file');
  const reportFile = get<HTMLInputElement>('report-file');
  const verifyButton = get<HTMLButtonElement>('verify');
  const reportButton = get<HTMLButtonElement>('export-report');
  const remember = get<HTMLInputElement>('remember');
  const signature = get<HTMLDetailsElement>('signature');
  let signatureWorldPage = 0;
  let signatureProbePage = 0;

  try { remember.checked = Boolean(localStorage.getItem(storedKey)); } catch {}
  remember.addEventListener('change', persist);
  const notify = (message: string) => { if (!disposed) get('engine-status').textContent = message; };
  const error = (message: string, focus = false) => {
    const target = get('lab-error');
    target.textContent = message;
    target.hidden = !message;
    if (message && focus) target.focus();
  };

  function dispatch(action: Action) {
    state = reduce(state, action);
    syncStatus();
  }

  function currentReport() { return state.snapshot?.revision === state.revision ? state.snapshot : undefined; }

  function syncStatus() {
    const snapshot = currentReport();
    get('revision').textContent = `REVISION ${state.revision}${state.snapshot && !snapshot ? ' · RESULTS OUT OF DATE' : ''}`;
    get('audit-state').textContent = snapshot?.verified?.verdict === 'valid' ? 'VERIFIED'
      : snapshot ? 'CURRENT' : state.snapshot ? 'OUT OF DATE' : 'WAITING';
    runButton.disabled = invalidEditor || operation !== undefined;
    cancelButton.hidden = operation === undefined;
    verifyButton.disabled = !snapshot || invalidEditor || operation !== undefined;
    reportButton.disabled = snapshot?.verified?.verdict !== 'valid';
    undoButton.disabled = !state.history.length && !invalidEditor;
    get<HTMLButtonElement>('export-scenario').disabled = invalidEditor;
  }

  function persist() {
    try {
      if (remember.checked && !invalidEditor) localStorage.setItem(storedKey, JSON.stringify(state.draft));
      else if (!remember.checked) localStorage.removeItem(storedKey);
    } catch { notify('This browser could not save the draft locally.'); }
  }

  function replace(next: () => void, message: string) {
    if (!state.dirty && !invalidEditor) return next();
    const area = get('confirm-replace');
    replacement = next;
    area.hidden = false;
    const discard = button('Replace draft', () => {
      const confirmed = replacement;
      clearReplacement();
      confirmed?.();
    }, 'primary');
    area.replaceChildren(el('span', message), discard, button('Keep editing', clearReplacement));
    discard.focus();
  }

  function clearReplacement() {
    replacement = undefined;
    get('confirm-replace').hidden = true;
    drawPicker();
  }

  function drawPicker() {
    const options: { value: string; label: string }[] = [...choices];
    if (state.fixture === 'custom') options.push({ value: 'custom', label: 'Custom scenario' });
    get('fixture-slot').replaceChildren(select('Scenario', options, state.fixture, key => {
      if (key !== 'custom') replace(() => apply(loadFixture(key), true, key, true, true),
        'Replace the edited draft with the selected scenario?');
    }));
  }

  function apply(scenario: Scenario, refresh: boolean, source?: string, clean = false, autoRun = false) {
    invalidEditor = false;
    error('');
    dispatch({ type: 'change', scenario, fixture: source, clean });
    traceKey = '';
    if (refresh) drawEditor();
    drawPicker();
    drawTraceControls();
    drawReport();
    matrixControls();
    persist();
    if (autoRun && !operation) void solve();
  }

  function drawEditor() {
    const area = get('blind-selector');
    area.replaceChildren();
    if (state.fixture === blindFixture) {
      const level = Math.max(0, ...state.draft.probes.map(probe => probe.edits.filter(edit => edit.value === 1).length));
      const control = select('Edit cap', [0, 1, 2, 3].map(value =>
        ({ value: String(value), label: `${value} cells set to 1` })), String(level), raw => {
        const update = () => {
          const scenario = blindScenario(Number(raw));
          probeId = scenario.probes.at(-1)?.id ?? '';
          apply(scenario, true, blindFixture, true, true);
        };
        replace(update, 'Changing the edit cap replaces the Blind Fringe draft.');
      });
      const label = el('label', undefined, 'edit-cap');
      label.append(el('span', 'Edit cap'), control, el('small', 'Regenerates the allowed starting patterns.'));
      area.append(label);
    }
    editor(get('editor'), state.draft, (draft, refresh) => apply(draft, refresh),
      message => error(message), () => {
        if (!invalidEditor) dispatch({ type: 'touch' });
        invalidEditor = true;
        syncStatus();
        drawReport();
      }, focusWorld, focusProbe);
  }

  function focusWorld(id: string) {
    worldId = id;
    drawTraceControls();
    if (!operation) void simulate();
  }

  function focusProbe(id: string) {
    probeId = id;
    drawTraceControls();
    if (!operation) void simulate();
  }

  function drawTraceControls() {
    const scenario = state.draft;
    const worlds = scenario.worlds.map(world => ({ value: world.id, label: `${world.id} · Rule ${world.rule}` }));
    if (!worlds.some(world => world.value === worldId)) worldId = worlds[0].value;
    if (!worlds.some(world => world.value === compareId)) compareId = worlds.find(world => world.value !== worldId)?.value ?? '';
    const probes = scenario.probes.map(probe => ({ value: probe.id, label: probe.id }));
    if (!probes.some(probe => probe.value === probeId)) probeId = probes[0]?.value ?? '';
    const controls = get('trace-controls');
    const selectWorld = select('World to inspect', worlds, worldId, focusWorld);
    const selectComparison = select('Compare world', [{ value: '', label: 'Single world' }, ...worlds], compareId, value => {
      compareId = value;
      if (!operation) void simulate();
    });
    const selectProbe = select('Probe to inspect', probes, probeId, focusProbe);
    selectProbe.disabled = !probes.length;
    const controlLabel = (label: string, control: HTMLElement) => {
      const element = el('label');
      element.append(el('span', label), control);
      return element;
    };
    const inspect = button('Simulate probe', () => { void simulate(); });
    inspect.disabled = !probeId;
    controls.replaceChildren(controlLabel('World', selectWorld), controlLabel('Compare', selectComparison),
      controlLabel('Probe', selectProbe), inspect);
    get('catalogue-size').textContent = `${worlds.length} WORLDS / ${probes.length} PROBES`;
    if (!traceKey || !probes.length)
      get('traces').replaceChildren(el('p', probes.length ? 'Select worlds and simulate a probe to see their traces.'
        : 'Add a probe to inspect a trace.', 'empty'));
  }

  function drawReport() {
    const snapshot = state.snapshot;
    const current = currentReport();
    const comparison = get('comparison');
    const audit = get('audit-evidence');
    get('panel').replaceChildren();
    get('policy').replaceChildren();
    if (!snapshot) {
      comparison.replaceChildren(el('p', 'Run analysis to compare adaptive and fixed-panel costs.', 'empty'));
      audit.replaceChildren(el('p', 'Run a scenario to inspect the surviving worlds, bounds and certificate.', 'muted'));
      return;
    }

    const metrics = el('div', undefined, 'cost-grid');
    metrics.append(objectiveInfo('Adaptive', snapshot.report.adaptive, 'Minimum worst-case cost'),
      objectiveInfo('Fixed panel', snapshot.report.staticPanel, 'Minimum total cost'));
    comparison.replaceChildren(metrics);
    if (!current) comparison.prepend(el('p', 'These results apply to the previous draft. Run again to update them.', 'outdated'));

    const { report, scenario, verified } = snapshot;
    const counts = el('dl', undefined, 'audit-counts');
    for (const [label, value] of [
      ['Surviving worlds', String(report.activeWorldIds.length)], ['Predictions', String(report.stats.predictions)],
      ['Greedy adaptive', report.baselines.adaptiveCost?.toString() ?? '—'],
      ['Greedy fixed', report.baselines.staticCost?.toString() ?? '—'],
    ]) counts.append(el('dt', label), el('dd', value));
    const digest = el('details', undefined, 'audit-section');
    digest.append(el('summary', 'Scenario digest and work'), el('code', report.scenarioDigest),
      el('p', `${report.stats.adaptiveStates} adaptive states · ${report.stats.staticNodes} fixed nodes · ${report.stats.certificateBytes} certificate bytes`, 'small'));
    audit.replaceChildren(counts, el('p', certificateNote(report)), digest);
    if (report.activeWorldIds.length) {
      const survivors = el('details', undefined, 'audit-section');
      survivors.append(el('summary', 'Surviving world IDs'), el('p', report.activeWorldIds.join(', '), 'mono'));
      audit.append(survivors);
    }
    if (verified) audit.append(el('p', verified.verdict === 'valid'
      ? 'Evidence verified locally.' : `Verification ${verified.verdict}.`, verified.verdict === 'valid' ? 'resolved' : 'error'));
    const witness = report.adaptive.certificate?.kind === 'witness' ? report.adaptive.certificate : report.staticPanel.certificate;
    if (witness?.kind === 'witness' && current) audit.append(button('Compare witness worlds', () => {
      [worldId, compareId] = witness.worldIds;
      drawTraceControls();
      if (!operation) void simulate();
      get('experiment').scrollIntoView();
    }));
    if (!current) {
      get('policy').append(el('p', 'Run the current draft to replay its policy.', 'small'));
      return;
    }
    if (report.adaptive.plan) playback?.render(get('policy'));
    else get('policy').append(el('h3', 'Adaptive policy'), el('p', certificateNote(report), 'small'));
    get('panel').append(drawPanel(report, scenario, focusProbe));
  }

  function readLimits(): Limits {
    const fields = ['limit-adaptive', 'limit-fixed', 'limit-bytes'].map(id => get<HTMLInputElement>(id));
    const invalid = fields.find(input => !input.validity.valid || !Number.isInteger(input.valueAsNumber));
    if (invalid) {
      invalid.closest('details')!.open = true;
      invalid.focus();
      throw new Error('Each limit must be a whole number within its displayed range.');
    }
    return { adaptiveStates: fields[0].valueAsNumber, staticNodes: fields[1].valueAsNumber,
      certificateBytes: fields[2].valueAsNumber };
  }

  async function perform(kind: Operation, operationMessage: string, work: (ticket: number) => Promise<void>) {
    if (operation || invalidEditor || disposed) return;
    operation = kind;
    const ticket = ++serial;
    error('');
    notify(engine.initialized ? operationMessage : 'Loading .NET runtime…');
    syncStatus();
    try {
      await engine.boot();
      if (ticket !== serial || disposed) return;
      notify(operationMessage);
      await work(ticket);
    } catch (reason) {
      if (ticket === serial && !(reason instanceof Cancelled)) {
        error(reason instanceof Error ? reason.message : String(reason));
        notify('Engine operation could not finish.');
      }
    } finally {
      if (ticket === serial) {
        operation = undefined;
        syncStatus();
      }
    }
  }

  async function solve() {
    if (operation || invalidEditor || disposed) return;
    let solved = false;
    const revision = state.revision;
    const scenario = state.draft;
    let limits: Limits;
    try {
      limits = readLimits();
    } catch (reason) {
      error(reason instanceof Error ? reason.message : String(reason));
      return;
    }
    await perform('solve', `Running revision ${revision} in the .NET worker…`, async ticket => {
      const report = await engine.request('solve', { scenario, limits });
      if (ticket !== serial || disposed) return;
      if (revision !== state.revision) {
        notify('Draft changed during the solve. Run the current revision.');
        return;
      }
      dispatch({ type: 'submit', revision, scenario, report });
      playback = report.adaptive.plan ? new Playback(report.adaptive.plan, scenario, focusProbe, (id, outcome) => {
        const updated = structuredClone(state.draft);
        updated.observations.push({ probeId: id, outcome });
        apply(updated, true);
        notify(`Recorded ${id} = ${outcome}. Run analysis to apply it.`);
      }, notify) : undefined;
      const witness = report.adaptive.certificate;
      if (witness?.kind === 'witness') [worldId, compareId] = witness.worldIds;
      else if (!traceKey && report.adaptive.plan) {
        const { root, nodes } = report.adaptive.plan;
        const split = nodes.find(node => node.mask === root);
        if (split && 'probeId' in split) {
          const worlds = [...scenario.worlds].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
          const firstWorld = (mask: string) => worlds.find((_, index) =>
            (BigInt(`0x${mask}`) & (1n << BigInt(index))) !== 0n)?.id;
          probeId = split.probeId;
          worldId = firstWorld(split.zero) ?? worldId;
          compareId = firstWorld(split.one) ?? compareId;
        }
      }
      drawTraceControls();
      drawReport();
      matrixControls();
      notify(`Revision ${revision} complete · ${report.activeWorldIds.length} surviving worlds.`);
      solved = true;
    });
    if (solved) await simulate(true);
  }

  async function simulate(quiet = false) {
    const probe = state.draft.probes.find(item => item.id === probeId);
    if (!probe) return;
    const scenario = state.draft;
    const revision = state.revision;
    const primary = worldId;
    const secondary = compareId !== primary ? compareId : '';
    const key = `${revision}:${primary}:${secondary}:${probe.id}`;
    if (key === traceKey) return;
    await perform('simulate', 'Simulating probe…', async ticket => {
      const traces: Trace[] = [];
      for (const worldId of [primary, secondary].filter(Boolean))
        traces.push(await engine.request('simulate', { scenario, worldId, probeId: probe.id }));
      if (ticket !== serial || revision !== state.revision || probe.id !== probeId
          || worldId !== primary || (compareId !== primary ? compareId : '') !== secondary) return;
      traceKey = key;
      renderTraces(get('traces'), scenario, probe, traces);
      notify(quiet ? `Revision ${revision} complete · trace ready.` : `Trace ready for ${probe.id}.`);
    });
    const latestProbe = state.draft.probes.find(item => item.id === probeId)?.id;
    const latestComparison = compareId !== worldId ? compareId : '';
    const latestKey = `${state.revision}:${worldId}:${latestComparison}:${latestProbe}`;
    if (!disposed && !operation && !invalidEditor && latestProbe && latestKey !== key) void simulate(quiet);
  }

  function matrixControls() {
    const content = get('signature-content');
    content.replaceChildren();
    if (!state.draft.probes.length) {
      content.append(el('p', 'Add a probe to compute signatures.', 'small'));
      return;
    }
    const current = currentReport();
    const proof = current?.report.adaptive.certificate;
    const worldCount = proof?.kind === 'witness' ? proof.worldIds.length : state.draft.worlds.length;
    const probeCount = state.draft.probes.length;
    signatureWorldPage = Math.min(signatureWorldPage, Math.ceil(worldCount / 6) - 1);
    signatureProbePage = Math.min(signatureProbePage, Math.ceil(probeCount / 8) - 1);
    const controls = el('div', undefined, 'inline-control');
    const worlds = select('Signature world page', Array.from({ length: Math.ceil(worldCount / 6) }, (_, index) =>
      ({ value: String(index), label: `Worlds ${6 * index + 1}–${Math.min(worldCount, 6 * (index + 1))}` })),
      String(signatureWorldPage), value => { signatureWorldPage = Number(value); });
    const probes = select('Signature probe page', Array.from({ length: Math.ceil(probeCount / 8) }, (_, index) =>
      ({ value: String(index), label: `Probes ${8 * index + 1}–${Math.min(probeCount, 8 * (index + 1))}` })),
      String(signatureProbePage), value => { signatureProbePage = Number(value); });
    controls.append(worlds, probes, button('Load signature page', () => { void signatures(); }));
    content.append(el('p', `${probeCount} included probes${proof?.kind === 'witness' ? ' · showing witness worlds' : ''}`, 'small'),
      controls, el('div', undefined, 'signature-grid'));
  }

  async function signatures() {
    const scenario = state.draft;
    const revision = state.revision;
    const witness = currentReport()?.report.adaptive.certificate;
    const rows = [...scenario.worlds].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
      .filter(world => witness?.kind !== 'witness' || witness.worldIds.includes(world.id))
      .slice(signatureWorldPage * 6, signatureWorldPage * 6 + 6);
    const probes = [...scenario.probes].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
      .slice(signatureProbePage * 8, signatureProbePage * 8 + 8);
    await perform('signatures', 'Computing response signatures…', async ticket => {
      const matrix = table(['World', 'Class', ...probes.map(probe => probe.id)], 'Response signatures');
      for (const world of rows) {
        const line = matrix.body.insertRow();
        cells(line, world.id, world.classId);
        for (const probe of probes) {
          const trace = await engine.request('simulate', { scenario, worldId: world.id, probeId: probe.id });
          if (ticket !== serial || revision !== state.revision) return;
          const cell = el('span', String(trace.outcome), trace.outcome ? 'sig-one' : 'sig-zero');
          cells(line, cell);
        }
      }
      get('signature-content').querySelector('.signature-grid')?.replaceChildren(matrix.region);
      notify(`Evaluated ${rows.length} world signatures across ${probes.length} probes.`);
    });
  }

  async function verify(claimed?: unknown) {
    await perform('verify', 'Rechecking evidence with the scalar verifier…', async ticket => {
      const revision = state.revision;
      const snapshot = currentReport();
      const verified = await engine.request('verify', {
        scenario: state.draft, claimed: claimed ?? snapshot?.report, limits: readLimits(),
      });
      if (ticket !== serial || revision !== state.revision) return;
      if (claimed === undefined) {
        dispatch({ type: 'verified', revision, verified });
        drawReport();
      } else {
        get('file-result').textContent = `Imported report · ${verified.verdict}${verified.issues[0]
          ? ` · ${verified.issues[0].message}` : ''}`;
      }
      notify(verified.verdict === 'valid' ? 'Evidence verified locally.' : `Verification ${verified.verdict}.`);
    });
  }

  get<HTMLButtonElement>('import').onclick = () => scenarioFile.click();
  scenarioFile.onchange = async () => {
    const file = scenarioFile.files?.[0];
    scenarioFile.value = '';
    if (!file) return;
    try {
      const scenario = scenarioFrom(await readJson(file, maxScenarioBytes));
      if (!disposed) replace(() => apply(scenario, true, 'custom', true), 'Replace the edited draft with the imported scenario?');
    } catch (reason) {
      if (!disposed) error(reason instanceof Error ? reason.message : String(reason), true);
    }
  };
  get<HTMLButtonElement>('import-report').onclick = () => reportFile.click();
  reportFile.onchange = async () => {
    const file = reportFile.files?.[0];
    reportFile.value = '';
    if (!file) return;
    try {
      const report = await readJson(file, maxReportBytes);
      if (!report || typeof report !== 'object' || Array.isArray(report)) throw new Error('Choose a JSON solve report.');
      if (!disposed) await verify(report);
    } catch (reason) {
      if (!disposed) error(reason instanceof Error ? reason.message : String(reason), true);
    }
  };

  get<HTMLButtonElement>('reset').onclick = () => replace(() => apply(loadFixture(state.fixture), true,
    state.fixture === 'custom' ? defaultFixture : state.fixture, true, true), 'Discard the current edits and reset this scenario?');
  undoButton.onclick = () => {
    traceKey = '';
    if (!invalidEditor) dispatch({ type: 'undo' });
    invalidEditor = false;
    error('');
    drawEditor();
    drawPicker();
    drawReport();
    drawTraceControls();
    matrixControls();
    syncStatus();
    persist();
  };
  runButton.onclick = () => { void solve(); };
  cancelButton.onclick = () => {
    serial++;
    engine.cancel();
    operation = undefined;
    error('');
    notify('Cancelled. Run again to restart the worker.');
    syncStatus();
  };
  verifyButton.onclick = () => { void verify(); };
  reportButton.onclick = () => {
    const snapshot = currentReport();
    if (snapshot?.verified?.verdict === 'valid') download(`${snapshot.scenario.id}-report.json`, snapshot.report);
  };
  get<HTMLButtonElement>('export-scenario').onclick = () => download(`${state.draft.id}.json`, state.draft);
  for (const jump of main.querySelectorAll<HTMLButtonElement>('[data-jump]'))
    jump.onclick = () => get(jump.dataset.jump!).scrollIntoView({ block: 'start' });
  signature.addEventListener('toggle', () => { if (signature.open && !operation) void signatures(); });

  drawEditor();
  drawPicker();
  drawTraceControls();
  drawReport();
  matrixControls();
  syncStatus();
  if (!currentReport()) void solve();
  else {
    notify('Current report available.');
    void simulate(true);
  }
  return () => {
    disposed = true;
    serial++;
    engine.cancel();
    return state;
  };
}
