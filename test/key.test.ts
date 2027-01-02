import { expect, test } from 'vitest';
import { Copybook, readCode, restAfter, splits, standing } from '../src/core/key';

test('reads letters, signs and nonsense', () => {
  expect(['-.-.', '.', '-...-', '......'].map(readCode)).toEqual(['C', 'E', '<BT>', '*']);
});

test('a letter is done on its last dit or dah, without waiting', () => {
  expect(['-', '-.', '-.-', '-.-.'].map((c) => standing(c, ['-.-.']))).toEqual(['more', 'more', 'more', 'done']);
});

test('the first wrong one is wrong straight away', () => {
  expect(standing('.', ['-.-.'])).toBe('wrong');
  expect(standing('-.-.-', ['-.-.'])).toBe('wrong');
});

test('with a few letters to pick from, a short one can still grow', () => {
  expect(standing('.', ['.', '.-'])).toBe('maybe');
  expect(standing('.-', ['.', '.-'])).toBe('done');
  expect(standing('-', ['.', '.-'])).toBe('wrong');
});

test('where one letter ends and the next begins', () => {
  // slow taps inside a letter stay together
  expect(splits('.', '.', ['...'], ['-'], 9)).toBe(false);
  // run together, but the next one starts like this
  expect(splits('....', '.', ['....'], ['.'], 0.5)).toBe(true);
  // one dit too many
  expect(splits('...', '.', ['...'], ['-'], 0.5)).toBe(false);
  // a wrong one ends with a normal gap
  expect(splits('..', '-', ['...-'], ['.'], 1)).toBe(false);
  expect(splits('.-', '-', ['...'], ['-'], 3)).toBe(true);
});

test('waits longest in the middle of a letter', () => {
  expect(restAfter('-.', ['-.-.'], 60)).toBeGreaterThan(restAfter('..', ['-.-.'], 60));
  expect(restAfter('-.-.', ['-.-.'], 60)).toBe(300);
});

const THE = ['-', '....', '.'];
test('a wrong letter does not hold up the rest', () => {
  const b = new Copybook(THE);
  expect([b.take('-'), b.take('...'), b.take('.')].map((x) => x.good)).toEqual([true, false, true]);
  expect([b.done, b.wrong]).toEqual([true, 1]);
});
test('sending it again fixes it', () => {
  const b = new Copybook(THE);
  b.take('-');
  b.take('...');
  expect(b.take('....')).toEqual({ index: 1, good: true });
  expect(b.take('.')).toEqual({ index: 2, good: true });
  expect(b.wrong).toBe(0);
});
test('two letters run into one only cost those two', () => {
  const b = new Copybook(['-.', '.-', '--', '.']);
  b.take('-..-');
  expect(b.take('--')).toEqual({ index: 2, good: true });
  b.take('.');
  expect([b.done, b.wrong]).toEqual([true, 2]);
});
