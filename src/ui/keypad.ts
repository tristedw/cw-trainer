import { saveSettings, settings } from '../app';
import { Sidetone } from '../audio/sidetone';
import { readCode, standing } from '../core/key';
import { LIMITS } from '../settings';
import { h, slider } from './dom';

type Mark = '.' | '-';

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
const SETTLE = 220;

/** Lines the next one up a touch early so a late timer never leaves a gap. */
const AHEAD = 20;

/** A dit key and a dah key. A tap is one, holding keeps them coming. */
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

  /** Sends one. False means the letter is over, so a key still held has to let go. */
  function send(mark: Mark): boolean {
    const quiet = performance.now() - pressedAt;
    pressedAt = performance.now();
    if (slipped && quiet < SETTLE) return false;
    slipped = false;
    onDown?.();
    const options = wanted?.();
    if (options && !options.length) return false;
    clearTimeout(timer);
    clearTimeout(space);
    left = tone.add(mark === '.' ? 1 : 3, settings.sendWpm);
    last = mark;
    code += mark;
    live?.(code);
    const now = options ? standing(code, options) : 'maybe';
    if (now === 'maybe') timer = window.setTimeout(finish, left * 1000 + REST);
    else if (now !== 'more') {
      slipped = now === 'wrong';
      finish();
      return false;
    }
    return true;
  }

  // Held keys repeat like an electronic keyer, and both together take turns.
  const held = new Set<Mark>();
  let repeat = 0;
  let last: Mark = '.';
  let left = 0;
  /** The letter is over. A finger still on its way up must not leak into the next one. */
  const drop = () => (clearTimeout(repeat), held.clear());
  const again = () => {
    clearTimeout(repeat);
    repeat = window.setTimeout(() => {
      const turn: Mark = last === '.' ? '-' : '.';
      const options = wanted?.();
      // holding on a bit long is never a mistake: a repeat only goes out if it fits the letter
      const next = [turn, last].find((m) => held.has(m) && (!options || standing(code + m, options) !== 'wrong'));
      if (!next) return;
      if (send(next)) again();
      else drop();
    }, left * 1000 + 1200 / settings.sendWpm - AHEAD);
  };
  const press = (mark: Mark) => {
    held.add(mark);
    if (send(mark)) again();
    else drop();
  };
  const release = (mark: Mark) => {
    held.delete(mark);
    if (!held.size) clearTimeout(repeat);
  };

  const pads = SIDES.map(({ side, mark, arrow, codes, cap }) => {
    const pad = h('button', { type: 'button', class: 'key', 'aria-label': `${side}, or the ${arrow === 'ArrowLeft' ? 'left' : 'right'} arrow key. Hold to repeat.` }, h('i', { class: side }), h('kbd', {}, cap));
    const down = () => (pad.classList.add('down'), press(mark));
    const up = () => (pad.classList.remove('down'), release(mark));
    pad.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      pad.setPointerCapture(e.pointerId);
      down();
    });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) pad.addEventListener(end, up);
    // enter on the focused button, or a screen reader
    pad.addEventListener('click', (e) => e.detail === 0 && send(mark));
    pad.addEventListener('contextmenu', (e) => e.preventDefault());
    return { pad, arrow, codes: codes as readonly string[], down, up };
  });

  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const side = pads.find((p) => p.arrow === e.code || p.codes.includes(e.code));
    if (!side) return;
    const at = document.activeElement;
    // sliders and radio buttons need the arrows, text boxes need everything else
    if (at instanceof HTMLInputElement && (at.type === 'text' ? side.arrow !== e.code : at.type !== 'checkbox')) return;
    e.preventDefault();
    if (!e.repeat) side.down();
  };
  const onUp = (e: KeyboardEvent) => pads.find((p) => p.arrow === e.code || p.codes.includes(e.code))?.up();
  const letGo = () => pads.forEach((p) => p.up());
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onUp);
  window.addEventListener('blur', letGo);

  const speed = slider('Keyer speed', settings.sendWpm, LIMITS.sendWpm, 'wpm', (v) => ((settings.sendWpm = v), saveSettings()));
  // give the arrows back to the keys once the slider is let go
  speed.addEventListener('pointerup', () => (document.activeElement as HTMLElement | null)?.blur());

  return {
    el: h('div', { class: 'sending' }, h('div', { class: 'keys' }, ...pads.map((p) => p.pad)), speed),
    clear() {
      clearTimeout(timer);
      code = '';
    },
    close() {
      letGo();
      clearTimeout(timer);
      clearTimeout(space);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', letGo);
      tone.close();
    },
  };
}
