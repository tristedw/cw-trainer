import { settings } from '../app';
import { Sidetone } from '../audio/sidetone';
import { Keyer, KeyReader, type Keyed, type Paddle } from '../core/key';
import type { Mark, SentSymbol } from '../core/timing';
import { h } from './dom';
import { drawTape } from './tape';

interface Options {
  onChar: (c: Keyed) => void;
  onSpace?: () => void;
  /** Dits of silence that end a character */
  patience?: number;
  tape?: HTMLCanvasElement;
  onDown?: () => void;
}

const KEEP = 40; // seconds of tape

/** The on screen key. One pad to tap, or two if paddles are picked in settings. */
export function keypad({ onChar, onSpace, patience, tape, onDown }: Options) {
  const tone = new Sidetone(settings.pitch, settings.keyVolume / 100);
  const began = performance.now();
  const clock = () => (performance.now() - began) / 1000;
  let symbols: SentSymbol[] = [];
  let sent: Mark[] = [];
  let origin = 0;
  let touched = false;
  let openAt = 0;

  const reader = new KeyReader(settings.sendWpm, (c) => {
    symbols.push({ text: c.text, code: c.code, start: c.start, end: c.end });
    onChar(c);
  }, onSpace, patience);

  function begin(t: number) {
    if (!touched) origin = t;
    touched = true;
    sent = sent.filter((m) => t - m.end < KEEP);
    symbols = symbols.filter((s) => t - s.end < KEEP);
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
    const pad = h('button', { type: 'button', class: 'key' }, h('b', {}, 'Tap key'), h('span', {}, 'Short press for a dit, long for a dah. Space bar works too.'));
    keys(['Space'], () => {
      const t = clock();
      begin(t);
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
      begin(t);
      if (t - at > 0.05) at = t;
      tone.pulse(seconds);
      reader.down(at);
      reader.up(at + seconds);
      sent.push({ start: at, end: at + seconds });
      at += seconds + 1.2 / settings.sendWpm;
    }, (seconds, then) => undo.push(clearLater(window.setTimeout(then, seconds * 1000))));
    for (const [side, code, hint] of [['dit', 'KeyZ', 'Z'], ['dah', 'KeyX', 'X']] as [Paddle, string, string][]) {
      const pad = h('button', { type: 'button', class: 'key' }, h('b', {}, side === 'dit' ? 'Dit' : 'Dah'), h('span', {}, `or hold ${hint}`));
      keys([code], () => keyer.press(side), () => keyer.release(side), pad);
    }
  }

  let frame = 0;
  const loop = () => {
    const t = clock();
    reader.tick(t);
    if (tape && touched) {
      // stop the paper when nothing has been sent for a while
      const last = reader.isDown ? t : Math.max(...sent.map((m) => m.end), 0);
      const now = Math.min(t, last + 1.5) - origin;
      const all = reader.isDown ? [...sent, { start: openAt, end: Infinity }] : sent;
      drawTape(tape, {
        marks: all.map((m) => ({ start: m.start - origin, end: m.end - origin })),
        symbols: symbols.map((s) => ({ ...s, start: s.start - origin, end: s.end - origin })),
        duration: now,
      }, now);
    }
    frame = requestAnimationFrame(loop);
  };
  loop();

  return {
    el: h('div', { class: 'keys' }, ...pads),
    reader,
    clear() {
      sent = [];
      symbols = [];
      touched = false;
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
