import { encode } from '../core/morse';
import { h, label, marks } from './dom';
import { icon } from './icons';

const ROWS = ['1234567890', 'QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
const TYPED: Record<string, string> = { '=': '<BT>', '+': '<AR>' };

interface Options {
  onPress: (char: string) => void;
  onBack?: () => void;
  onDone?: () => void;
  /** Enter, when there is nothing to hand in */
  onEnter?: () => void;
}

/** Keys for answering with. A few big ones, or a keyboard once there are many.
 * The real keyboard works too. */
export function board(chars: string[], { onPress, onBack, onDone, onEnter }: Options) {
  const caps = new Map(chars.map((c) => [c, h('button', { type: 'button', class: 'cap', onclick: () => onPress(c) }, h('i', { class: 'fill' }), h('b', {}, label(c)))]));
  const many = chars.length > 12;
  const extra = chars.filter((c) => !ROWS.join('').includes(c));
  const rows = many ? [...ROWS.map((r) => [...r].filter((c) => caps.has(c))), extra] : [chars];
  const el = h('div', { class: `board${many ? ' many' : ''}` }, ...rows.filter((r) => r.length).map((r) => h('div', {}, ...r.map((c) => caps.get(c)!))));
  if (onBack) {
    el.lastElementChild!.append(h('button', { type: 'button', class: 'cap wide', 'aria-label': 'Delete', onclick: onBack }, icon('back')));
    if (onDone) el.lastElementChild!.append(h('button', { type: 'button', class: 'cap wide go', 'aria-label': 'Check it', onclick: onDone }, icon('check')));
  }

  const type = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof HTMLInputElement)) return;
    if (e.key === 'Enter') {
      // someone tabbing between the buttons needs Enter to press them
      if (e.target instanceof HTMLElement && e.target.matches('button:focus-visible, summary')) return;
      e.preventDefault();
      (onDone ?? onEnter)?.();
    } else if (e.key === 'Backspace' && onBack) onBack();
    else {
      const c = TYPED[e.key] ?? e.key.toUpperCase();
      if (caps.has(c)) {
        e.preventDefault();
        onPress(c);
      }
    }
  };
  window.addEventListener('keydown', type);

  return {
    el,
    fill: (c: string, part: number) => caps.get(c)?.style.setProperty('--level', String(part)),
    /** Puts a key in a state, or clears them all with nothing. */
    set(state?: 'right' | 'wrong' | 'show', c?: string) {
      if (!state || !c) {
        caps.forEach((k) => (k.classList.remove('right', 'wrong', 'show'), k.querySelector('.marks')?.remove()));
        return;
      }
      const k = caps.get(c);
      k?.classList.add(state);
      // a wrong pick shows its own code, next to the right one on the display
      if (state === 'wrong' && k && !k.querySelector('.marks')) k.append(marks(encode(c).words[0][0].code));
    },
    only: (shown: string[]) => caps.forEach((k, c) => (k.hidden = !shown.includes(c))),
    close: () => window.removeEventListener('keydown', type),
  };
}
