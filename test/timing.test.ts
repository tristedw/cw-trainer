import { describe, expect, it } from 'vitest';
import { encode } from '../src/core/morse';
import { schedule, timing } from '../src/core/timing';

describe('timing', () => {
  it('uses 1:3:7 spacing when both speeds match', () => {
    const t = timing({ charWpm: 20, overallWpm: 20 });
    expect(t.dit).toBeCloseTo(0.06);
    expect(t.dah).toBeCloseTo(0.18);
    expect(t.charGap).toBeCloseTo(0.18);
    expect(t.wordGap).toBeCloseTo(0.42);
  });

  it.each([
    [20, 20],
    [25, 10],
    [25, 5],
    [18, 13],
    [40, 35],
  ])('sends PARIS at the overall speed, letters at %i and overall %i', (charWpm, overallWpm) => {
    const t = timing({ charWpm, overallWpm });
    const { duration } = schedule(encode('PARIS').words, t);
    expect(duration + t.wordGap).toBeCloseTo(60 / overallWpm, 9);
  });

  it('only stretches the gaps', () => {
    const slow = timing({ charWpm: 25, overallWpm: 5 });
    const fast = timing({ charWpm: 25, overallWpm: 25 });
    expect(slow.dit).toBe(fast.dit);
    expect(slow.elementGap).toBe(fast.elementGap);
    expect(slow.charGap).toBeGreaterThan(fast.charGap);
  });

  it('never squeezes gaps below standard', () => {
    expect(timing({ charWpm: 15, overallWpm: 30 })).toEqual(timing({ charWpm: 15, overallWpm: 15 }));
  });

  it('rejects speeds that make no sense', () => {
    expect(() => timing({ charWpm: 0, overallWpm: 0 })).toThrow(RangeError);
    expect(() => timing({ charWpm: NaN, overallWpm: 10 })).toThrow(RangeError);
  });
});

describe('schedule', () => {
  it('puts marks where the key goes down', () => {
    const { marks, symbols } = schedule(encode('AE T').words, {
      dit: 1, dah: 3, elementGap: 1, charGap: 3, wordGap: 7,
    });
    expect(marks).toEqual([
      { start: 0, end: 1 },
      { start: 2, end: 5 },
      { start: 8, end: 9 },
      { start: 16, end: 19 },
    ]);
    expect(symbols.map((s) => s.text)).toEqual(['A', 'E', 'T']);
  });

  it('handles an empty message', () => {
    expect(schedule([], timing({ charWpm: 20, overallWpm: 20 }))).toEqual({ marks: [], symbols: [], duration: 0 });
  });
});
