import { expect, test } from 'vitest';
import { lineUp } from '../src/core/compare';
import { lookalike } from '../src/core/content';
import { seeded } from '../src/core/random';

const show = (got: string, want: string) => {
  const fits = lineUp(got, want);
  const mark = (ok: boolean[]) => ok.map((x) => (x ? '=' : '!')).join('');
  return [mark(fits.got), mark(fits.want)];
};

test('marks only the letters that differ', () => {
  expect(show('LU8GTX', 'LU8GTE')).toEqual(['=====!', '=====!']);
  expect(show('VE7XK', 'VE7TXK')).toEqual(['=====', '===!==']);
  expect(show('K11ABC', 'K1ABC')[1]).toBe('=====');
  expect(show('', 'E')).toEqual(['', '!']);
});

test('lookalikes keep their length and keep numbers as numbers', () => {
  const r = seeded(7);
  for (let i = 0; i < 200; i++) expect(lookalike('VE7TXK', r)).toMatch(/^[A-Z]{2}\d[A-Z]{3}$/);
});
