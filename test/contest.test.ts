import { expect, test } from 'vitest';
import { Contest, matchCall, parseMessage, type ContestSetup } from '../src/core/contest';
import { seeded } from '../src/core/random';

const setup: ContestSetup = { myCall: 'VE7TXK', style: 'serial', myName: 'TRISTAN', myRegion: 'BC', wpm: 25, minutes: 10, callers: 1, noise: 0, qrm: false, qrn: false, qsb: false, flutter: false, lids: false };

/** Runs the clock until someone says something. */
function listen(c: Contest, from: number, seconds = 20): { heard: string[]; now: number } {
  for (let t = from; t < from + seconds; t += 0.05) {
    const out = c.tick(t);
    if (out.length) {
      const heard = out.map((o) => o.text);
      const until = t + 2;
      for (; t < until; t += 0.05) heard.push(...c.tick(t).map((o) => o.text));
      return { heard, now: t + 2 };
    }
  }
  return { heard: [], now: from + seconds };
}

test('matches partial and busted calls', () => {
  expect(matchCall('VE7TXK', 'VE7TXK')).toBe('exact');
  for (const part of ['VE7', '7TX?', 'VE7?', 'VE?XK', 'VE7TXX', 'K?']) expect(matchCall(part, 'VE7TXK'), part).toBe('close');
  for (const part of ['W1', 'K1ABC', '?', 'VE3ABC']) expect(matchCall(part, 'VE7TXK'), part).toBe('no');
});

test('understands our messages', () => {
  expect(parseMessage('CQ TEST VE7TXK')).toMatchObject({ open: true, exchange: false });
  expect(parseMessage('K1ABC 5NN 001')).toMatchObject({ calls: ['K1ABC'], exchange: true });
  expect(parseMessage('K1ABC 5NN TT1')).toMatchObject({ calls: ['K1ABC'], exchange: true });
  expect(parseMessage('NR?')).toMatchObject({ again: true, calls: [] });
  expect(parseMessage('TU VE7TXK')).toMatchObject({ thanks: true });
});

test('works stations from CQ to log', () => {
  const c = new Contest(setup, seeded(3));
  let now = 1;
  c.sent('CQ TEST VE7TXK', now);
  for (let i = 0; i < 20; i++) {
    let r = listen(c, now);
    const call = r.heard[0];
    c.sent(`${call} 5NN 00${i}`, r.now);
    r = listen(c, r.now);
    if (/\?$/.test(r.heard[0])) {
      c.sent('5NN 001', r.now);
      r = listen(c, r.now);
    }
    const nr = r.heard[0].split(' ').pop()!;
    expect(c.logQso(call, nr, r.now).status).toBe('ok');
    now = r.now;
    c.sent('TU VE7TXK', now);
  }
  expect(c.score.qsos).toBe(20);
  expect(c.score.total).toBe(20 * c.score.multipliers);
  expect(c.serial).toBe(21);
});

test('a station corrects a busted call, and logging it wrong does not count', () => {
  const c = new Contest(setup, seeded(8));
  c.sent('CQ TEST VE7TXK', 0);
  const first = listen(c, 0);
  const call = first.heard[0];
  const busted = call.slice(0, -1) + (call.endsWith('E') ? 'T' : 'E');
  c.sent(`${busted} 5NN 001`, first.now);
  const fix = listen(c, first.now);
  expect(fix.heard[0]).toContain(`${call} ${call} 5NN`);
  const nr = fix.heard[0].split(' ').pop()!;
  expect(c.logQso(busted, nr, fix.now)).toMatchObject({ status: 'call' });
  expect(c.logQso(call, '9999', fix.now)).toMatchObject({ status: 'number' });
  expect(c.logQso(call, nr, fix.now)).toMatchObject({ status: 'dupe' });
  expect(c.score.qsos).toBe(0);
});

test('stays quiet until called, and gives up when ignored', () => {
  const c = new Contest(setup, seeded(1));
  expect(listen(c, 0, 30).heard).toEqual([]);
  c.sent('CQ TEST VE7TXK', 30);
  let calls = 0;
  for (let t = 30; t < 200; t += 0.05) calls += c.tick(t).length;
  expect(calls).toBeGreaterThan(1);
  expect(calls).toBeLessThan(8);
});

test('a pileup brings more than one, and only the one we pick comes back', () => {
  const c = new Contest({ ...setup, callers: 5 }, seeded(5));
  c.sent('CQ TEST VE7TXK', 0);
  const pile = listen(c, 0);
  expect(pile.heard.length).toBeGreaterThan(2);
  c.sent(`${pile.heard[0]} 5NN 001`, pile.now);
  expect(listen(c, pile.now).heard).toHaveLength(1);
});

test.each(['pota', 'names'] as const)('trades %s exchanges', (style) => {
  const c = new Contest({ ...setup, style }, seeded(4));
  expect(c.mine()).toBe(style === 'pota' ? '5NN BC' : 'TRISTAN BC');
  let now = 0;
  c.sent('CQ TEST VE7TXK', now);
  for (let i = 0; i < 5; i++) {
    let r = listen(c, now);
    const call = r.heard[0];
    c.sent(`${call} ${c.mine()}`, r.now);
    r = listen(c, r.now);
    if (/\?$/.test(r.heard[0])) {
      c.sent(c.mine(), r.now);
      r = listen(c, r.now);
    }
    expect(c.logQso(call, r.heard[0].replace(/^R /, ''), r.now), r.heard[0]).toMatchObject({ status: 'ok' });
    now = r.now;
    c.sent('TU VE7TXK', now);
  }
});
