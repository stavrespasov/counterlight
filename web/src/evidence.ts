import type { AdaptivePlan, Bit, Node, Objective, Probe, Report, Scenario } from './contracts';
import { button, cells, el, table } from './dom';

const statusText = {
  optimal: 'Optimal under this model',
  impossible: 'Impossible under these probes',
  inconsistent: 'No world fits the observations',
  notNeeded: 'Class already resolved',
  bounded: 'Bounded search',
};

const reasons = {
  stateLimit: 'Adaptive state limit reached',
  nodeLimit: 'Fixed search node limit reached',
  certificateLimit: 'Certificate limit reached',
  verificationLimit: 'Verification limit reached',
};

export function objectiveInfo<P>(title: string, objective: Objective<P>, subtitle: string) {
  const box = el('article', undefined, 'cost-card');
  box.dataset.status = objective.status;
  const value = objective.lowerBound === null ? '—' :
    objective.upperBound === objective.lowerBound ? String(objective.lowerBound) :
    objective.upperBound === null ? `≥ ${objective.lowerBound}` : `${objective.lowerBound}–${objective.upperBound}`;
  box.append(el('h3', title), el('strong', value, 'metric'),
    el('p', subtitle, 'cost-caption'), el('div', statusText[objective.status], 'status-tag'));
  if (objective.reason) box.append(el('p', reasons[objective.reason], 'small'));
  return box;
}

export function certificateNote(report: Report) {
  const evidence = report.adaptive.certificate ?? report.staticPanel.certificate;
  if (evidence?.kind === 'witness')
    return `${evidence.worldIds.join(' and ')} match on every included probe and have different target classes.`;
  if (report.adaptive.status === 'inconsistent')
    return 'None of the listed worlds returns all the outcomes entered in Observations.';
  if (report.adaptive.status === 'notNeeded')
    return 'The surviving worlds share a target class. The class can be identified without a new probe.';
  return 'The adaptive proof checks every strict split of each reachable survivor set. The fixed proof rules out every cheaper panel.';
}

export function drawPanel(report: Report, scenario: Scenario, focusProbe: (id: string) => void) {
  const element = el('section', undefined, 'fixed-panel');
  element.append(el('h3', 'Fixed panel'));
  const picked = report.staticPanel.plan?.probeIds;
  if (!picked) {
    element.append(el('p', statusText[report.staticPanel.status], 'muted'));
    return element;
  }
  const plan = table(['Probe', 'Read', 'Cost'], 'Selected fixed probes');
  for (const id of picked) {
    const probe = scenario.probes.find(item => item.id === id);
    if (!probe) continue;
    cells(plan.body.insertRow(), button(id, () => focusProbe(id), 'text-button'),
      `t${probe.tick} / x${probe.cell}`, String(probe.cost));
  }
  element.append(plan.region);
  const proof = report.staticPanel.certificate?.kind;
  if (proof) element.append(el('p', proof === 'staticEnumerated'
    ? 'All cheaper subsets were checked.' : 'The branch certificate excludes every cheaper panel.', 'small'));
  return element;
}

type Step = { node: Node; outcome?: Bit };

export class Playback {
  private path: Step[] = [];
  private index: Map<string, Node>;
  private lastAnnounced?: string;

  constructor(
    private plan: AdaptivePlan,
    private scenario: Scenario,
    private inspect: (id: string) => void,
    private observe: (probe: string, outcome: Bit) => void,
    private announce: (message: string) => void,
  ) {
    this.index = new Map(this.plan.nodes.map(node => [node.mask, node]));
    this.reset();
  }

  private reset() {
    const node = this.index.get(this.plan.root);
    this.path = node ? [{ node }] : [];
  }

  render(region: HTMLElement) {
    region.replaceChildren(el('h3', 'Adaptive policy'));
    const selected = this.path.at(-1)?.node;
    if (!selected) return;

    const history = el('ol', undefined, 'decision-path');
    for (const step of this.path) {
      const line = el('li');
      const survivors = this.surviving(step.node.mask);
      const description = `${survivors.worlds} worlds · ${survivors.classes} classes`;
      const label = 'classId' in step.node ? `Class ${step.node.classId}`
        : step.outcome === undefined ? step.node.probeId : `${step.node.probeId} → ${step.outcome}`;
      line.append(el('strong', label), el('span', description, 'small'));
      history.append(line);
    }
    region.append(history);

    const reset = button('Reset branch', () => {
      this.reset();
      this.render(region);
    });
    reset.disabled = this.path.length <= 1;
    const actions = el('div', undefined, 'inline-control branches');
    if ('probeId' in selected) {
      const probe = this.scenario.probes.find(p => p.id === selected.probeId);
      region.append(el('p', `Run ${selected.probeId} · cost ${probe?.cost ?? '—'}. Choose an observed outcome to replay the next step.`, 'small'));
      for (const bit of [0, 1] as const) {
        const target = this.index.get(bit === 0 ? selected.zero : selected.one);
        const choice = button(`Outcome ${bit}`, () => {
          if (!target) return;
          const previous = this.path.at(-1)!;
          previous.outcome = bit;
          this.path.push({ node: target });
          this.inspect('probeId' in target ? target.probeId : selected.probeId);
          const remaining = this.surviving(target.mask);
          this.lastAnnounced = `Outcome ${bit}. ${remaining.worlds} worlds remain.`;
          this.render(region);
          region.querySelector<HTMLButtonElement>('.branches button:not(:disabled)')?.focus();
          this.announce(this.lastAnnounced);
        }, bit === 0 ? 'branch-zero' : 'branch-one');
        choice.disabled = !target;
        actions.append(choice);
      }
      actions.append(button('Inspect probe', () => this.inspect(selected.probeId)));
    } else {
      region.append(el('p', `The surviving worlds agree on class ${selected.classId}.`, 'resolved'));
    }
    const previous = this.path.at(-2);
    if (previous?.outcome !== undefined && 'probeId' in previous.node) {
      const id = previous.node.probeId;
      const bit = previous.outcome;
      const apply = button('Apply last outcome', () => this.observe(id, bit));
      apply.disabled = this.scenario.observations.some(observation => observation.probeId === id);
      actions.append(apply);
    }
    actions.append(reset);
    region.append(actions);
  }

  private surviving(mask: string) {
    const bits = BigInt(`0x${mask}`);
    const match = [...this.scenario.worlds].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
      .filter((_, index) => (bits & (1n << BigInt(index))) !== 0n);
    return { worlds: match.length, classes: new Set(match.map(world => world.classId)).size };
  }
}

export function probeDetail(probe: Probe) {
  const parts = [`Tick ${probe.tick}`, `cell ${probe.cell}`, `cost ${probe.cost}`];
  return parts.join(' · ');
}
