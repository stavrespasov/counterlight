import type { Bit, Scenario } from './contracts';
import { button, cells, el, field, select, table } from './dom';
import { maxScenarioBytes, parseJson, scenarioFrom } from './scenarios';

type EditScenario = (draft: Scenario, refresh: boolean) => void;

function input(value: string | number, label: string, change: (raw: string) => void) {
  const box = el('input');
  box.type = 'text';
  if (typeof value === 'number') box.inputMode = 'numeric';
  box.value = String(value);
  box.setAttribute('aria-label', label);
  box.setAttribute('aria-describedby', 'editor-error');
  box.addEventListener('change', () => change(box.value));
  return box;
}

function integer(raw: string) { return /^[0-9]+$/.test(raw) ? Number(raw) : NaN; }

function uniqueId(prefix: string, records: { id: string }[]) {
  let index = 1;
  while (records.some(record => record.id === prefix + index)) index++;
  return prefix + index;
}

function section(title: string, open = false) {
  const details = el('details', undefined, 'editor-section');
  details.open = open;
  details.append(el('summary', title));
  return details;
}

export function editor(
  region: HTMLElement,
  scenario: Scenario,
  change: EditScenario,
  issue: (message: string) => void,
  noteDraftInput: () => void,
  focusWorld: (world: string) => void,
  focusProbe: (probe: string) => void,
) {
  const opened = new Set([...region.querySelectorAll('details[open]')]
    .map(detail => detail.querySelector('summary')?.textContent));
  region.replaceChildren();
  const error = el('p', undefined, 'error');
  error.id = 'editor-error';
  error.setAttribute('role', 'alert');
  const fail = (message: string) => {
    error.textContent = message;
    issue(message);
  };

  let working = structuredClone(scenario);
  let jsonDirty = false;
  const rawIssues = new Set<number>();

  function update(mutator: (draft: Scenario) => void, refresh = false) {
    if (jsonDirty) {
      fail('Apply or discard the JSON changes before using the form.');
      return;
    }
    mutator(working);
    try {
      if (rawIssues.size) throw new Error('Correct the probe assignments before running.');
      scenario = structuredClone(scenarioFrom(working));
      error.textContent = '';
      textarea.value = JSON.stringify(scenario, null, 2);
      change(scenario, refresh);
    } catch (reason) {
      noteDraftInput();
      fail(reason instanceof Error ? reason.message : String(reason));
    }
  }

  const general = el('div', undefined, 'field-pair');
  general.append(
    field('Scenario ID', input(scenario.id, 'Scenario ID', id => update(draft => { draft.id = id; }))),
    field('Ring width', input(scenario.width, 'Ring width', raw => update(draft => {
      draft.width = integer(raw);
    }))),
  );
  const worlds = section('Worlds', opened.size === 0 || opened.has('Worlds'));
  const worldTable = table(['World', 'Class', 'Rule', 'Initial tape', 'Actions'], 'Editable worlds');
  scenario.worlds.forEach((world, index) => {
    const set = (key: 'id' | 'classId' | 'initial' | 'rule', value: string) => update(draft => {
      if (key === 'rule') draft.worlds[index].rule = integer(value);
      else draft.worlds[index][key] = value;
    }, key === 'id');
    const actions = el('div', undefined, 'row-actions');
    const inspect = button('Inspect', () => focusWorld(scenario.worlds[index].id));
    const duplicate = button('Duplicate', () => update(draft => {
      draft.worlds.push({ ...draft.worlds[index], id: uniqueId('world-', draft.worlds) });
    }, true));
    duplicate.disabled = scenario.worlds.length >= 64;
    const remove = button('Remove', () => {
      if (remove.dataset.confirm === 'yes') update(draft => { draft.worlds.splice(index, 1); }, true);
      else {
        remove.dataset.confirm = 'yes';
        remove.textContent = 'Confirm remove';
      }
    });
    remove.disabled = scenario.worlds.length <= 1;
    actions.append(inspect, duplicate, remove);
    cells(worldTable.body.insertRow(),
      input(world.id, `World ${index + 1} ID`, value => set('id', value)),
      input(world.classId, `World ${index + 1} class`, value => set('classId', value)),
      input(world.rule, `World ${index + 1} rule`, value => set('rule', value)),
      input(world.initial, `World ${index + 1} initial tape`, value => set('initial', value)), actions);
  });
  const addWorld = button('Add world', () => update(draft => {
    const id = uniqueId('world-', draft.worlds);
    draft.worlds.push({ id, classId: id, rule: 0, initial: '0'.repeat(draft.width) });
  }, true));
  addWorld.disabled = scenario.worlds.length >= 64;
  worlds.append(worldTable.region, addWorld);
  const rule = scenario.worlds[0].rule;
  const help = el('details', undefined, 'rule-key');
  help.append(el('summary', `Rule ${rule} truth table`), el('p',
    Array.from({ length: 8 }, (_, j) => `${j.toString(2).padStart(3, '0')} → ${(rule >> j) & 1}`).join(' · ')));
  worlds.append(help);

  const probes = section('Probe catalogue', opened.has('Probe catalogue'));
  const probeTable = table(['Probe', 'Assignments', 'Tick', 'Cell', 'Cost', 'Actions'], 'Editable probes');
  scenario.probes.forEach((probe, index) => {
    const set = (key: 'id' | 'tick' | 'cell' | 'cost', raw: string) => update(draft => {
      const target = draft.probes[index];
      if (key === 'id') {
        draft.observations.forEach(item => { if (item.probeId === target.id) item.probeId = raw; });
        target.id = raw;
      } else target[key] = integer(raw);
    }, key === 'id');
    const edits = input(probe.edits.map(edit => `${edit.cell}=${edit.value}`).join(', '),
      `Probe ${index + 1} assignments (cell=value)`, raw => {
        if (raw.trim() && !/^\s*\d+\s*=\s*[01](?:\s*,\s*\d+\s*=\s*[01])*\s*$/.test(raw)) {
          rawIssues.add(index);
          noteDraftInput();
          fail('Use assignments like 2=1, 3=0.');
          return;
        }
        rawIssues.delete(index);
        update(draft => {
          draft.probes[index].edits = raw.trim() ? raw.split(',').map(part => {
            const [cell, value] = part.split('=').map(token => Number(token.trim()));
            return { cell, value: value as Bit };
          }) : [];
        });
      });
    const actions = el('div', undefined, 'row-actions');
    actions.append(button('Inspect', () => focusProbe(scenario.probes[index].id)));
    const remove = button('Remove', () => {
      if (remove.dataset.confirm !== 'yes') {
        remove.dataset.confirm = 'yes';
        remove.textContent = 'Confirm remove';
        return;
      }
      update(draft => {
        const [deleted] = draft.probes.splice(index, 1);
        draft.observations = draft.observations.filter(item => item.probeId !== deleted.id);
      }, true);
    });
    actions.append(remove);
    cells(probeTable.body.insertRow(),
      input(probe.id, `Probe ${index + 1} ID`, value => set('id', value)), edits,
      input(probe.tick, `Probe ${index + 1} tick`, value => set('tick', value)),
      input(probe.cell, `Probe ${index + 1} read cell`, value => set('cell', value)),
      input(probe.cost, `Probe ${index + 1} cost`, value => set('cost', value)), actions);
  });
  const addProbe = button('Add probe', () => update(draft => {
    draft.probes.push({ id: uniqueId('probe-', draft.probes), edits: [], tick: 1, cell: 0, cost: 1 });
  }, true));
  addProbe.disabled = scenario.probes.length >= 128;
  probes.append(el('p', 'Assignments use cell=value. Reads are indexed from cell 0.', 'small'), probeTable.region, addProbe);

  const observations = section('Observations', opened.has('Observations'));
  scenario.observations.forEach(({ probeId, outcome }) => {
    const row = el('div', undefined, 'inline-control');
    row.append(el('span', `${probeId} = ${outcome}`), button('Remove', () => update(draft => {
      draft.observations = draft.observations.filter(item => item.probeId !== probeId);
    }, true)));
    observations.append(row);
  });
  const observed = new Set(scenario.observations.map(item => item.probeId));
  const available = scenario.probes.filter(probe => !observed.has(probe.id));
  if (available.length) {
    const row = el('div', undefined, 'inline-control');
    const probe = select('Observed probe', available.map(p => ({ value: p.id, label: p.id })), available[0].id, () => {});
    const outcome = select('Observed outcome', [{ value: '0', label: '0' }, { value: '1', label: '1' }], '0', () => {});
    row.append(probe, outcome, button('Add observation', () => update(draft => {
      draft.observations.push({ probeId: probe.value, outcome: Number(outcome.value) as Bit });
    }, true)));
    observations.append(row);
  } else observations.append(el('p', 'Add a probe to enter an observation.', 'small'));

  const json = section('Scenario JSON', opened.has('Scenario JSON'));
  const textarea = el('textarea');
  textarea.setAttribute('aria-label', 'Scenario JSON');
  textarea.setAttribute('aria-describedby', error.id);
  textarea.rows = 13;
  textarea.spellcheck = false;
  textarea.value = JSON.stringify(scenario, null, 2);
  textarea.addEventListener('input', () => {
    jsonDirty = true;
    noteDraftInput();
    fail('Apply the JSON changes before running the scenario.');
  });
  json.append(textarea, button('Apply JSON', () => {
    try {
      if (new TextEncoder().encode(textarea.value).length > maxScenarioBytes)
        throw new Error('Scenario exceeds 1 MiB.');
      change(scenarioFrom(parseJson(textarea.value)), true);
    } catch (reason) {
      fail(reason instanceof Error ? reason.message : String(reason));
    }
  }), button('Discard draft edits', () => {
    jsonDirty = false;
    working = structuredClone(scenario);
    change(scenario, true);
  }));
  region.append(error, general, worlds, probes, observations, json);
}
