import { expect, test } from 'vitest';
import { Bursts, markOf, Wire } from '../src/core/paddle';

const bytes = (s: string) => [...s].map((c) => c.charCodeAt(0));

test('key down and up come through, letters it decoded do not', () => {
  expect(new Wire().take(bytes('\x01\x02E \x01'))).toEqual([{ kind: 'down' }, { kind: 'up' }, { kind: 'down' }]);
});

test('reads the speed out of a report, even in pieces', () => {
  const wire = new Wire();
  expect(wire.take(bytes('\x1eV5 W2'))).toEqual([]);
  expect(wire.take(bytes('8 L30 Y1 J0\x1f'))).toEqual([{ kind: 'report', wpm: 28 }]);
  expect(wire.take(bytes('\x1eJ12\x1f'))).toEqual([]);
});

test('dits and dahs by length', () => {
  for (const wpm of [5, 20, 50]) {
    const dit = 1200 / wpm;
    expect([dit, dit * 1.5, dit * 2.6, dit * 3].map((ms) => markOf(ms, wpm))).toEqual(['.', '.', '-', '-']);
  }
});

function press(b: Bursts, hold: string, keys: string[]) {
  b.key(hold, true);
  for (const k of keys) {
    expect(b.key(k, true).ours).toBe(true);
    b.key(k, false);
  }
  return b.key(hold, false);
}

test('keyboard codes turn into dits, dahs and rests', () => {
  const b = new Bursts();
  expect(press(b, 'F18', ['Digit2', 'Digit0'])).toEqual({ ours: true, wpm: 20 });
  expect(press(b, 'F17', ['KeyA', 'Digit0', 'Digit6'])).toEqual({ ours: true, mark: '.', quiet: 1 });
  expect(press(b, 'F17', ['KeyB', 'Digit0', 'KeyI'])).toEqual({ ours: true, mark: '-', quiet: 3 });
  expect(press(b, 'F16', ['KeyA', 'Digit0', 'Digit6'])).toEqual({ ours: true });
  expect(b.key('KeyA', true)).toEqual({ ours: false });
});

test('works out the speed from the rests when it came too late to hear it', () => {
  const b = new Bursts();
  press(b, 'F17', ['KeyA', 'KeyZ', 'KeyZ']);
  expect(press(b, 'F17', ['KeyA', 'Digit0', 'Digit4']).quiet).toBe(1);
  expect(press(b, 'F17', ['KeyA', 'Digit0', 'KeyC']).quiet).toBe(3);
});
