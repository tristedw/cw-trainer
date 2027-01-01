import type { Symbol } from './morse';

export interface Speed {
  /** Speed each letter is sent at */
  charWpm: number;
  /** Speed of the whole message once the gaps are stretched */
  overallWpm: number;
}

/** All in seconds */
export interface Timing {
  dit: number;
  dah: number;
  elementGap: number;
  charGap: number;
  wordGap: number;
}

export interface Mark {
  start: number;
  end: number;
}

export interface SentSymbol extends Symbol, Mark {}

export interface Schedule {
  marks: Mark[];
  symbols: SentSymbol[];
  duration: number;
}

// PARIS is the standard word for measuring speed. It is 50 units long with the
// gap after it: 31 inside the letters and 19 in the gaps between letters and
// words. Farnsworth timing stretches only those 19.
const LETTER_UNITS = 31;
const GAP_UNITS = 19;

export function timing({ charWpm, overallWpm }: Speed): Timing {
  if (!(charWpm > 0) || !(overallWpm > 0)) throw new RangeError('Speed has to be above 0 wpm');
  const dit = 1.2 / charWpm;
  const overall = Math.min(overallWpm, charWpm);
  const gap = (60 / overall - LETTER_UNITS * dit) / GAP_UNITS;
  return { dit, dah: 3 * dit, elementGap: dit, charGap: 3 * gap, wordGap: 7 * gap };
}

/** Works out when the key goes down and up for a whole message. */
export function schedule(words: Symbol[][], t: Timing): Schedule {
  const marks: Mark[] = [];
  const symbols: SentSymbol[] = [];
  let now = 0;

  words.forEach((word, w) => {
    if (w > 0) now += t.wordGap;
    word.forEach((symbol, s) => {
      if (s > 0) now += t.charGap;
      const start = now;
      [...symbol.code].forEach((element, e) => {
        if (e > 0) now += t.elementGap;
        const end = now + (element === '-' ? t.dah : t.dit);
        marks.push({ start: now, end });
        now = end;
      });
      symbols.push({ ...symbol, start, end: now });
    });
  });
  return { marks, symbols, duration: now };
}
