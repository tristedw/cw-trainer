import { MORSE } from './morse';
import type { Mark } from './timing';

const BY_CODE = new Map(Object.entries(MORSE).map(([text, code]) => [code, text]));
BY_CODE.set('-...-', '<BT>').set('.-.-.', '<AR>').set('...-.-', '<SK>');

export const readCode = (code: string): string => BY_CODE.get(code) ?? '*';

const SLOWEST = 1.2 / 4;
const FASTEST = 1.2 / 40;
const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;

/** Sorts marks into dits and dahs. Goes by the contrast between them when
 * there is some, and by the running speed when they are all about the same. */
export function readMarks(lengths: number[], dit: number): string {
  const min = Math.min(...lengths);
  const max = Math.max(...lengths);
  const split = max / min >= 1.9 ? Math.sqrt(min * max) : 2 * dit;
  return lengths.map((l) => (l < split ? '.' : '-')).join('');
}

export interface Keyed extends Mark {
  text: string;
  code: string;
  marks: Mark[];
}

/**
 * Turns key down and key up times into characters and follows the speed of
 * whoever is sending. Times are in seconds, and the caller owns the clock.
 */
export class KeyReader {
  dit: number;
  private marks: Mark[] = [];
  private downAt?: number;
  private lastUp = -Infinity;
  private spaced = true;

  /** patience is how many dits of silence end a character */
  constructor(wpm: number, private onChar: (c: Keyed) => void, private onSpace: () => void = () => {}, private patience = 2.3) {
    this.dit = 1.2 / wpm;
  }

  get isDown(): boolean {
    return this.downAt !== undefined;
  }

  down(t: number): void {
    if (this.isDown) return;
    this.tick(t);
    this.downAt = t;
  }

  up(t: number): void {
    if (this.downAt === undefined) return;
    // shorter than 15 ms is a bounce
    if (t - this.downAt >= 0.015) this.marks.push({ start: this.downAt, end: t });
    this.downAt = undefined;
    this.lastUp = t;
    this.spaced = false;
  }

  /** Call often, silence is what ends a character. */
  tick(t: number): void {
    if (this.isDown) return;
    const quiet = t - this.lastUp;
    if (this.marks.length && quiet > this.patience * this.dit) this.finish();
    if (!this.spaced && !this.marks.length && quiet > 5 * this.dit) {
      this.spaced = true;
      this.onSpace();
    }
  }

  reset(): void {
    this.marks = [];
    this.downAt = undefined;
    this.spaced = true;
  }

  private finish(): void {
    const marks = this.marks;
    this.marks = [];
    const lengths = marks.map((m) => m.end - m.start);
    const code = readMarks(lengths, this.dit);
    const heard = mean(lengths.map((l, i) => (code[i] === '-' ? l / 3 : l)));
    this.dit = Math.min(SLOWEST, Math.max(FASTEST, this.dit * 0.6 + heard * 0.4));
    this.onChar({ text: readCode(code), code, marks, start: marks[0].start, end: marks[marks.length - 1].end });
  }
}

/** One thing to fix about how a character was sent, or nothing. */
export function critique({ code, marks }: Keyed): string {
  const lengths = marks.map((m) => m.end - m.start);
  const dits = lengths.filter((_, i) => code[i] === '.');
  const dahs = lengths.filter((_, i) => code[i] === '-');
  if (dits.length && dahs.length) {
    const ratio = mean(dahs) / mean(dits);
    if (ratio < 2.3) return 'Hold the dahs longer, three times a dit.';
    if (ratio > 4.5) return 'Dahs are running long, three times a dit is plenty.';
  }
  const gaps = marks.slice(1).map((m, i) => m.start - marks[i].end);
  if (gaps.length) {
    const dit = dits.length ? mean(dits) : mean(dahs) / 3;
    if (mean(gaps) > 2 * dit) return 'Close up the gaps inside the letter, one dit each.';
  }
  return '';
}

export type Paddle = 'dit' | 'dah';

/** Iambic keyer, mode B. Hold one side for a string, squeeze both to alternate. */
export class Keyer {
  private held = { dit: false, dah: false };
  private memory = { dit: false, dah: false };
  private last: Paddle = 'dah';
  private running = false;

  constructor(private dit: () => number, private send: (seconds: number) => void, private wait: (seconds: number, then: () => void) => void) {}

  press(side: Paddle): void {
    this.held[side] = true;
    this.memory[side] = true;
    if (!this.running) this.next();
  }

  release(side: Paddle): void {
    this.held[side] = false;
  }

  private next(): void {
    const other: Paddle = this.last === 'dit' ? 'dah' : 'dit';
    const wants = (side: Paddle) => this.held[side] || this.memory[side];
    const side = wants(other) ? other : wants(this.last) ? this.last : undefined;
    this.running = side !== undefined;
    if (!side) return;
    this.memory[side] = false;
    this.last = side;
    const dit = this.dit();
    const length = side === 'dit' ? dit : 3 * dit;
    this.send(length);
    this.wait(length + dit, () => this.next());
  }
}
