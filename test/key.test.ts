import { expect, test } from 'vitest';
import { critique, KeyReader, Keyer, type Keyed } from '../src/core/key';
import { encode } from '../src/core/morse';
import { schedule, timing } from '../src/core/timing';

function keyIn(text: string, wpm: number, startWpm = wpm, slop = 0) {
  const s = schedule(encode(text).words, timing({ charWpm: wpm, overallWpm: wpm }));
  let out = '';
  const chars: Keyed[] = [];
  const reader = new KeyReader(startWpm, (c) => ((out += c.text), chars.push(c)), () => (out += ' '));
  s.marks.forEach((m, i) => {
    const late = (i % 2 ? 1 : -1) * slop * (1.2 / wpm);
    reader.down(m.start);
    reader.up(m.end + late);
  });
  reader.tick(s.duration + 10);
  return { out: out.trim(), chars };
}

test('reads clean keying back', () => {
  expect(keyIn('CQ TEST VE7TXK 599', 20).out).toBe('CQ TEST VE7TXK 599');
});
test('puts up with sloppy marks', () => {
  expect(keyIn('PARIS QRL?', 15, 15, 0.25).out).toBe('PARIS QRL?');
});
test('follows a slower fist than expected', () => {
  expect(keyIn('NAME IS BOB', 12, 16).out).toBe('NAME IS BOB');
});
test('reads prosigns', () => {
  expect(keyIn('<SK>', 18).out).toBe('<SK>');
});
test('ignores contact bounce', () => {
  const got: string[] = [];
  const r = new KeyReader(20, (c) => got.push(c.text));
  r.down(0);
  r.up(0.005);
  r.down(0.01);
  r.up(0.07);
  r.tick(2);
  expect(got).toEqual(['E']);
});
test('says what to fix', () => {
  const k = (marks: [number, number][], code: string) => critique({ text: '', code, start: 0, end: 1, marks: marks.map(([start, end]) => ({ start, end })) });
  expect(k([[0, 0.1], [0.2, 0.5]], '.-')).toBe('');
  expect(k([[0, 0.1], [0.2, 0.4]], '.-')).toMatch(/longer/);
  expect(k([[0, 0.1], [0.4, 0.7]], '.-')).toMatch(/gaps/);
});

test('squeezing both paddles alternates', () => {
  const sent: number[] = [];
  let then: (() => void) | undefined;
  const keyer = new Keyer(() => 1, (s) => sent.push(s), (_, next) => (then = next));
  keyer.press('dah');
  keyer.press('dit');
  then!();
  then!();
  keyer.release('dit');
  keyer.release('dah');
  then!();
  then!();
  expect(sent).toEqual([3, 1, 3]);
});
