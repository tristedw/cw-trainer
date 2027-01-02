import { MORSE } from './morse';

const BY_CODE = new Map(Object.entries(MORSE).map(([text, code]) => [code, text]));
BY_CODE.set('-...-', '<BT>').set('.-.-.', '<AR>').set('...-.-', '<SK>');

export const readCode = (code: string): string => BY_CODE.get(code) ?? '*';

/**
 * Where a half sent letter stands against what was asked for. Nothing here
 * looks at time. 'maybe' is a whole letter that could still turn into a longer
 * one, which only happens when several letters are fine.
 */
export type Standing = 'more' | 'maybe' | 'done' | 'wrong';

export function standing(code: string, wanted: string[]): Standing {
  const whole = wanted.includes(code);
  const longer = wanted.some((w) => w.length > code.length && w.startsWith(code));
  return whole ? (longer ? 'maybe' : 'done') : longer ? 'more' : 'wrong';
}

/**
 * Does a fresh press start a new letter? The key never stops anyone, so this
 * only decides where one letter ends, leaning towards what was asked for.
 */
export function splits(code: string, mark: string, wanted: string[], upcoming: string[], quietDits: number): boolean {
  if (wanted.some((w) => w.startsWith(code + mark))) return false;
  if (wanted.includes(code) && upcoming.some((u) => u.startsWith(mark))) return true;
  return quietDits >= 2 && standing(code, wanted) !== 'more';
}

/** How long to rest before a letter counts as over, in ms. */
export function restAfter(code: string, wanted: string[] | undefined, dit: number): number {
  const now = wanted ? standing(code, wanted) : 'maybe';
  // halfway through the right one, they are probably thinking
  return now === 'more' ? 1500 : now === 'done' ? Math.max(300, dit * 2.5) : Math.max(650, dit * 3.5);
}

/** Checks a text as its letters come in. A miss doesn't hold anything up, and sending it again fixes it. */
export class Copybook {
  readonly got: string[] = [];
  at = 0;

  constructor(readonly wanted: readonly string[]) {}

  /** Takes the next letter and says which one it landed on. */
  take(code: string): { index: number; good: boolean } {
    const { got, wanted } = this;
    if (code !== wanted[this.at] && this.at > 0 && !this.right(this.at - 1)) {
      if (code === wanted[this.at - 1]) {
        got[this.at - 1] = code;
        return { index: this.at - 1, good: true };
      }
      // two ran together and came out as one, so this is the one after
      if (code === wanted[this.at + 1]) got[this.at++] = '';
    }
    got[this.at] = code;
    return { index: this.at, good: this.right(this.at++) };
  }
  right(i: number): boolean {
    return this.got[i] === this.wanted[i];
  }
  get wrong(): number {
    return this.got.filter((_, i) => !this.right(i)).length;
  }
  get done(): boolean {
    return this.at >= this.wanted.length;
  }
}
