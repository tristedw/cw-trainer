import { settings } from '../app';
import { Sidetone } from '../audio/sidetone';
import { Keyer, KeyReader, type Keyed, type Paddle } from '../core/key';
import type { Mark } from '../core/timing';
import { h } from './dom';

interface Options {
  onChar: (c: Keyed) => void;
  onSpace?: () => void;
  /** Dits of silence that end a character */
  patience?: number;
  /** Called while keying with how long each press of this letter is so far */
  live?: (lengths: number[], dit: number) => void;
  onDown?: () => void;
}

/** The on screen key. One pad to tap, or two if paddles are picked in settings. */
export function keypad({ onChar, onSpace, patience, live, onDown }: Options) {
  const tone = new Sidetone(settings.pitch, settings.keyVolume / 100);
  const began = performance.now();
  const clock = () => (performance.now() - began) / 1000;
  let sent: Mark[] = [];
  let ended = false;
  let openAt = 0;

  const reader = new KeyReader(settings.sendWpm, (c) => {
    ended = true;
    onChar(c);
  }, onSpace, patience);

  function begin() {
    // the last letter stays up until the next one starts
    if (ended) sent = [];
    ended = false;
    onDown?.();
  }

  const pads: HTMLElement[] = [];
  const undo: (() => void)[] = [];
  const typing = () => document.activeElement instanceof HTMLInputElement && document.activeElement.type !== 'range';
  const keys = (codes: string[], down: () => void, up: () => void, el: HTMLElement) => {
    let held = false;
    const press = (e: KeyboardEvent) => {
      if (!codes.includes(e.code) || typing()) return;
      e.preventDefault();
      if (e.repeat || held) return;
      held = true;
      el.classList.add('down');
      down();
    };
    const release = (e?: KeyboardEvent) => {
      if (!held || (e && !codes.includes(e.code))) return;
      e?.preventDefault();
      held = false;
      el.classList.remove('down');
      up();
    };
    const blur = () => release();
    window.addEventListener('keydown', press);
    window.addEventListener('keyup', release);
    window.addEventListener('blur', blur);
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      el.classList.add('down');
      down();
    });
    const lift = () => {
      if (!held) el.classList.remove('down');
      up();
    };
    el.addEventListener('pointerup', lift);
    el.addEventListener('pointercancel', lift);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    pads.push(el);
    undo.push(() => {
      window.removeEventListener('keydown', press);
      window.removeEventListener('keyup', release);
      window.removeEventListener('blur', blur);
    });
  };

  if (settings.key === 'straight') {
    const pad = h('button', { type: 'button', class: 'key', 'aria-label': 'Morse key. Short press for a dit, long for a dah. The space bar works too.' }, h('span', {}, h('i', { class: 'dit' }), 'tap'), h('span', {}, h('i', { class: 'dah' }), 'hold'));
    keys(['Space'], () => {
      const t = clock();
      begin();
      openAt = t;
      tone.down();
      reader.down(t);
    }, () => {
      if (!reader.isDown) return;
      const t = clock();
      tone.up();
      reader.up(t);
      sent.push({ start: openAt, end: t });
    }, pad);
  } else {
    // times come from the keyer, not the clock, so a slow timer can't smear them
    let at = 0;
    const keyer = new Keyer(() => 1.2 / settings.sendWpm, (seconds) => {
      const t = clock();
      begin();
      if (t - at > 0.05) at = t;
      tone.pulse(seconds);
      reader.down(at);
      reader.up(at + seconds);
      sent.push({ start: at, end: at + seconds });
      at += seconds + 1.2 / settings.sendWpm;
    }, (seconds, then) => undo.push(clearLater(window.setTimeout(then, seconds * 1000))));
    for (const [side, code, hint] of [['dit', 'KeyZ', 'Z'], ['dah', 'KeyX', 'X']] as [Paddle, string, string][]) {
      const pad = h('button', { type: 'button', class: 'key', 'aria-label': `${side} paddle, or hold ${hint}` }, h('span', {}, h('i', { class: side }), hint));
      keys([code], () => keyer.press(side), () => keyer.release(side), pad);
    }
  }

  let frame = 0;
  const loop = () => {
    const t = clock();
    reader.tick(t);
    if (live && !ended && (sent.length || reader.isDown)) live([...sent.map((m) => m.end - m.start), ...(settings.key === 'straight' && reader.isDown ? [t - openAt] : [])], reader.dit);
    frame = requestAnimationFrame(loop);
  };
  loop();

  return {
    el: h('div', { class: 'keys' }, ...pads),
    reader,
    clear() {
      sent = [];
      ended = false;
      reader.reset();
    },
    close() {
      cancelAnimationFrame(frame);
      undo.forEach((f) => f());
      tone.close();
    },
  };
}

const clearLater = (id: number) => () => clearTimeout(id);
