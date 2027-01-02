import type { ContestSetup, Style } from './contest';
import type { Places } from './content';
import { ALL_CHARS, LESSONS } from './course';
import { encode } from './morse';

/** One thing that can be set. The same list draws the form and checks what was saved. */
export type Field<C> = {
  key: keyof C & string;
  name: string;
  /** Only matters, and only shows, when this says so */
  when?: (c: C) => boolean;
} & (
  | { type: 'number'; min: number; max: number; step?: number; unit: string; is: number; zero?: string }
  | { type: 'tick'; is: boolean }
  | { type: 'choice'; options: [value: string, name: string, sample: string][]; is: string }
  | { type: 'chars' }
  | { type: 'text'; hint: string }
);

const FIRST = LESSONS[0].chars;
const TEXTS: [string, string, string][] = [
  ['chars', 'Letters', 'K'], ['groups', 'Groups', 'XKRTL'], ['words', 'Words', 'THE'], ['own', 'Your own', 'ABC'], ['calls', 'Callsigns', 'W1AW'],
  ['exchanges', 'Exchanges', '5NN 042'], ['numbers', 'Numbers', '357'], ['prefixes', 'Prefixes', 'VE7'], ['names', 'Names', 'BOB'], ['towns', 'Towns', 'OSLO'], ['shorthand', 'Shorthand', 'QTH'], ['phrases', 'Phrases', 'WX RAIN'],
];
export type What = 'chars' | 'groups' | 'words' | 'own' | 'calls' | 'exchanges' | 'numbers' | 'prefixes' | 'names' | 'towns' | 'shorthand' | 'phrases' | 'contacts';
const picks = (c: { what: What }) => ['chars', 'groups', 'words'].includes(c.what);

export interface ListenSetup {
  what: What; chars: string[]; own: string; group: number; until: 'count' | 'fill' | 'strikes'; count: number;
  charWpm: number; wpm: number; gap: number; noise: number; crashes: boolean; meet: boolean; hints: boolean; blind: boolean;
}
const LISTEN: Field<ListenSetup>[] = [
  { key: 'what', name: 'What you hear', type: 'choice', is: 'chars', options: [...TEXTS, ['contacts', 'Contacts', 'NAME BOB']] },
  { key: 'own', name: 'Your words', type: 'text', hint: 'Words with a space between them', when: (c) => c.what === 'own' },
  { key: 'chars', name: 'Letters', type: 'chars', when: picks },
  { key: 'until', name: 'When it ends', type: 'choice', is: 'count', when: (c) => c.what === 'chars', options: [['count', 'After a number', '20'], ['fill', 'Every key is full', 'FILL'], ['strikes', 'Three misses', '3 X']] },
  { key: 'count', name: 'How many', type: 'number', min: 1, max: 100, unit: '', is: 20, when: (c) => c.what !== 'chars' || c.until === 'count' },
  { key: 'group', name: 'Group length', type: 'number', min: 2, max: 10, unit: 'letters', is: 5, when: (c) => c.what === 'groups' },
  { key: 'charWpm', name: 'Letter speed', type: 'number', min: 10, max: 60, unit: 'wpm', is: 25 },
  { key: 'wpm', name: 'Overall speed', type: 'number', min: 5, max: 60, unit: 'wpm', is: 15 },
  { key: 'gap', name: 'Time between', type: 'number', min: 0, max: 5, step: 0.5, unit: 's', is: 0 },
  { key: 'noise', name: 'Band noise', type: 'number', min: 0, max: 100, step: 5, unit: '%', is: 0 },
  { key: 'crashes', name: 'Static crashes', type: 'tick', is: false },
  { key: 'meet', name: 'Show me the letters first', type: 'tick', is: false, when: (c) => c.what === 'chars' },
  { key: 'hints', name: 'Hints', type: 'tick', is: true, when: (c) => c.what === 'chars' && c.until !== 'strikes' },
  { key: 'blind', name: 'Hide how long it is', type: 'tick', is: false, when: (c) => !['chars', 'contacts'].includes(c.what) },
];

export interface SendSetup { what: What; chars: string[]; own: string; group: number; count: number; codes: 'new' | 'always' | 'never' }
const SEND: Field<SendSetup>[] = [
  { key: 'what', name: 'What you send', type: 'choice', is: 'chars', options: TEXTS },
  { key: 'own', name: 'Your words', type: 'text', hint: 'Words with a space between them', when: (c) => c.what === 'own' },
  { key: 'chars', name: 'Letters', type: 'chars', when: picks },
  { key: 'codes', name: 'Show the code', type: 'choice', is: 'new', options: [['new', 'While it is new', 'A ?'], ['always', 'Always', 'A . _'], ['never', 'Never', 'A']] },
  { key: 'count', name: 'How many', type: 'number', min: 1, max: 100, unit: '', is: 20 },
  { key: 'group', name: 'Group length', type: 'number', min: 2, max: 10, unit: 'letters', is: 5, when: (c) => c.what === 'groups' },
];

export interface GameSetup {
  game: 'fall' | 'fall-key' | 'sprint' | 'climb' | 'word' | 'pairs' | 'echo' | 'pick' | 'square' | 'catch' | 'odd'; chars: string[]; climbs: 'calls' | 'words' | 'exchanges' | 'groups';
  charWpm: number; lives: number; fall: number; every: number; faster: number; seconds: number; penalty: number; start: number; step: number; count: number; length: number;
  pairs: number; misses: number; written: boolean; first: number; sendBack: boolean; fresh: boolean; choices: number; letters: number; size: number; rest: number;
}
const plays = (...games: GameSetup['game'][]) => (c: GameSetup) => games.includes(c.game);
const falls = (c: GameSetup) => c.game === 'fall' || c.game === 'fall-key';
const GAME: Field<GameSetup>[] = [
  { key: 'game', name: 'Game', type: 'choice', is: 'fall', options: [['fall', 'Falling letters', 'E T A'], ['fall-key', 'Knock them out', 'N _ .'], ['sprint', 'Sprint', '60'], ['climb', 'Speed climb', '20 25 30'], ['word', 'Guess the word', 'RADIO'], ['pairs', 'Pairs', 'K K'], ['echo', 'Repeat it', 'E ET ETA'], ['pick', 'Pick the call', 'W1AW ?'], ['square', 'Find the square', 'B4'], ['catch', 'Catch the letter', 'K !'], ['odd', 'Odd one out', 'K K R K']] },
  { key: 'climbs', name: 'What you hear', type: 'choice', is: 'calls', when: plays('climb', 'pick'), options: [['calls', 'Callsigns', 'W1AW'], ['words', 'Words', 'THE'], ['exchanges', 'Exchanges', '5NN 042'], ['groups', 'Groups', 'XKRTL']] },
  { key: 'chars', name: 'Letters', type: 'chars', when: (c) => falls(c) || plays('sprint', 'pairs', 'echo', 'square', 'catch', 'odd')(c) || (plays('climb', 'pick')(c) && c.climbs === 'groups') },
  { key: 'charWpm', name: 'Letter speed', type: 'number', min: 10, max: 60, unit: 'wpm', is: 25, when: plays('fall', 'sprint', 'word', 'pairs', 'echo', 'square', 'catch') },
  { key: 'pairs', name: 'Pairs on the board', type: 'number', min: 2, max: 12, unit: '', is: 6, when: plays('pairs') },
  { key: 'misses', name: 'Wrong turns', type: 'number', min: 1, max: 40, unit: '', is: 12, when: plays('pairs') },
  { key: 'first', name: 'Start with', type: 'number', min: 1, max: 8, unit: 'in a row', is: 1, when: plays('echo') },
  { key: 'choices', name: 'To pick from', type: 'number', min: 2, max: 8, unit: '', is: 4, when: plays('pick', 'odd') },
  { key: 'letters', name: 'Letters in each', type: 'number', min: 1, max: 5, unit: '', is: 1, when: plays('odd') },
  { key: 'size', name: 'Squares across', type: 'number', min: 2, max: 8, unit: '', is: 5, when: plays('square') },
  { key: 'rest', name: 'Time to press', type: 'number', min: 0.3, max: 4, step: 0.1, unit: 's', is: 1.2, when: plays('catch') },
  { key: 'lives', name: 'Lives', type: 'number', min: 1, max: 9, unit: '', is: 3, when: (c) => falls(c) || plays('echo', 'pick', 'catch', 'odd')(c) },
  { key: 'fall', name: 'Time to fall', type: 'number', min: 2, max: 20, step: 0.5, unit: 's', is: 9, when: falls },
  { key: 'every', name: 'New one every', type: 'number', min: 0.5, max: 10, step: 0.5, unit: 's', is: 3, when: falls },
  { key: 'faster', name: 'Speeds up by', type: 'number', min: 0, max: 10, unit: '% each', is: 2, when: (c) => falls(c) || c.game === 'catch' },
  { key: 'seconds', name: 'Length', type: 'number', min: 15, max: 600, step: 15, unit: 's', is: 60, when: plays('sprint', 'square') },
  { key: 'penalty', name: 'A miss costs', type: 'number', min: 0, max: 10, unit: 's', is: 2, when: plays('sprint', 'square') },
  { key: 'start', name: 'Starting speed', type: 'number', min: 10, max: 50, unit: 'wpm', is: 20, when: plays('climb', 'word', 'pick', 'odd') },
  { key: 'step', name: 'Each one right', type: 'number', min: 1, max: 5, unit: 'wpm faster', is: 1, when: plays('climb', 'pick', 'odd') },
  { key: 'count', name: 'How many', type: 'number', min: 5, max: 100, unit: '', is: 25, when: (c) => c.game === 'climb' },
  { key: 'length', name: 'Word length', type: 'number', min: 3, max: 8, unit: 'letters', is: 5, when: plays('word') },
  { key: 'written', name: 'One of each pair is written', type: 'tick', is: false, when: plays('pairs') },
  { key: 'sendBack', name: 'Send it back on the key', type: 'tick', is: false, when: plays('echo') },
  { key: 'fresh', name: 'All new letters each time', type: 'tick', is: false, when: plays('echo') },
];

export interface ContestChoice {
  work: 'run' | 'hunt'; style: Style; places: Places; captions: 'off' | 'start' | 'on';
  wpm: number; callers: number; minutes: number; goal: number; spread: number; tones: number; weakest: number; cuts: number; repeats: number; patience: number; serials: number;
  noise: number; filter: number;
  myPower: number;
  qsb: boolean; qrm: boolean; qrn: boolean; flutter: boolean; lids: boolean; portable: boolean; ramp: boolean; reveal: boolean; byKey: boolean;
}
const runs = (c: ContestChoice) => c.work === 'run';
export const TRADES: [Style, string, string][] = [
  ['serial', 'Numbers', '5NN 001'], ['call', 'Just the call', '5NN'], ['pota', 'State', '5NN BC'], ['zone', 'CQ zone', '5NN 3'], ['power', 'Power', '5NN 100'], ['names', 'Names', 'BOB OH'], ['group', 'Letter groups', '5NN XKR'],
];
const CONTEST: Field<ContestChoice>[] = [
  { key: 'work', name: 'Your side', type: 'choice', is: 'run', options: [['run', 'You call CQ', 'CQ'], ['hunt', 'You answer them', 'CQ ?']] },
  { key: 'style', name: 'What you trade', type: 'choice', is: 'serial', options: TRADES },
  { key: 'places', name: 'Who you hear', type: 'choice', is: 'all', options: [['all', 'Everywhere', 'DX'], ['na', 'North America', 'K VE'], ['eu', 'Europe', 'DL G'], ['pacific', 'Pacific', 'JA VK']] },
  { key: 'captions', name: 'Write out what they send', type: 'choice', is: 'off', options: [['off', 'Never', '?'], ['start', 'First two', '1 2'], ['on', 'Always', 'ABC']] },
  { key: 'wpm', name: 'Speed', type: 'number', min: 10, max: 50, unit: 'wpm', is: 20 },
  { key: 'callers', name: 'Callers', type: 'number', min: 1, max: 12, unit: 'at once', is: 1 },
  { key: 'minutes', name: 'Length', type: 'number', min: 1, max: 60, unit: 'min', is: 10 },
  { key: 'goal', name: 'Stop after', type: 'number', min: 0, max: 100, unit: 'contacts', is: 0, zero: 'Time is up' },
  { key: 'spread', name: 'Speed differences', type: 'number', min: 0, max: 40, unit: '%', is: 12 },
  { key: 'tones', name: 'Pitch differences', type: 'number', min: 0, max: 500, step: 10, unit: 'Hz', is: 150 },
  { key: 'weakest', name: 'Weakest signal', type: 'number', min: 5, max: 100, step: 5, unit: '%', is: 50 },
  { key: 'cuts', name: 'Cut numbers', type: 'number', min: 0, max: 100, step: 10, unit: '% of them', is: 50, when: (c) => c.style === 'serial' || c.style === 'power' },
  { key: 'serials', name: 'Numbers go up to', type: 'number', min: 20, max: 3000, step: 20, unit: '', is: 1200, when: (c) => c.style === 'serial' },
  { key: 'myPower', name: 'Your power', type: 'number', min: 5, max: 1500, step: 5, unit: 'W', is: 100, when: (c) => c.style === 'power' },
  { key: 'repeats', name: 'Ask you again', type: 'number', min: 0, max: 50, unit: '% of them', is: 6 },
  { key: 'patience', name: 'Calls before giving up', type: 'number', min: 1, max: 10, unit: '', is: 4, when: runs },
  { key: 'noise', name: 'Noise', type: 'number', min: 0, max: 100, step: 5, unit: '%', is: 20 },
  { key: 'filter', name: 'Filter', type: 'number', min: 100, max: 1000, step: 50, unit: 'Hz', is: 500 },
  { key: 'qsb', name: 'Fading', type: 'tick', is: false },
  { key: 'qrn', name: 'Static', type: 'tick', is: false },
  { key: 'qrm', name: 'Other stations', type: 'tick', is: false },
  { key: 'flutter', name: 'Flutter', type: 'tick', is: false },
  { key: 'lids', name: 'Rude callers', type: 'tick', is: false, when: runs },
  { key: 'portable', name: 'Calls with /P and /M', type: 'tick', is: false },
  { key: 'ramp', name: 'Speed follows how you do', type: 'tick', is: false },
  { key: 'reveal', name: 'Show the real call when you get it wrong', type: 'tick', is: true },
  { key: 'byKey', name: 'Send by hand', type: 'tick', is: false },
];

export interface Setups { listen: ListenSetup; send: SendSetup; game: GameSetup; contest: ContestChoice }
export type Kind = keyof Setups;
export const FIELDS: { [K in Kind]: Field<Setups[K]>[] } = { listen: LISTEN, send: SEND, game: GAME, contest: CONTEST };
export const KINDS = Object.keys(FIELDS) as Kind[];
export const isKind = (v: unknown): v is Kind => KINDS.includes(v as Kind);

/** Only what can be sent, in capitals. */
export const tidyWords = (text: string): string[] =>
  text.toUpperCase().split(/[\s,;]+/).filter((w) => w && w.length <= 20 && encode(w).skipped.length === 0).slice(0, 200);

/** A whole setup from whatever was saved, anything missing or broken gets its default. */
export function readSetup<K extends Kind>(kind: K, raw: unknown): Setups[K] {
  const from = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const f of FIELDS[kind] as Field<Setups[K]>[]) {
    const v = from[f.key];
    switch (f.type) {
      case 'number': out[f.key] = typeof v === 'number' && v >= f.min && v <= f.max ? v : f.is; break;
      case 'tick': out[f.key] = typeof v === 'boolean' ? v : f.is; break;
      case 'choice': out[f.key] = f.options.some(([o]) => o === v) ? v : f.is; break;
      case 'text': out[f.key] = typeof v === 'string' ? v.slice(0, 2000) : ''; break;
      case 'chars': {
        const list = Array.isArray(v) ? ALL_CHARS.filter((c) => v.includes(c)) : [];
        out[f.key] = list.length ? list : [...FIRST];
      }
    }
  }
  return out as unknown as Setups[K];
}

export type Mode = { [K in Kind]: { id: string; name: string; kind: K; setup: Setups[K] } }[Kind];
export interface Custom {
  /** What each form had in it last time */
  last: Partial<Setups>;
  /** Setups kept under a name */
  modes: Mode[];
}

export function readCustom(raw: unknown): Custom {
  const from = (typeof raw === 'object' && raw !== null ? raw : {}) as { last?: Record<string, unknown>; modes?: unknown };
  const last: Partial<Record<Kind, unknown>> = {};
  for (const k of KINDS) if (from.last && typeof from.last === 'object' && from.last[k]) last[k] = readSetup(k, from.last[k]);
  const modes: Mode[] = [];
  for (const m of Array.isArray(from.modes) ? from.modes.slice(0, 60) : []) {
    if (m && typeof m === 'object' && isKind(m.kind) && typeof m.name === 'string' && /^[\w-]{1,40}$/.test(m.id)) {
      modes.push({ id: m.id, name: m.name.slice(0, 24), kind: m.kind, setup: readSetup(m.kind, m.setup) } as Mode);
    }
  }
  return { last: last as Partial<Setups>, modes };
}

/** What a mode is, short enough for a button. */
export function sampleOf(kind: Kind, setup: Setups[Kind]): string {
  const first = (FIELDS[kind] as Field<Setups[Kind]>[])[0];
  const value = (setup as unknown as Record<string, string>)[first.key];
  if (kind === 'contest') return `${(setup as ContestChoice).wpm} wpm`;
  const { what, chars } = setup as ListenSetup;
  if (what === 'chars' || what === 'groups') return chars.slice(0, 3).join(what === 'chars' ? ' ' : '').replace(/[<>]/g, '');
  return first.type === 'choice' ? (first.options.find(([v]) => v === value)?.[2] ?? '') : '';
}

export const contestSetup = (c: ContestChoice, me: Pick<ContestSetup, 'myCall' | 'myName' | 'myRegion'>): ContestSetup => ({ ...c, noise: c.noise / 100, myPower: String(c.myPower), ...me });
