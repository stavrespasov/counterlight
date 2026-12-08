import type { Scenario } from './contracts';
import adaptive from '../../fixtures/adaptive-gap.json';
import blind0 from '../../fixtures/blindspot-k0.json';
import blind1 from '../../fixtures/blindspot-k1.json';
import blind2 from '../../fixtures/blindspot-k2.json';
import blind3 from '../../fixtures/blindspot-k3.json';
import hidden from '../../fixtures/hidden-start.json';
import weighted from '../../fixtures/weighted-multitick.json';

const fixtures = [[adaptive, 'Switchboard'], [blind2, 'Blind Fringe'],
  [hidden, 'Hidden start'], [weighted, 'Weighted probes']] as const;

export const choices = fixtures.map(([fixture, label]) => ({ value: fixture.id, label }));
export const defaultFixture = adaptive.id;
export const blindFixture = blind2.id;
export const maxScenarioBytes = 1_048_576;
export const maxReportBytes = 3 * maxScenarioBytes;
export const blindScenario = (level: number) => structuredClone([blind0, blind1, blind2, blind3][level]) as Scenario;
export const fixtureName = (id: string) => choices.find(choice => choice.value === id)?.label;
export const loadFixture = (id: string) => structuredClone(fixtures.find(([fixture]) => fixture.id === id)?.[0]
  ?? adaptive) as Scenario;

export async function readJson(file: File, cap: number) {
  if (file.size > cap) throw new Error(`The file exceeds ${cap >> 20} MiB.`);
  return parseJson(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer()));
}

export function parseJson(source: string): unknown {
  if (new TextEncoder().encode(source).length > maxReportBytes) throw new Error('JSON exceeds 3 MiB.');
  const result: unknown = JSON.parse(source);
  const stack: (Set<string> | null)[] = [];
  const tokens = /"(?:\\[\s\S]|[^"\\])*"\s*:?|[{}\[\]]|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  for (const [part] of source.matchAll(tokens)) {
    if (part === '{') stack.push(new Set());
    else if (part === '[') stack.push(null);
    else if (part === '}' || part === ']') stack.pop();
    else if (part.endsWith(':')) {
      const current = stack.at(-1);
      const key = JSON.parse(part.slice(0, -1)) as string;
      if (current?.has(key)) throw new Error(`Duplicate JSON key “${key}”.`);
      current?.add(key);
    } else if (part[0] !== '"' && /[.eE]/.test(part)) {
      throw new Error('All numeric fields must use integer literals.');
    }
    if (stack.length > 24) throw new Error('JSON exceeds the nesting limit.');
  }
  return result;
}

export function scenarioFrom(value: unknown): Scenario {
  const object = (entry: unknown, keys: string[], path: string): Record<string, unknown> => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) ||
        Object.keys(entry).length !== keys.length || keys.some(key => !Object.hasOwn(entry, key)))
      throw new Error(`${path || '/'} must contain exactly ${keys.join(', ')}.`);
    return entry as Record<string, unknown>;
  };
  const id = (entry: unknown, path: string) => {
    if (typeof entry !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/.test(entry))
      throw new Error(`${path} requires an ID of 1–48 letters, digits, underscores or dashes.`);
    return entry;
  };
  const integer = (entry: unknown, min: number, max: number, path: string) => {
    if (typeof entry !== 'number' || !Number.isInteger(entry) || entry < min || entry > max)
      throw new Error(`${path} must be an integer from ${min} to ${max}.`);
    return entry;
  };
  const array = (entry: unknown, min: number, max: number, path: string): unknown[] => {
    if (!Array.isArray(entry) || entry.length < min || entry.length > max)
      throw new Error(`${path} requires ${min}–${max} entries.`);
    return entry;
  };
  const unique = <T>(used: Set<T>, item: T, path: string) => {
    if (used.has(item)) throw new Error(`${path} must be unique.`);
    used.add(item);
    return item;
  };

  const input = object(value, ['schemaVersion', 'id', 'width', 'worlds', 'probes', 'observations'], '');
  integer(input.schemaVersion, 1, 1, '/schemaVersion');
  id(input.id, '/id');
  const width = integer(input.width, 3, 64, '/width');
  const worldIds = new Set<string>();
  array(input.worlds, 1, 64, '/worlds').forEach((value, i) => {
    const path = `/worlds/${i}`;
    const world = object(value, ['id', 'classId', 'rule', 'initial'], path);
    unique(worldIds, id(world.id, path + '/id'), path + '/id');
    id(world.classId, path + '/classId');
    integer(world.rule, 0, 255, path + '/rule');
    if (typeof world.initial !== 'string' || world.initial.length !== width || /[^01]/.test(world.initial))
      throw new Error(`${path}/initial must contain exactly ${width} binary cells.`);
  });
  const probeIds = new Set<string>();
  array(input.probes, 0, 128, '/probes').forEach((value, i) => {
    const path = `/probes/${i}`;
    const probe = object(value, ['id', 'edits', 'tick', 'cell', 'cost'], path);
    unique(probeIds, id(probe.id, path + '/id'), path + '/id');
    integer(probe.tick, 0, 64, path + '/tick');
    integer(probe.cell, 0, width - 1, path + '/cell');
    integer(probe.cost, 1, 1000, path + '/cost');
    const visited = new Set<number>();
    array(probe.edits, 0, width, path + '/edits').forEach((value, j) => {
      const editPath = `${path}/edits/${j}`;
      const edit = object(value, ['cell', 'value'], editPath);
      unique(visited, integer(edit.cell, 0, width - 1, editPath + '/cell'), editPath + '/cell');
      integer(edit.value, 0, 1, editPath + '/value');
    });
  });
  const observed = new Set<string>();
  array(input.observations, 0, 128, '/observations').forEach((value, i) => {
    const path = `/observations/${i}`;
    const observation = object(value, ['probeId', 'outcome'], path);
    const probe = unique(observed, id(observation.probeId, path + '/probeId'), path + '/probeId');
    if (!probeIds.has(probe)) throw new Error(`${path}/probeId requires a listed probe.`);
    integer(observation.outcome, 0, 1, path + '/outcome');
  });
  return value as Scenario;
}
