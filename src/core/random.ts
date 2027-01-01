/** Small seeded generator, so the tests can repeat a run exactly. */
export type Random = () => number;

export function seeded(seed: number): Random {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const between = (r: Random, min: number, max: number) => min + r() * (max - min);
export const pick = <T>(r: Random, list: readonly T[]): T => list[Math.floor(r() * list.length)];

export function pickWeighted<T>(r: Random, list: readonly T[], weight: (item: T) => number): T {
  const weights = list.map(weight);
  let left = r() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < list.length; i++) {
    left -= weights[i];
    if (left < 0) return list[i];
  }
  return list[list.length - 1];
}
