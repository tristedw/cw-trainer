import { describe, expect, it } from 'vitest';
import { DEFAULTS, parseSettings } from '../src/settings';

describe('parseSettings', () => {
  it('starts from the defaults', () => {
    expect(parseSettings(null)).toEqual(DEFAULTS);
  });

  it.each(['{nope', 'null', '[]', '42'])('survives junk in storage: %s', (json) => {
    expect(parseSettings(json)).toEqual(DEFAULTS);
  });

  it('keeps good fields and replaces bad ones', () => {
    expect(parseSettings('{"text":"TEST","charWpm":30,"pitch":99999}')).toEqual({
      ...DEFAULTS, text: 'TEST', charWpm: 30,
    });
  });

  it('keeps overall speed at or under letter speed', () => {
    expect(parseSettings('{"charWpm":20,"overallWpm":40}').overallWpm).toBe(20);
  });
});
