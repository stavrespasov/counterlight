import type { Probe, Scenario, Trace } from './contracts';
import { button, cells, el, field, select, table } from './dom';

export function renderTraces(region: HTMLElement, scenario: Scenario, probe: Probe, traces: Trace[]) {
  region.replaceChildren();
  const assignment = probe.edits.length ? probe.edits.map(edit => `${edit.cell}←${edit.value}`).join(', ') : 'None';
  const legend = el('div', undefined, 'stage-legend');
  legend.append(el('span', `Assignments · ${assignment}`), el('span', `Read · cell ${probe.cell}, tick ${probe.tick}`),
    el('span', `Cost · ${probe.cost}`));
  region.append(legend);
  let tick = probe.tick;
  let inspected = probe.cell;
  let playing = false;
  let timer: number | undefined;
  const controls = el('div', undefined, 'timeline-controls');
  const range = el('input');
  range.type = 'range';
  range.min = '0';
  range.max = String(probe.tick);
  range.setAttribute('aria-label', 'Timeline tick');
  range.value = String(tick);
  const position = el('output', `Tick ${tick} / ${probe.tick}`);
  const tracesRegion = el('div', undefined, 'trace-grid');
  const back = button('Previous tick', () => step(-1));
  const next = button('Next tick', () => step(1));
  const play = button('Play ticks', () => {
    if (playing) return pause();
    if (tick >= probe.tick) tick = 0;
    playing = true;
    play.textContent = 'Pause ticks';
    draw();
    timer = window.setInterval(() => {
      if (!region.isConnected || !controls.isConnected || tick >= probe.tick) return pause();
      step(1);
    }, 250);
  });
  const inspectedCell = select('Inspect cell', Array.from({ length: scenario.width }, (_, cell) =>
    ({ value: String(cell), label: String(cell) })), String(inspected), value => {
    inspected = Number(value);
    draw();
  });
  range.addEventListener('input', () => {
    pause();
    tick = Number(range.value);
    draw();
  });
  controls.append(back, next, play, range, position, field('Inspect cell', inspectedCell));
  region.append(tracesRegion, controls, el('p', 'Solid cells are 1. Outlined cells are 0. Both edges wrap.', 'small'));
  draw();

  function step(delta: number) {
    tick = Math.max(0, Math.min(probe.tick, tick + delta));
    draw();
  }

  function pause() {
    window.clearInterval(timer);
    playing = false;
    play.textContent = 'Play ticks';
  }

  function draw() {
    back.disabled = tick === 0;
    next.disabled = tick >= probe.tick;
    play.disabled = probe.tick === 0;
    range.value = String(tick);
    position.value = `Tick ${tick} / ${probe.tick}`;
    tracesRegion.replaceChildren();
    for (const trace of traces) {
      const world = scenario.worlds.find(candidate => candidate.id === trace.worldId);
      if (!world) continue;
      const plate = el('article', undefined, 'trace-plate');
      const heading = el('h3');
      heading.append(el('span', `${world.id} · Rule ${world.rule}`),
        el('span', `Read ${trace.outcome}`, 'read-value'));
      plate.append(heading);
      const headings = ['Tick', ...Array.from(world.initial, (_, cell) => String(cell))];
      const grid = table(headings, `Space-time lattice for ${world.id}`);
      grid.region.classList.add('lattice');
      appendRow('Reset', world.initial, -1);
      const start = Math.max(0, tick - 3);
      if (start > 0) {
        const skipped = grid.body.insertRow().insertCell();
        skipped.colSpan = headings.length;
        skipped.textContent = `${start} earlier ticks`;
      }
      trace.rows.slice(start, Math.max(Math.min(trace.rows.length, start + 5), tick + 1)).forEach((row, i) => {
        appendRow(String(start + i), row, start + i);
      });
      const row = trace.rows[tick];
      const previous = tick > 0 ? trace.rows[tick - 1] : '';
      const window = previous ? previous[(inspected - 1 + scenario.width) % scenario.width] +
        previous[inspected] + previous[(inspected + 1) % scenario.width] : '';
      const description = tick === 0 ? 'After assignments' : `Neighbourhood ${window}`;
      const detail = `Tick ${tick} · cell ${inspected} = ${row[inspected]} · ${description}`;
      plate.append(grid.region, el('p', detail, 'small trace-detail'));
      tracesRegion.append(plate);

      function appendRow(label: string, tape: string, t: number) {
        const row = grid.body.insertRow();
        const header = el('th', label);
        header.scope = 'row';
        row.append(header);
        if (t === tick) row.classList.add('selected-tick');
        Array.from(tape).forEach((value, cell) => {
          const bit = el('span', value, value === '1' ? 'lit' : 'unlit');
          const assigned = t === 0 && probe.edits.some(edit => edit.cell === cell);
          const read = t === probe.tick && cell === probe.cell;
          if (assigned) bit.classList.add('assigned');
          if (read) bit.classList.add('sampled');
          if (t === tick && cell === inspected) bit.classList.add('inspected');
          bit.setAttribute('aria-label', `Cell ${cell}, value ${value}${assigned ? ', assigned' : ''}${read ? ', sensor' : ''}`);
          cells(row, bit);
        });
      }
    }
  }
}
