import { lab } from './lab';
import { landing, methods } from './pages';
import type { State } from './state';
import './style.css';

const main = document.querySelector<HTMLElement>('main')!;
let closeLab: (() => State) | undefined;
let retained: State | undefined;
let first = true;

function route() {
  const [path, query] = location.hash.slice(1).split('?', 2);
  if (closeLab) retained = closeLab();
  closeLab = undefined;
  const params = new URLSearchParams(query);
  if (path === '/lab') closeLab = lab(main, params.get('fixture'), retained);
  else if (path === '/methods') methods(main, params.get('at'));
  else landing(main);
  document.title = `Counterlight — ${path === '/lab' ? 'Experiment lab' : path === '/methods' ? 'Methods' : 'Experiment design'}`;
  for (const a of document.querySelectorAll('.masthead a')) {
    if (a.getAttribute('href') === `#${path || '/'}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  if (!first && !params.get('at')) {
    window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
  }
  first = false;
}

document.querySelector('.skip')?.addEventListener('click', event => {
  event.preventDefault();
  main.focus();
});
window.addEventListener('hashchange', route);
route();
