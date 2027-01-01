import { settings } from '../app';
import { Sidetone } from '../audio/sidetone';
import { readCode, standing } from '../core/key';
import { h } from './dom';

export interface Keyed {
  text: string;
  code: string;
}

interface Options {
  /** A finished letter, or the first wrong dit or dah when it's known what should come. */
  onChar: (c: Keyed) => void;
  onSpace?: () => void;
  /** The codes that would be right just now. None at all means the key is off for a moment. */
  wanted?: () => string[];
  /** Called on every press with what is down so far */
  live?: (code: string) => void;
  onDown?: () => void;
}

const SIDES = [
  { side: 'dit', mark: '.', arrow: 'ArrowLeft', codes: ['KeyZ', 'Period'], cap: '\u2190' },
  { side: 'dah', mark: '-', arrow: 'ArrowRight', codes: ['KeyX', 'Minus'], cap: '\u2192' },
] as const;
/** Free sending has nothing to compare with, so a short rest ends the letter. */
const REST = 650;
const WORD = 1700;
/** After a slip the rest of that letter is usually on its way already. */
const SETTLE = 350;

/** A dit key and a dah key. One press is one dit or dah, however long it is held. */
export function keypad({ onChar, onSpace, wanted, live, onDown }: Options) {
  const tone = new Sidetone(settings.pitch, settings.keyVolume / 100);
  let code = '';
  let slipped = false;
  let pressedAt = 0;
  let timer = 0;
  let space = 0;

  function finish() {
    clearTimeout(timer);
    const c = { code, text: readCode(code) };
    code = '';
    onChar(c);
    if (onSpace) space = window.setTimeout(onSpace, WORD - REST);
  }

  function press(mark: '.' | '-') {
    const quiet = performance.now() - pressedAt;
    pressedAt = performance.now();
    if (slipped && quiet < SETTLE) return;
    slipped = false;
    onDown?.();
    const options = wanted?.();
    if (options && !options.length) return;
    clearTimeout(timer);
    clearTimeout(space);
    const left = tone.add((mark === '.' ? 1.2 : 3.6) / settings.sendWpm);
    code += mark;
    live?.(code);
    const now = options ? standing(code, options) : 'maybe';
    if (now === 'maybe') timer = window.setTimeout(finish, left * 1000 + REST);
    else if (now !== 'more') {
      slipped = now === 'wrong';
      finish();
    }
  }

  const pads = SIDES.map(({ side, mark, arrow, codes, cap }) => {
    const pad = h('button', { type: 'button', class: 'key', 'aria-label': `${side}, or the ${arrow === 'ArrowLeft' ? 'left' : 'right'} arrow key` }, h('i', { class: side }), h('kbd', {}, cap));
    const flash = () => {
      pad.classList.add('down');
      setTimeout(() => pad.classList.remove('down'), 110);
      press(mark);
    };
    pad.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      flash();
    });
    // enter on the focused button, or a screen reader
    pad.addEventListener('click', (e) => e.detail === 0 && flash());
    pad.addEventListener('contextmenu', (e) => e.preventDefault());
    return { pad, arrow, codes: codes as readonly string[], flash };
  });

  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const side = pads.find((p) => p.arrow === e.code || p.codes.includes(e.code));
    if (!side) return;
    const at = document.activeElement;
    // sliders and radio buttons need the arrows, text boxes need everything else
    if (at instanceof HTMLInputElement && (at.type === 'text' ? side.arrow !== e.code : at.type !== 'checkbox')) return;
    e.preventDefault();
    if (!e.repeat) side.flash();
  };
  window.addEventListener('keydown', onKey);

  return {
    el: h('div', { class: 'keys' }, ...pads.map((p) => p.pad)),
    clear() {
      clearTimeout(timer);
      code = '';
    },
    close() {
      clearTimeout(timer);
      clearTimeout(space);
      window.removeEventListener('keydown', onKey);
      tone.close();
    },
  };
}
