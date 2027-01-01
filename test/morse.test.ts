import { describe, expect, it } from 'vitest';
import { encode, MORSE } from '../src/core/morse';

const code = (text: string) => encode(text).words.map((w) => w.map((s) => s.code).join(' ')).join(' / ');

describe('encode', () => {
  it('sends words in either case', () => {
    expect(code('cq DE')).toBe('-.-. --.- / -.. .');
  });

  it('runs prosigns together as one symbol', () => {
    const { words } = encode('<SK>');
    expect(words).toEqual([[{ text: '<SK>', code: '...-.-' }]]);
  });

  it('ignores extra spaces', () => {
    expect(code('  A   B ')).toBe('.- / -...');
    expect(encode('   ').words).toEqual([]);
  });

  it('skips what it cannot send and says so once', () => {
    const { words, skipped } = encode('A#B# 🙂');
    expect(words.flat().map((s) => s.text)).toEqual(['A', 'B']);
    expect(skipped).toEqual(['#', '🙂']);
  });

  it('has a different code for every character', () => {
    const codes = Object.values(MORSE);
    expect(new Set(codes).size).toBe(codes.length);
  });
});
