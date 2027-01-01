import { expect, test } from 'vitest';
import { callsign, makeQso, makeText, prefixOf, uncut, wordsFrom } from '../src/core/content';
import { ALL_CHARS, LESSONS } from '../src/core/course';
import { encode } from '../src/core/morse';
import { empty, isDone, nextLesson, parseProgress, passStep, recordHeard, streak, strength, weight } from '../src/core/progress';
import { seeded } from '../src/core/random';

test('teaches every letter and number exactly once', () => {
  for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') expect(ALL_CHARS.filter((x) => x === c), c).toHaveLength(1);
});
test('only asks for characters that have been taught', () => {
  const known = new Set<string>();
  for (const lesson of LESSONS) {
    lesson.chars.forEach((c) => known.add(c));
    for (const s of lesson.steps) {
      if (s.kind === 'hear' || s.kind === 'send') s.pool.forEach((c) => expect(known.has(c)).toBe(true));
      if (s.kind === 'copy' && s.known) {
        const words = wordsFrom(s.known, s.focus);
        expect(words.length, lesson.title).toBeGreaterThanOrEqual(6);
        words.forEach((w) => [...w].forEach((c) => expect(known.has(c), w).toBe(true)));
      }
    }
  }
});
test('everything it makes up can be sent', () => {
  const r = seeded(2);
  for (let i = 0; i < 300; i++) {
    for (const kind of ['words', 'shorthand', 'calls', 'numbers', 'phrases', 'exchanges'] as const) expect(encode(makeText(kind, r)).skipped).toEqual([]);
    expect(encode(makeQso(r, 'VE7TXK').text).skipped).toEqual([]);
    expect(callsign(r)).toMatch(/^[A-Z0-9]{1,3}\d?[A-Z]{1,3}$/);
  }
});
test('reads prefixes and cut numbers', () => {
  expect(prefixOf('VE7TXK')).toBe('VE7');
  expect(prefixOf('S51ABC')).toBe('S51');
  expect(Number(uncut('TT1'))).toBe(1);
  expect(uncut('5NN')).toBe('599');
});
test('missed letters come back more often', () => {
  const p = empty();
  for (let i = 0; i < 8; i++) {
    recordHeard(p, 'E', true, 0.5);
    recordHeard(p, 'T', false);
  }
  expect(weight(p, 'T')).toBeGreaterThan(3 * weight(p, 'E'));
  expect(strength([true])).toBeLessThan(0.5);
});
test('moves on once every step of a lesson is passed', () => {
  const p = empty();
  const first = LESSONS[0];
  first.steps.forEach((_, i) => {
    expect(nextLesson(p)).toBe(first);
    passStep(p, first, i);
  });
  expect(isDone(p, first)).toBe(true);
  expect(nextLesson(p)).toBe(LESSONS[1]);
});
test('progress survives a round trip and drops junk', () => {
  const p = empty();
  recordHeard(p, 'K', true, 1);
  passStep(p, LESSONS[0], 2);
  p.days['2027-01-01'] = 60;
  expect(parseProgress(JSON.stringify(p))).toEqual(p);
  expect(parseProgress('nope')).toBeNull();
  expect(parseProgress('{"hello":1}')).toBeNull();
  const messy = { version: 1, chars: { K: { heard: 'x', time: -1 }, __proto__: 1 }, lessons: { 'letters-1': [0, 99, 'a'] }, days: { x: 1 }, contests: [{}], topCall: 'fast' };
  expect(parseProgress(JSON.stringify(messy))).toEqual({ ...empty(), chars: { K: { heard: [], sent: [], time: 0 } }, lessons: { 'letters-1': [0] } });
});
test('a streak holds until a whole day is missed', () => {
  const p = empty();
  p.days = { '2026-12-30': 5, '2026-12-31': 5 };
  expect(streak(p, new Date(2027, 0, 1, 8))).toBe(2);
  expect(streak(p, new Date(2027, 0, 2, 8))).toBe(0);
});
test('starts with listening and brings the key in later', () => {
  const sends = (l: (typeof LESSONS)[number]) => l.steps.some((s) => s.kind === 'send' || s.kind === 'sendText');
  const first = LESSONS.findIndex(sends);
  expect(LESSONS[first].id).toBe('first-key');
  expect(LESSONS.slice(0, first).flatMap((l) => l.chars)).toHaveLength(10);
});
