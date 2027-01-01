import { expect, test } from 'vitest';
import { readCode, standing } from '../src/core/key';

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
