type Child = Node | string | false | null | undefined;
type Props = Record<string, unknown>;

/** Makes an element. Props starting with "on" are listeners, the rest are attributes. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === false || value === undefined || value === null) continue;
    if (name.startsWith('on')) el.addEventListener(name.slice(2), value as EventListener);
    else el.setAttribute(name, value === true ? '' : String(value));
  }
  el.append(...children.filter((c): c is Node | string => c !== false && c !== null && c !== undefined));
  return el;
}

/** A page. Returns what to show and how to clean up after it. */
export interface View {
  el: HTMLElement;
  title: string;
  leave?: () => void;
}

/** How a character reads on a label, BT instead of <BT>. */
export const label = (char: string) => char.replace(/[<>]/g, '');

/** Dits and dahs as a small ink line. */
export function marks(code: string): HTMLElement {
  return h('span', { class: 'marks', role: 'img', 'aria-label': [...code].map((c) => (c === '.' ? 'dit' : 'dah')).join(' ') },
    ...[...code].map((c) => h('i', { class: c === '.' ? 'dit' : 'dah' })));
}

export function slider(name: string, value: number, [min, max]: readonly [number, number], unit: string, onchange: (v: number) => void, step = 1): HTMLElement {
  const id = `s-${name.toLowerCase().replace(/\W+/g, '-')}`;
  const out = h('output', { for: id }, `${value} ${unit}`);
  const input = h('input', { id, type: 'range', min, max, step, value });
  input.value = String(value);
  input.addEventListener('input', () => {
    out.textContent = `${input.value} ${unit}`;
    onchange(Number(input.value));
  });
  return h('div', { class: 'dial' }, h('label', { for: id }, name), out, input);
}
