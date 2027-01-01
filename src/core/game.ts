import { ALL_CHARS, LESSONS } from './course';
import { dayKey, isDone, streak, strength, type Progress } from './progress';

export const RANKS: readonly [name: string, xp: number][] = [
  ['Listener', 0],
  ['Novice', 300],
  ['Operator', 1000],
  ['Ragchewer', 2500],
  ['Brass pounder', 5000],
  ['DXer', 9000],
  ['Contester', 15000],
  ['Pileup runner', 25000],
  ['Elmer', 40000],
];

export function rank(xp: number) {
  const at = RANKS.filter(([, need]) => xp >= need).length - 1;
  const next = RANKS[at + 1];
  return { name: RANKS[at][0], next: next?.[0], left: next ? next[1] - xp : 0, part: next ? (xp - RANKS[at][1]) / (next[1] - RANKS[at][1]) : 1 };
}

/** XP for a right answer. Being quick and being on a run both pay, leaning on hints doesn't. */
export const points = (combo: number, seconds?: number, helped = false): number =>
  helped ? 2 : 10 + Math.min(combo, 10) + (seconds !== undefined && seconds < 1 ? 5 : 0);

export const stars = (share: number): number => (share >= 0.95 ? 3 : share >= 0.85 ? 2 : 1);

/** How much one answer fills a letter. Four or five quick ones does it. */
export function fill(level: number, right: boolean, seconds: number, helped: boolean): number {
  if (!right) return Math.max(0, level - 0.25);
  return Math.min(1, level + (helped ? 0.1 : seconds < 1.5 ? 0.34 : seconds < 3 ? 0.26 : 0.2));
}

/** Where a letter starts. Ones you already have solid only need a reminder. */
export const headStart = (p: Progress, char: string, isNew: boolean): number => (!isNew && strength(p.chars[char]?.heard) > 0.8 ? 0.67 : 0);

export interface Badge {
  id: string;
  name: string;
  how: string;
  earned: (p: Progress, now: Date) => boolean;
}

const good = (p: Progress) => p.contests.reduce((sum, c) => sum + c.qsos, 0);
const heardWell = (p: Progress, chars: string[]) => chars.every((c) => strength(p.chars[c]?.heard) >= 0.8);

export const BADGES: readonly Badge[] = [
  { id: 'first', name: 'On the air', how: 'Finish your first lesson', earned: (p) => LESSONS.some((l) => isDone(p, l)) },
  { id: 'combo-25', name: 'Solid copy', how: '25 right in a row', earned: (p) => p.combo >= 25 },
  { id: 'combo-100', name: 'Arm chair copy', how: '100 right in a row', earned: (p) => p.combo >= 100 },
  { id: 'days-3', name: 'Regular', how: 'Practice 3 days in a row', earned: (p, now) => streak(p, now) >= 3 },
  { id: 'days-7', name: 'Net control', how: 'Practice 7 days in a row', earned: (p, now) => streak(p, now) >= 7 },
  { id: 'days-30', name: 'Every night on forty', how: 'Practice 30 days in a row', earned: (p, now) => streak(p, now) >= 30 },
  { id: 'alphabet', name: 'A to Z', how: 'Hear every letter right 8 times in 10', earned: (p) => heardWell(p, [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']) },
  { id: 'all', name: 'Full table', how: 'Same again with numbers and punctuation', earned: (p) => heardWell(p, ALL_CHARS) },
  { id: 'key', name: 'Good fist', how: 'Send 20 characters right 8 times in 10', earned: (p) => ALL_CHARS.filter((c) => strength(p.chars[c]?.sent) >= 0.8).length >= 20 },
  { id: 'stars', name: 'Five by nine', how: 'Get three stars on 20 steps', earned: (p) => Object.values(p.stars).flat().filter((s) => s === 3).length >= 20 },
  { id: 'word', name: 'Word at 32', how: 'Get the word of the day at 32 wpm or faster', earned: (p) => Object.values(p.words).some((w) => w >= 32) },
  { id: 'call-30', name: 'Quick ears', how: 'Copy a callsign at 30 wpm', earned: (p) => p.topCall >= 30 },
  { id: 'qso-1', name: 'First contact', how: 'Log a good contact', earned: (p) => good(p) >= 1 },
  { id: 'qso-100', name: 'Hundred in the log', how: 'Log 100 good contacts', earned: (p) => good(p) >= 100 },
  { id: 'pileup', name: 'Pileup tamer', how: 'Log 15 in one run with 4 or more calling', earned: (p) => p.contests.some((c) => c.callers >= 4 && c.qsos >= 15) },
  { id: 'dx-10', name: 'Ten countries', how: 'Work stations in 10 countries', earned: (p) => Object.keys(p.countries).length >= 10 },
  { id: 'dx-25', name: 'Twenty five countries', how: 'Work stations in 25 countries', earned: (p) => Object.keys(p.countries).length >= 25 },
];

/** Hands out anything newly earned and returns it. */
export function collect(p: Progress, now: Date): Badge[] {
  const fresh = BADGES.filter((b) => !p.badges[b.id] && b.earned(p, now));
  fresh.forEach((b) => (p.badges[b.id] = now.getTime()));
  return fresh;
}

export function earn(p: Progress, xp: number, now: Date): void {
  p.xp += xp;
  const day = dayKey(now);
  p.xpDays[day] = (p.xpDays[day] ?? 0) + xp;
}

/** Falling letters: quicker and closer together as the score climbs. */
export function pace(cleared: number): { every: number; fall: number } {
  const wave = Math.floor(cleared / 8);
  return { every: Math.max(0.9, 3 * 0.88 ** wave), fall: Math.max(3.5, 11 * 0.92 ** wave) };
}

/** Word of the day. Each wrong guess slows it down. */
export const WORD_SPEEDS = [40, 32, 26, 20, 15, 10] as const;
