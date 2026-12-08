import { el } from './dom';
import { blindFixture, defaultFixture } from './scenarios';

export function landing(main: HTMLElement) {
  main.innerHTML = `
    <section class="hero wrap" aria-labelledby="headline">
      <div class="hero-copy">
        <p class="eyebrow"><span class="signal" aria-hidden="true"></span> EXPERIMENT DESIGN LAB</p>
        <h1 id="headline">Find the experiment that tells two worlds apart.</h1>
        <p class="hero-lead">Choose what to change and where to measure. Counterlight calculates the cheapest way to tell which rule you’re observing.</p>
        <div class="hero-actions">
          <a class="button primary" href="#/lab?fixture=${defaultFixture}">Run the 2-vs-3 experiment <span aria-hidden="true" class="arrow-diagonal"></span></a>
          <a class="button" href="#/lab?fixture=${blindFixture}">Inspect an impossible case</a>
        </div>
      </div>
      <figure class="specimen" aria-labelledby="specimen-caption">
        <figcaption class="instrument-bar" id="specimen-caption"><span>SPACE–TIME LATTICE</span><span>ILLUSTRATION</span></figcaption>
        <div class="specimen-stage">
          <div class="specimen-tapes" aria-hidden="true"></div>
          <p>Two rules can produce identical measurements until you change the starting pattern.</p>
        </div>
        <div class="instrument-bar specimen-key"><span><i class="mark edit-mark" aria-hidden="true"></i> Assign cells</span><span><i class="mark read-mark" aria-hidden="true"></i> Read a cell</span></div>
      </figure>
    </section>
    <section class="principles wrap" aria-label="What Counterlight compares">
      <article><span aria-hidden="true" class="feature-mark">⑂</span><h2>Adaptive policy</h2><p>Choose the next probe after each result. Minimize the cost of the longest branch.</p></article>
      <article><span aria-hidden="true" class="feature-mark">▦</span><h2>Fixed panel</h2><p>Pick every probe up front. Cover each pair of worlds from different classes.</p></article>
      <article><span aria-hidden="true" class="feature-mark">◎</span><h2>Indistinguishable worlds</h2><p>Inspect a pair that gives the same answer to every probe in the catalogue.</p></article>
    </section>
    <div class="landing-foot wrap"><p>The lab runs on this device. You can export your scenario and its evidence.</p><a href="#/methods">Read the methods <span aria-hidden="true" class="arrow-diagonal"></span></a></div>`;

  const illustration = [
    ['00101101000', '01011110100', '11010001110', '10001011001', '01010101110'],
    ['00101101000', '01011110100', '11010101110', '10011101001', '01110100110'],
  ];
  const plate = main.querySelector('.specimen-tapes')!;
  for (const [index, rows] of illustration.entries()) {
    const trace = el('div', undefined, 'specimen-trace');
    const label = el('div', undefined, 'specimen-label');
    label.append(el('span', index === 0 ? 'WORLD A' : 'WORLD B'), el('span', 'SPACE →'));
    const lattice = el('div', undefined, 'specimen-grid');
    rows.forEach((row, y) => {
      lattice.append(el('span', `t${y}`, 'row-label'));
      Array.from(row).forEach((value, x) => {
        const cell = el('span', undefined, value === '1' ? 'lit' : 'unlit');
        if (y === 0 && x >= 4 && x <= 6) cell.classList.add('assigned');
        if (y === 2 && x === 5) cell.classList.add('sampled');
        lattice.append(cell);
      });
    });
    trace.append(label, lattice);
    plate.append(trace);
  }
}

export function methods(main: HTMLElement, section: string | null) {
  main.innerHTML = `
    <div class="methods wrap">
      <header class="methods-head"><p class="eyebrow">METHODS</p><h1>What can you know for sure?</h1>
      <p>Given a finite list of worlds and a catalogue of tests, ask which class the observed world belongs to.</p></header>
      <div class="methods-grid">
        <nav class="section-nav" aria-label="Methods sections">
          <a href="#/methods?at=worlds">Worlds and probes</a><a href="#/methods?at=objectives">Objectives</a>
          <a href="#/methods?at=proofs">Checking results</a><a href="#/methods?at=limits">Limits</a>
        </nav>
        <div class="method-copy">
          <section id="worlds"><h2>Worlds and probes</h2>
            <p>A world holds one rule, one fixed initial tape and one target class. Several worlds can share a class. A probe resets the tape, applies its listed assignments at tick zero, advances the rule and reads one cell. The left and right ends of the tape are neighbours.</p>
            <p>For each tick, the rule reads a cell’s left, centre and right neighbours from the previous tape. The neighbourhood indexes a bit in the rule’s 8-bit truth table. Each probe costs the positive integer assigned in the scenario.</p>
          </section>
          <section id="objectives"><h2>Two cost objectives</h2>
            <p>For the adaptive cost, try each probe that splits the surviving worlds. Add its cost to the larger of the two remaining branch costs. Choose the smallest total. A set of worlds already agreeing on their class has cost zero.</p>
            <p>For a fixed panel, select probes that jointly separate every pair of worlds from different classes. Minimize the sum of their costs. The greedy baselines choose probes by the number of cross-class pairs they separate per unit of cost.</p>
          </section>
          <section id="proofs"><h2>Checking the evidence</h2>
            <p>A Bellman table establishes the adaptive cost for the reachable survivor sets. For a fixed panel, the verifier enumerates smaller subsets or checks a branch proof. The checker recomputes predictions using a per-cell simulation.</p>
            <p>Two differently labelled worlds with identical full signatures prove impossibility for this catalogue. A bounded result carries only the guarantees in its reported interval. The scenario digest ties exported evidence to the exact input.</p>
          </section>
          <section id="limits"><h2>Scope and limits</h2>
            <p>The lab assumes deterministic rules, fixed reset states and exact binary outcomes. If your observations conflict, no listed world fits all of them. Unlisted rules, noisy measurements and uncontrolled reset states are outside the model.</p>
            <p>Exact search can be exponential. The engine can represent up to 64 worlds and 128 probes and stops when the work or certificate budget is reached. The supplied examples illustrate specific settings. The adaptive advantage can disappear when you change the catalogue.</p>
          </section>
        </div>
      </div>
    </div>`;
  if (section && ['worlds', 'objectives', 'proofs', 'limits'].includes(section)) {
    requestAnimationFrame(() => document.getElementById(section)?.scrollIntoView());
  }
}
