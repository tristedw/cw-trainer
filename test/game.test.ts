import { expect, test } from 'vitest';
import { ALL_COUNTRIES, callsign, countryOf, regionFor, wordOfTheDay } from '../src/core/content';
import { LESSONS } from '../src/core/course';
import { collect, earn, fill, headStart, pace, points, rank, RANKS, stars } from '../src/core/game';
import { empty, parseProgress, passStep, recordHeard } from '../src/core/progress';
import { seeded } from '../src/core/random';

const now = new Date(2027, 0, 1, 12);

test('ranks climb and top out', () => {
  expect(rank(0)).toMatchObject({ name: 'Listener', next: 'Novice', left: 300 });
  expect(rank(300).name).toBe('Novice');
  expect(rank(1e9)).toMatchObject({ name: RANKS[RANKS.length - 1][0], next: undefined, part: 1 });
});
test('a letter fills in a few quick answers and drains on a miss', () => {
  let level = 0;
  let n = 0;
  while (level < 1) (level = fill(level, true, 1, false)), n++;
  expect(n).toBe(3);
  expect(fill(0.5, false, 1, false)).toBe(0.25);
  expect(fill(0.5, true, 1, true)).toBeCloseTo(0.6);
});
test('only solid letters get a head start', () => {
  const p = empty();
  for (let i = 0; i < 10; i++) recordHeard(p, 'E', true, 1);
  expect(headStart(p, 'E', false)).toBeGreaterThan(0.5);
  expect(headStart(p, 'E', true)).toBe(0);
  expect(headStart(p, 'T', false)).toBe(0);
});
test('runs and speed pay more than hints', () => {
  expect(points(10, 0.5)).toBeGreaterThan(points(0, 5));
  expect(points(10, 0.5, true)).toBeLessThan(points(0, 5));
  expect([0.5, 0.9, 1].map(stars)).toEqual([1, 2, 3]);
});
test('badges are handed out once', () => {
  const p = empty();
  LESSONS[0].steps.forEach((_, i) => passStep(p, LESSONS[0], i, 3));
  expect(collect(p, now).map((b) => b.id)).toEqual(['first']);
  expect(collect(p, now)).toEqual([]);
});
test('game progress survives a round trip', () => {
  const p = empty();
  earn(p, 40, now);
  passStep(p, LESSONS[0], 1, 2);
  passStep(p, LESSONS[0], 1, 1);
  p.countries.Japan = 'JA1ABC';
  p.games.fall = 12;
  collect(p, now);
  expect(p.stars[LESSONS[0].id][1]).toBe(2);
  expect(parseProgress(JSON.stringify(p))).toEqual(p);
});
test('falling letters speed up but stay possible', () => {
  expect(pace(40).every).toBeLessThan(pace(0).every);
  expect(pace(1e4)).toEqual({ every: 0.9, fall: 3.5 });
});
test('everyone is from somewhere', () => {
  const r = seeded(9);
  for (let i = 0; i < 300; i++) {
    const call = callsign(r);
    expect(ALL_COUNTRIES).toContain(countryOf(call));
    expect(regionFor(call, r)).toMatch(/^[A-Z]{2}$/);
  }
  expect(countryOf('VE7TXK')).toBe('Canada');
  expect(countryOf('KH6ABC')).toBe('Hawaii');
  expect(wordOfTheDay(seeded(20270101))).toBe(wordOfTheDay(seeded(20270101)));
});
