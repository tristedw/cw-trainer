import { saveSettings, settings } from '../app';
import { setVolume } from '../audio/context';
import { LIMITS } from '../settings';
import { icon, type IconName } from './icons';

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
  /** Takes the whole screen, no menu */
  full?: boolean;
  leave?: () => void;
}

/** How a character reads on a label, BT instead of <BT>. */
export const label = (char: string) => char.replace(/[<>]/g, '');

export const go = (hash: string) => () => (location.hash = hash);

export const button = (text: string, onclick: () => void, kind = '', name?: IconName) =>
  h('button', { type: 'button', class: kind || false, onclick }, name ? icon(name) : '', text);
export const iconButton = (name: IconName, title: string, onclick: () => void) =>
  h('button', { type: 'button', class: 'small', 'aria-label': title, title, onclick }, icon(name));

/** Dits and dahs. */
export function marks(code: string): HTMLElement {
  return h('span', { class: 'marks', role: 'img', 'aria-label': [...code].map((c) => (c === '.' ? 'dit' : 'dah')).join(' ') },
    ...[...code].map((c) => h('i', { class: c === '.' ? 'dit' : 'dah' })));
}

export function slider(name: string, value: number, [min, max]: readonly [number, number], unit: string | ((v: number) => string), oninput: (v: number) => void, step = 1, onchange?: () => void): HTMLElement {
  const id = `s-${name.toLowerCase().replace(/\W+/g, '-')}`;
  const say = (v: number) => (typeof unit === 'string' ? `${v} ${unit}` : unit(v));
  const out = h('output', { for: id }, say(value));
  const input = h('input', { id, type: 'range', min, max, step, value, onchange });
  input.value = String(value);
  input.addEventListener('input', () => {
    out.textContent = say(Number(input.value));
    oninput(Number(input.value));
  });
  return h('div', { class: 'dial' }, h('label', { for: id }, name), out, input);
}

export const volumeDial = (onchange?: () => void) =>
  slider('Volume', settings.volume, LIMITS.volume, '%', (v) => {
    settings.volume = v;
    setVolume(v);
    saveSettings();
  }, 1, onchange);
