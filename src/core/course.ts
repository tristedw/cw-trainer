import type { TextKind } from './content';
import type { ContestSetup } from './contest';

export type Step =
  | { kind: 'meet'; chars: string[] }
  | { kind: 'hear'; pool: string[]; focus: string[] }
  | { kind: 'challenge'; pool: string[] }
  | { kind: 'send'; pool: string[]; focus: string[]; count: number }
  | { kind: 'copy'; text: TextKind; count: number; known?: string[]; focus?: string[] }
  | { kind: 'sendText'; text: TextKind; count: number; known?: string[]; focus?: string[] }
  | { kind: 'qso'; count: number }
  | { kind: 'climb'; count: number }
  | { kind: 'contest'; setup: Omit<ContestSetup, 'myCall' | 'myName' | 'myRegion'>; goal: number };

export type Stage = 'Beginner' | 'Intermediate' | 'Advanced';

export interface Lesson {
  id: string;
  stage: Stage;
  title: string;
  about: string;
  /** Overall speed the lesson is passed at */
  wpm: number;
  steps: Step[];
  /** Characters it teaches */
  chars: string[];
}

// Picked so there are real words to copy from the first lesson on.
const GROUPS: [string, string[]][] = [
  ['First four', ['T', 'E', 'A', 'N']],
  ['Vowels and S', ['I', 'S', 'O']],
  ['R, H and D', ['R', 'H', 'D']],
  ['L, U and C', ['L', 'U', 'C']],
  ['M, W and F', ['M', 'W', 'F']],
  ['Y, P and G', ['Y', 'P', 'G']],
  ['V, B and K', ['V', 'B', 'K']],
  ['The rare ones', ['J', 'X', 'Q', 'Z']],
  ['One to five', ['1', '2', '3', '4', '5']],
  ['Six to zero', ['6', '7', '8', '9', '0']],
  ['Punctuation and prosigns', ['?', '/', '.', ',', '<BT>', '<AR>', '<SK>']],
];

export const ALL_CHARS = GROUPS.flatMap(([, chars]) => chars);

// The first lessons are only listening. The key comes out once there are ten
// letters to send, and every lesson after that has some of both.
const KEY_AFTER = 3;

const beginner: Lesson[] = GROUPS.map(([title, chars], i) => {
  const known = GROUPS.slice(0, i + 1).flatMap(([, c]) => c);
  const letters = i < 8;
  const steps: Step[] = [
    { kind: 'meet', chars },
    { kind: 'hear', pool: chars, focus: [] },
  ];
  if (i >= KEY_AFTER) steps.push({ kind: 'send', pool: chars, focus: [], count: chars.length * 3 });
  if (i > 0) steps.push({ kind: 'hear', pool: known, focus: chars });
  if (letters) {
    steps.push({ kind: 'copy', text: 'words', count: 8, known, focus: chars });
    if (i >= KEY_AFTER) steps.push({ kind: 'sendText', text: 'words', count: 4, known, focus: chars });
  } else if (i < 10) {
    if (i === 9) steps.push({ kind: 'copy', text: 'numbers', count: 10 });
  }
  return {
    id: `letters-${i + 1}`,
    stage: 'Beginner',
    title,
    about: letters
      ? i === 0 ? 'Four sounds, and the words they spell.' : `New letters, mixed in with the ${GROUPS.slice(0, i).flatMap(([, c]) => c).length} you have.`
      : i < 10 ? 'Every number is five long, and they follow a pattern.' : 'The question mark matters most. BT is a pause, AR ends a message, SK ends a contact.',
    wpm: Math.min(8 + Math.floor(i / 3), 10),
    steps,
    chars,
  };
});

const taught = GROUPS.slice(0, KEY_AFTER).map(([, c]) => c);
beginner.splice(KEY_AFTER, 0, {
  id: 'first-key',
  stage: 'Beginner',
  title: 'Start sending',
  about: 'You know how ten letters sound. Now make them yourself.',
  wpm: 8,
  chars: [],
  steps: [
    ...taught.map((pool): Step => ({ kind: 'send', pool, focus: [], count: pool.length * 3 })),
    { kind: 'sendText', text: 'words', count: 5, known: taught.flat() },
  ],
});

const challenge = (groups: number, title: string): Lesson => ({
  id: `challenge-${groups}`,
  stage: 'Beginner',
  title,
  about: 'Everything so far, no hints. Three misses and it starts over.',
  wpm: 10,
  chars: [],
  steps: [{ kind: 'challenge', pool: GROUPS.slice(0, groups).flatMap(([, c]) => c) }],
});
for (const [groups, title] of [[10, 'Challenge: letters and numbers'], [8, 'Challenge: the alphabet'], [6, 'Challenge: nineteen letters'], [3, 'Challenge: first ten']] as const) {
  // after the lesson that finishes the group, and after the key for the first one
  beginner.splice(beginner.findIndex((l) => l.id === (groups === KEY_AFTER ? 'first-key' : `letters-${groups}`)) + 1, 0, challenge(groups, title));
}

const copy = (text: TextKind, count: number): Step => ({ kind: 'copy', text, count });
const key = (text: TextKind, count: number): Step => ({ kind: 'sendText', text, count });

const intermediate: Omit<Lesson, 'stage' | 'chars'>[] = [
  { id: 'words-12', title: 'Words at 12', about: 'Common words with the gaps closing up.', wpm: 12, steps: [copy('words', 20), key('words', 8)] },
  { id: 'shorthand', title: 'Shorthand', about: 'The abbreviations and Q codes every contact is made of.', wpm: 12, steps: [copy('shorthand', 24), key('shorthand', 10)] },
  { id: 'calls-12', title: 'Callsigns', about: 'Letters and numbers with no word to guess from.', wpm: 12, steps: [copy('calls', 20), key('calls', 8)] },
  { id: 'phrases', title: 'Bits of a contact', about: 'Name, location, report, rig and weather, one line at a time.', wpm: 13, steps: [copy('phrases', 14), key('phrases', 5)] },
  { id: 'qso-13', title: 'A whole contact', about: 'Listen to one side of a contact and write down who it was.', wpm: 13, steps: [{ kind: 'qso', count: 3 }] },
  { id: 'words-16', title: 'Words at 16', about: 'Too quick for letter by letter. Listen for the whole word.', wpm: 16, steps: [copy('words', 24)] },
  { id: 'calls-16', title: 'Callsigns at 16', about: 'Hold the call in your head, then type it.', wpm: 16, steps: [copy('calls', 24), key('calls', 8)] },
  { id: 'qso-18', title: 'A contact at 18', about: 'Same idea at the speed most people chat at.', wpm: 18, steps: [copy('phrases', 14), { kind: 'qso', count: 3 }] },
];

const CLEAR = { style: 'serial' as const, noise: 0.15, qrm: false, qrn: false, qsb: false, flutter: false, lids: false };

const advanced: Omit<Lesson, 'stage' | 'chars'>[] = [
  { id: 'exchange', title: 'The exchange', about: 'A report and a serial number. Nines come as N and zeros as T.', wpm: 20, steps: [copy('exchanges', 20), key('exchanges', 8)] },
  { id: 'climb', title: 'Callsign climb', about: 'Each call you get right comes back faster, each miss slower.', wpm: 20, steps: [{ kind: 'climb', count: 25 }] },
  { id: 'single', title: 'One at a time', about: 'You call CQ and one station answers. Learn the rhythm.', wpm: 20, steps: [{ kind: 'contest', goal: 8, setup: { ...CLEAR, wpm: 20, minutes: 10, callers: 1 } }] },
  { id: 'pota', title: 'Activate a park', about: 'Parks on the Air style. They send a report and a state or province.', wpm: 20, steps: [{ kind: 'contest', goal: 10, setup: { ...CLEAR, style: 'pota', noise: 0.25, wpm: 20, minutes: 10, callers: 2 } }] },
  { id: 'two-up', title: 'Two at once', about: 'Two or so answer together. Pick out one and send what you got.', wpm: 20, steps: [{ kind: 'contest', goal: 10, setup: { ...CLEAR, noise: 0.25, wpm: 20, minutes: 10, callers: 2 } }] },
  { id: 'rough', title: 'Rough band', about: 'Static, fading and somebody else on your frequency.', wpm: 22, steps: [{ kind: 'contest', goal: 10, setup: { style: 'serial', noise: 0.4, qrm: true, qrn: true, qsb: true, flutter: false, lids: false, wpm: 22, minutes: 10, callers: 2 } }] },
  { id: 'pileup', title: 'Pileup', about: 'Four or more every time. Get a piece of a call and work from there.', wpm: 24, steps: [{ kind: 'contest', goal: 15, setup: { ...CLEAR, noise: 0.3, qsb: true, wpm: 24, minutes: 10, callers: 4 } }] },
  { id: 'contest', title: 'Contest', about: 'Ten minutes at 28 with everything switched on, bad operators included.', wpm: 28, steps: [{ kind: 'contest', goal: 20, setup: { style: 'serial', noise: 0.4, qrm: true, qrn: true, qsb: true, flutter: true, lids: true, wpm: 28, minutes: 10, callers: 5 } }] },
];

export const LESSONS: Lesson[] = [
  ...beginner,
  ...intermediate.map((l): Lesson => ({ ...l, stage: 'Intermediate', chars: [] })),
  ...advanced.map((l): Lesson => ({ ...l, stage: 'Advanced', chars: [] })),
];

export const STAGES: [Stage, string][] = [
  ['Beginner', 'Every letter, number and the punctuation you need, by ear and by key.'],
  ['Intermediate', 'Words, callsigns and whole contacts, up to 18 wpm.'],
  ['Advanced', 'Exchanges, fast callsigns and pileups, up to 28 wpm.'],
];

export const stepName = (s: Step): string =>
  s.kind === 'hear' && s.focus.length ? 'Mixed with the rest'
  : s.kind === 'send' && s.pool.length < 5 ? `Send ${s.pool.join(' ')}`
  : ({
    meet: 'Meet them', hear: 'Name what you hear', send: 'Send it', copy: 'Copy it down', sendText: 'Send it in full',
    challenge: 'Three strikes', qso: 'Copy a contact', climb: 'Climb', contest: 'Run the frequency',
  })[s.kind];
