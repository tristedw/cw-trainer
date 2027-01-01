export const MORSE: Readonly<Record<string, string>> = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.',
  H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.',
  O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-',
  V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-',
  5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
  '.': '.-.-.-', ',': '--..--', '?': '..--..', '/': '-..-.', '=': '-...-',
  '+': '.-.-.', '-': '-....-', '@': '.--.-.',
};

export interface Symbol {
  /** What was sent, "K" or "<SK>" */
  text: string;
  /** Dits and dahs as "." and "-" */
  code: string;
}

export interface Encoded {
  words: Symbol[][];
  /** Characters with no morse code, each listed once */
  skipped: string[];
}

/** Turns text into morse. Letters inside <> are run together as a prosign. */
export function encode(text: string): Encoded {
  const words: Symbol[][] = [];
  const skipped = new Set<string>();

  for (const raw of text.toUpperCase().split(/\s+/)) {
    const word: Symbol[] = [];
    for (const token of raw.match(/<[A-Z0-9]+>|./gu) ?? []) {
      const prosign = token.length > 2 && token.startsWith('<');
      const code = prosign
        ? [...token.slice(1, -1)].map((c) => MORSE[c]).join('')
        : MORSE[token];
      if (code) word.push({ text: token, code });
      else skipped.add(token);
    }
    if (word.length) words.push(word);
  }
  return { words, skipped: [...skipped] };
}
