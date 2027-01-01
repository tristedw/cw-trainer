import { MORSE } from './morse';

const BY_CODE = new Map(Object.entries(MORSE).map(([text, code]) => [code, text]));
BY_CODE.set('-...-', '<BT>').set('.-.-.', '<AR>').set('...-.-', '<SK>');

export const readCode = (code: string): string => BY_CODE.get(code) ?? '*';

/**
 * Where a half sent letter stands against what was asked for. Nothing here
 * looks at time. 'maybe' is a whole letter that could still turn into a longer
 * one, which only happens when several letters are fine.
 */
export type Standing = 'more' | 'maybe' | 'done' | 'wrong';

export function standing(code: string, wanted: string[]): Standing {
  const whole = wanted.includes(code);
  const longer = wanted.some((w) => w.length > code.length && w.startsWith(code));
  return whole ? (longer ? 'maybe' : 'done') : longer ? 'more' : 'wrong';
}
