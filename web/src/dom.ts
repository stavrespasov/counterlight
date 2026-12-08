export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, text?: string, className?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function button(text: string, action: () => void, className?: string) {
  const element = el('button', text, className);
  element.type = 'button';
  element.addEventListener('click', action);
  return element;
}

export function download(name: string, value: unknown) {
  const data = new Blob([JSON.stringify(value, null, 2) + '\n'], { type: 'application/json' });
  const url = URL.createObjectURL(data);
  const a = el('a');
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 3000);
}

export function select(
  name: string, choices: { value: string; label: string }[], current: string,
  change: (value: string) => void,
) {
  const control = el('select');
  control.setAttribute('aria-label', name);
  for (const { value, label } of choices) {
    const option = el('option', label);
    option.value = value;
    control.append(option);
  }
  control.value = current;
  control.addEventListener('change', () => change(control.value));
  return control;
}

export function field(label: string, control: HTMLElement, className?: string) {
  const wrapper = el('label', undefined, className);
  wrapper.append(el('span', label), control);
  return wrapper;
}

export function table(headings: string[], label: string) {
  const region = el('div', undefined, 'table-scroll');
  region.tabIndex = 0;
  region.setAttribute('role', 'region');
  region.setAttribute('aria-label', label);
  const element = el('table');
  const row = element.createTHead().insertRow();
  for (const heading of headings) {
    const cell = el('th', heading);
    cell.scope = 'col';
    row.append(cell);
  }
  const body = element.createTBody();
  region.append(element);
  return { region, body };
}

export function cells(row: HTMLTableRowElement, ...columns: (Node | string)[]) {
  for (const content of columns) row.insertCell().append(content);
}
