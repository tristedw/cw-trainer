import { saveSettings, settings } from '../app';
import { Sidetone } from '../audio/sidetone';
import { readCode, restAfter, splits } from '../core/key';
import { LIMITS } from '../settings';
import { h, slider } from './dom';

type Mark = '.' | '-';

export interface Keyed {
  text: string;
  code: string;
}

interface Options {
  /** A finished letter, whatever it turned out to be. */
  onChar: (c: Keyed) => void;
  onSpace?: () => void;
  /** The codes that would be right just now, to tell where a letter ends. With none at all the key only makes sound. */
  wanted?: () => string[];
  /** And the ones that could come straight after */
  upcoming?: () => string[];
  /** Called on every press with what is down so far */
  live?: (code: string) => void;
  onDown?: () => void;
}

const SIDES = [
  { side: 'dit', mark: '.', arrow: 'ArrowLeft', codes: ['KeyZ', 'Period'], cap: '\u2190' },
  { side: 'dah', mark: '-', arrow: 'ArrowRight', codes: ['KeyX', 'Minus'], cap: '\u2192' },
] as const;
/** A rest this long after a letter is a space. */
const WORD = 1050;
/** Lines the next one up a touch early so a late timer never leaves a gap. */
const AHEAD = 20;

/** A dit key and a dah key. A tap is one, holding keeps them coming. */
export function keypad({ onChar, onSpace, wanted, upcoming, live, onDown }: Options) {
  const tone = new Sidetone(settings.pitch, settings.keyVolume / 100);
  let code = '';
  let endsAt = 0;
  let timer = 0;
  let space = 0;

  function finish() {
    clearTimeout(timer);
    const c = { code, text: readCode(code) };
    code = '';
    onChar(c);
    if (onSpace) space = window.setTimeout(onSpace, WORD);
  }

  /** Sends one, no matter what. Whether it was right is somebody else's job. */
  function send(mark: Mark, fresh = true) {
    const dit = 1200 / settings.sendWpm;
    const quiet = (performance.now() - endsAt) / dit;
    onDown?.();
    clearTimeout(timer);
    clearTimeout(space);
    let options = wanted?.();
    if (fresh && code && options && splits(code, mark, options, upcoming?.() ?? [], quiet)) {
      finish();
      clearTimeout(space);
      options = wanted?.();
    }
    left = tone.add(mark === '.' ? 1 : 3, settings.sendWpm);
    endsAt = performance.now() + left * 1000;
    last = mark;
    if (options && !options.length) return void (code = '');
    code += mark;
    live?.(code);
    timer = window.setTimeout(finish, left * 1000 + restAfter(code, options, dit));
  }

  // Held keys repeat like an electronic keyer, and both together take turns.
  const held = new Set<Mark>();
  let repeat = 0;
  let last: Mark = '.';
  let left = 0;
  const again = () => {
    clearTimeout(repeat);
    repeat = window.setTimeout(() => {
      if (!held.size) return;
      send(held.size === 2 ? (last === '.' ? '-' : '.') : [...held][0], false);
      again();
    }, left * 1000 + 1200 / settings.sendWpm - AHEAD);
  };
  const press = (mark: Mark) => {
    held.add(mark);
    send(mark);
    again();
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
