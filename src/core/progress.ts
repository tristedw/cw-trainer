import { ALL_COUNTRIES } from './content';
import { ALL_CHARS, LESSONS, type Lesson } from './course';
import { readCustom, type Custom } from './custom';

const RECENT = 12;

export interface CharStats {
  /** Last few answers by ear, newest last */
  heard: boolean[];
  /** Same for keying it */
  sent: boolean[];
  /** Running average seconds to answer */
  time: number;
}

export interface ContestResult {
  at: number;
  qsos: number;
  score: number;
  wpm: number;
  callers: number;
  minutes: number;
}

export interface Progress {
  version: 1;
  chars: Record<string, CharStats>;
  /** Steps passed in each lesson */
  lessons: Record<string, number[]>;
  /** Seconds practiced, by local date */
  days: Record<string, number>;
  contests: ContestResult[];
  /** Fastest callsign copied in the climb */
  topCall: number;
  xp: number;
  /** XP by local date, for the daily goal */
  xpDays: Record<string, number>;
  /** Stars for each step of each lesson, 0 to 3 */
  stars: Record<string, number[]>;
  /** Most in a row */
  combo: number;
  /** Badge id to the time it was earned */
  badges: Record<string, number>;
  /** Country to the first call worked there */
  countries: Record<string, string>;
  /** Best score in each arcade game */
  games: Record<string, number>;
  /** Speed the word of the day was solved at, 0 for a miss */
  words: Record<string, number>;
  /** The custom modes, kept here so they go along with an export */
  custom: Custom;
}

export const empty = (): Progress => ({ version: 1, chars: {}, lessons: {}, days: {}, contests: [], topCall: 0, xp: 0, xpDays: {}, stars: {}, combo: 0, badges: {}, countries: {}, games: {}, words: {}, custom: { last: {}, modes: [] } });

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const bools = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === 'boolean').slice(-RECENT) : []);

/** Reads saved or imported progress. Null means it isn't progress at all,
 * anything broken inside it is dropped. */
export function parseProgress(json: string | null): Progress | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json ?? '');
  } catch {
    return null;
  }
  if (!isObject(raw) || raw.version !== 1) return null;
  const p = empty();
  if (isObject(raw.chars)) {
    for (const char of ALL_CHARS) {
      const c = raw.chars[char];
      if (isObject(c)) p.chars[char] = { heard: bools(c.heard), sent: bools(c.sent), time: isCount(c.time) ? c.time : 0 };
    }
  }
  if (isObject(raw.lessons)) {
    for (const { id, steps } of LESSONS) {
      const done = raw.lessons[id];
      if (Array.isArray(done)) p.lessons[id] = [...new Set(done.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < steps.length))];
    }
  }
  if (isObject(raw.days)) {
    for (const [day, s] of Object.entries(raw.days)) if (/^\d{4}-\d\d-\d\d$/.test(day) && isCount(s)) p.days[day] = s;
  }
  if (Array.isArray(raw.contests)) {
    for (const c of raw.contests) {
      if (isObject(c) && [c.at, c.qsos, c.score, c.wpm, c.callers, c.minutes].every(isCount)) {
        const { at, qsos, score, wpm, callers, minutes } = c as unknown as ContestResult;
        p.contests.push({ at, qsos, score, wpm, callers, minutes });
      }
    }
  }
  for (const key of ['topCall', 'xp', 'combo'] as const) {
    const v = raw[key];
    if (isCount(v)) p[key] = v;
  }
  for (const key of ['xpDays', 'badges', 'games', 'words'] as const) {
    const list = raw[key];
    if (isObject(list)) for (const [name, v] of Object.entries(list)) if (/^[\w-]{1,40}$/.test(name) && name !== '__proto__' && isCount(v)) p[key][name] = v;
  }
  if (isObject(raw.stars)) {
    for (const { id, steps } of LESSONS) {
      const list = raw.stars[id];
      if (Array.isArray(list)) p.stars[id] = steps.map((_, i) => (isCount(list[i]) ? Math.min(3, Math.floor(list[i])) : 0));
    }
  }
  if (isObject(raw.countries)) {
    for (const name of ALL_COUNTRIES) {
      const call = raw.countries[name];
      if (typeof call === 'string') p.countries[name] = call.slice(0, 12);
    }
  }
  p.custom = readCustom(raw.custom);
  return p;
}

const stats = (p: Progress, char: string) => (p.chars[char] ??= { heard: [], sent: [], time: 0 });

export function recordHeard(p: Progress, char: string, right: boolean, seconds?: number): void {
  const c = stats(p, char);
  c.heard = [...c.heard, right].slice(-RECENT);
  // a long wait means they walked away
  if (right && seconds !== undefined && seconds < 10) c.time = c.time ? c.time * 0.7 + seconds * 0.3 : seconds;
}

export function recordSent(p: Progress, char: string, right: boolean): void {
  const c = stats(p, char);
  c.sent = [...c.sent, right].slice(-RECENT);
}

/** 0 to 1. Takes a handful of answers to get anywhere near 1. */
export function strength(list: readonly boolean[] | undefined): number {
  if (!list?.length) return 0;
  return list.filter(Boolean).length / Math.max(list.length, 6);
}

/** How often to bring a character up. The ones being missed come back most. */
export const weight = (p: Progress, char: string): number => {
  const slow = Math.min(Math.max((p.chars[char]?.time ?? 0) - 1, 0), 2) / 2;
  return 1 + 4 * (1 - strength(p.chars[char]?.heard)) + slow;
};

export const seen = (p: Progress): string[] => ALL_CHARS.filter((c) => p.chars[c]?.heard.length);

export const isDone = (p: Progress, lesson: Lesson): boolean => (p.lessons[lesson.id]?.length ?? 0) >= lesson.steps.length;
export const nextStep = (p: Progress, lesson: Lesson): number => {
  const i = lesson.steps.findIndex((_, n) => !p.lessons[lesson.id]?.includes(n));
  return i < 0 ? 0 : i;
};
export const nextLesson = (p: Progress): Lesson | undefined => LESSONS.find((l) => !isDone(p, l));

export function passStep(p: Progress, lesson: Lesson, step: number, stars = 1): void {
  const list = (p.stars[lesson.id] ??= lesson.steps.map(() => 0));
  list[step] = Math.max(list[step] ?? 0, stars);
  p.lessons[lesson.id] = [...new Set([...(p.lessons[lesson.id] ?? []), step])];
}

export const dayKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Days in a row, counting today or yesterday as the end of it. */
export function streak(p: Progress, today: Date): number {
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
  if (!p.days[dayKey(day)]) day.setDate(day.getDate() - 1);
  let n = 0;
  while (p.days[dayKey(day)]) {
    n++;
    day.setDate(day.getDate() - 1);
  }
  return n;
}
