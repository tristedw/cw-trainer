import { saveSettings, settings } from '../app';
import { Bursts, markOf, Wire, type Mark } from '../core/paddle';
import { LIMITS } from '../settings';
import { button, h } from './dom';
import { icon } from './icons';

interface Port extends EventTarget {
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
}
interface Serial extends EventTarget {
  getPorts(): Promise<Port[]>;
  requestPort(): Promise<Port>;
}

export interface Keying {
  /** Key down, after this many dits of rest */
  down: (quiet: number) => void;
  up: (mark: Mark) => void;
  /** A whole dit or dah that already happened */
  tap: (mark: Mark, quiet: number) => void;
  /** Unplugged or looked away halfway through */
  drop: () => void;
}

/** 'keys' means it types at us but the port isn't open, so there is no key down to make a tone from. */
type State = 'off' | 'keys' | 'on';

const serial = (navigator as Navigator & { serial?: Serial }).serial;
const keying = new Set<Keying>();
const watching = new Set<() => void>();
const text = new TextEncoder();

let state: State = 'off';
let trouble = '';
let port: Port | undefined;
let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
let busy = false;
let downAt = 0;
let upAt = 0;

const changed = () => watching.forEach((f) => f());
const each = (f: (k: Keying) => void) => keying.forEach(f);

function setSpeed(wpm: number): void {
  const [min, max] = LIMITS.sendWpm;
  const to = Math.min(max, Math.max(min, wpm));
  if (to === settings.sendWpm) return;
  settings.sendWpm = to;
  saveSettings();
  changed();
}

// ---- over serial

async function tell(...lines: string[]): Promise<void> {
  const writer = port?.writable?.getWriter();
  if (!writer) return;
  try {
    await writer.write(text.encode(lines.map((l) => `${l}\n`).join('')));
  } catch {
    // unplugged, the reader finds out too
  } finally {
    writer.releaseLock();
  }
}

/** H1 stops it typing while we listen. It has to go back to H0 when another window is in front, or it can't key the radio. */
const claim = () => tell(document.hasFocus() ? 'H1' : 'H0');

async function listen(from: Port, hello: () => void): Promise<void> {
  const wire = new Wire();
  try {
    while (from.readable && port === from) {
      reader = from.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) return;
          const now = performance.now();
          for (const s of wire.take(value)) {
            if (s.kind === 'report') {
              setSpeed(s.wpm);
              hello();
            } else if (s.kind === 'down') {
              downAt = now;
              if (document.hasFocus()) each((k) => k.down((now - upAt) / (1200 / settings.sendWpm)));
            } else if (downAt) {
              const mark = markOf(now - downAt, settings.sendWpm);
              downAt = 0;
              upAt = now;
              if (document.hasFocus()) each((k) => k.up(mark));
            }
          }
        }
      } finally {
        reader.releaseLock();
      }
    }
  } catch {
    // pulled out
  } finally {
    if (port === from) await shut();
  }
}

async function shut(): Promise<void> {
  const was = port;
  if (!was) return;
  port = undefined;
  downAt = 0;
  state = 'off';
  each((k) => k.drop());
  changed();
  await reader?.cancel().catch(() => {});
  await was.close().catch(() => {});
}

/** Opens a port and makes sure it's the keyer on the other end. */
async function open(to: Port): Promise<boolean> {
  await to.open({ baudRate: 115200 });
  port = to;
  const answered = await new Promise<boolean>((done) => {
    void listen(to, () => done(true));
    void tell('S1', 'Q');
    setTimeout(() => done(false), 1500);
  });
  if (!answered || document.hidden) return await shut(), false;
  state = 'on';
  trouble = '';
  await claim();
  changed();
  return true;
}

/** Picks up a keyer that was allowed before. */
async function pickUp(): Promise<void> {
  if (!serial || port || busy || !keying.size || document.hidden) return;
  busy = true;
  try {
    for (const p of await serial.getPorts()) if (await open(p).catch(() => false)) break;
  } finally {
    busy = false;
  }
}

async function connect(): Promise<void> {
  if (!serial || busy) return;
  busy = true;
  trouble = '';
  try {
    const picked = await serial.requestPort();
    if (!(await open(picked))) trouble = "That one isn't the keyer";
  } catch (e) {
    // NotFoundError is closing the list without picking
    if ((e as Error).name !== 'NotFoundError') trouble = 'Something else is using it. Close the keyer page.';
  } finally {
    busy = false;
    changed();
  }
}

serial?.addEventListener('connect', () => void pickUp());
// another tab may want the port, like the keyer's own page
document.addEventListener('visibilitychange', () => void (document.hidden ? shut() : pickUp()));
window.addEventListener('focus', () => void (port ? claim() : pickUp()));
window.addEventListener('blur', () => {
  bursts.reset();
  downAt = 0;
  each((k) => k.drop());
  void claim();
});

// ---- as a keyboard

const bursts = new Bursts();
for (const type of ['keydown', 'keyup'] as const) {
  // in front of everything else, so its codes never land in a text box
  window.addEventListener(type, (e) => {
    const { ours, mark, quiet = 0, wpm } = bursts.key(e.code, type === 'keydown', e.repeat);
    if (!ours) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (state === 'on') return;
    if (wpm) setSpeed(wpm);
    if (!mark) return;
    if (state !== 'keys') {
      state = 'keys';
      changed();
    }
    each((k) => k.tap(mark, quiet));
  }, true);
}

// ---- for the key on screen

/** Hands over every dit and dah until the returned function is called. */
export function onPaddle(k: Keying): () => void {
  keying.add(k);
  void pickUp();
  return () => void keying.delete(k);
}

/** Changes the keyer's own speed. It forgets when unplugged, nothing is saved on it. */
export const paddleSpeed = () => void (state === 'on' && tell(`W${settings.sendWpm}`));

/** Says if a paddle is there, or has the button to connect one. */
export function paddleLine(onChange: () => void): { el: HTMLElement; close: () => void } {
  const el = h('div', { class: 'paddle', role: 'status' });
  const paint = () => {
    const ready = h('span', {}, icon('check'), 'Paddle connected');
    const ask = (name: string) => button(name, () => void connect(), '', 'key');
    if (state === 'on' || (state === 'keys' && !serial)) el.replaceChildren(ready);
    else if (serial) el.replaceChildren(ask(state === 'keys' ? 'Connect paddle for sound' : 'Connect paddle'), ...(trouble ? [h('span', {}, trouble)] : []));
    else el.replaceChildren();
  };
  const update = () => (paint(), onChange());
  watching.add(update);
  paint();
  return { el, close: () => void watching.delete(update) };
}
