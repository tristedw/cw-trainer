import { expect, test } from 'vitest';
import { contestSetup, FIELDS, KINDS, readCustom, readSetup, sampleOf, tidyWords } from '../src/core/custom';
import { empty, parseProgress } from '../src/core/progress';

test('a blank setup gets every default', () => {
  for (const kind of KINDS) {
    const s = readSetup(kind, undefined) as unknown as Record<string, unknown>;
    expect(Object.keys(s).sort()).toEqual(FIELDS[kind].map((f) => f.key as string).sort());
    expect(Object.values(s)).not.toContain(undefined);
  }
});
test('broken values fall back and good ones stay', () => {
  const s = readSetup('listen', { what: 'nope', chars: ['K', 'M', 'nope'], charWpm: 999, wpm: 30, hints: false, noise: 'loud' });
  expect(s).toMatchObject({ what: 'chars', charWpm: 25, wpm: 30, hints: false, noise: 0 });
  expect([...s.chars].sort()).toEqual(['K', 'M']);
});
test('your own words are cleaned up', () => {
  expect(tidyWords(' cq test, ve7txk; n\u00e4h ')).toEqual(['CQ', 'TEST', 'VE7TXK']);
});
test('saved modes go through an export and back', () => {
  const p = empty();
  p.custom.modes.push({ id: 'a1', name: 'Digits', kind: 'listen', setup: readSetup('listen', { chars: ['1', '2'] }) });
  p.custom.last.contest = readSetup('contest', { work: 'hunt', wpm: 33 });
  expect(parseProgress(JSON.stringify(p))?.custom).toEqual(p.custom);
});
test('junk modes are dropped', () => {
  expect(readCustom({ modes: [null, { id: '../x', name: 'a', kind: 'listen' }, { id: 'ok', name: 'b', kind: 'what' }], last: 4 })).toEqual({ last: {}, modes: [] });
});
test('a contest choice turns into a contest', () => {
  const c = contestSetup(readSetup('contest', { noise: 40, style: 'power', myPower: 5 }), { myCall: 'VE7ABC', myName: 'SAM', myRegion: 'BC' });
  expect(c).toMatchObject({ noise: 0.4, myPower: '5', myCall: 'VE7ABC', style: 'power' });
  expect(sampleOf('contest', readSetup('contest', { wpm: 22 }))).toBe('22 wpm');
});
