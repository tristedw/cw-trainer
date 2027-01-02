import { compose, hush, practiced, progress, say, settings } from '../app';
import { lookalike, makeText } from '../core/content';
import { encode } from '../core/morse';
import { recordHeard, recordSent } from '../core/progress';
import { pick } from '../core/random';
import { board } from './board';
import { button, h, label } from './dom';
import { cabinet, choose, mine } from './games';
import { icon } from './icons';
import { keypad } from './keypad';

const wait = (ms: number) => new Promise<void>((end) => setTimeout(end, ms));
const shuffle = <T>(list: T[]) => list.map((v) => [Math.random(), v] as const).sort((a, b) => a[0] - b[0]).map(([, v]) => v);
const lives = (left: number, full: number) => Array.from({ length: full }, (_, i) => h('i', { class: `life${i < left ? '' : ' lost'}` }));
const at = (wpm: number) => ({ charWpm: wpm, overallWpm: wpm });
/** Number and letter shortcuts for games that don't use the letter keys. */
function onKeys(what: (key: string) => boolean | void) {
  const type = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    // someone tabbing between the buttons needs these to press them
    if ((e.key === ' ' || e.key === 'Enter') && e.target instanceof HTMLElement && e.target.matches('button:focus-visible, summary')) return;
    if (what(e.key)) e.preventDefault();
  };
  window.addEventListener('keydown', type);
  return () => window.removeEventListener('keydown', type);
}

export interface Pairing { chars: string[]; charWpm: number; pairs: number; misses: number; written: boolean }
/** Memory, with sounds on the tiles. */
export const pairs = (custom?: Pairing, change?: () => void) => cabinet({
  id: 'pairs', title: 'Pairs', change,
  start(f, score, end) {
    const pool = custom?.chars ?? mine();
    const wpm = custom?.charWpm ?? settings.charWpm;
    const missed: string[] = [];
    let spare = custom?.misses ?? 12;
    let round = 0;
    let found = 0;
    let over = false;
    let busy = false;
    let first: Tile | undefined;
    type Tile = { char: string; el: HTMLButtonElement; done: boolean; written: boolean };
    const grid = h('div', { class: 'tiles' });
    f.body.append(grid);
    const paint = () => f.lcd.corner.replaceChildren(h('span', {}, icon('check'), String(found)), h('span', {}, icon('close'), String(spare)));

    function deal() {
      const size = Math.min(pool.length, custom?.pairs ?? 4 + round * 2);
      round++;
      first = undefined;
      const tiles: Tile[] = shuffle(shuffle([...pool]).slice(0, Math.min(size, 12)).flatMap((char) => [false, !!custom?.written].map((written): Tile => {
        const tile: Tile = { char, written, done: false, el: h('button', { type: 'button', class: 'tile', onclick: () => void turn(tile) }) };
        return tile;
      })));
      tiles.forEach((t, i) => t.el.setAttribute('aria-label', `Tile ${i + 1}`));
      grid.replaceChildren(...tiles.map((t) => t.el));
      left = tiles.length / 2;
      f.lcd.ask();
      paint();
    }
    let left = 0;

    async function turn(t: Tile) {
      if (over || busy || t.done) return;
      practiced();
      const again = t === first;
      t.el.classList.add('open');
      t.el.replaceChildren(t.written ? label(t.char) : icon('sound'));
      if (t.written) f.tell(label(t.char), true);
      const heard = t.written ? wait(350) : f.lcd.play(compose(t.char, at(wpm)));
      if (again) return;
      if (!first) return void (first = t);
      const other = first;
      first = undefined;
      busy = true;
      await heard;
      if (over) return;
      const good = other.char === t.char;
      score.add(good);
      if (good) {
        recordHeard(progress, t.char, true);
        found++;
        for (const x of [other, t]) {
          x.done = true;
          x.el.classList.add('done');
          x.el.replaceChildren(label(t.char));
        }
        f.lcd.show(t.char, { tone: 'good' });
        f.tell(`Pair, ${label(t.char)}.`, true);
      } else {
        spare--;
        missed.push(t.char);
        f.lcd.tone('bad');
        f.tell('Not a pair.', true);
      }
      paint();
      await wait(good ? 650 : 500);
      if (over) return;
      if (!good) [other, t].forEach((x) => (x.el.classList.remove('open'), x.el.replaceChildren()));
      f.lcd.ask();
      busy = false;
      if (spare <= 0) return end(found, missed);
      if (good && --left === 0) {
        spare += 4;
        deal();
      }
    }
    deal();
    return () => ((over = true), hush());
  },
});

export interface Echoing { chars: string[]; charWpm: number; lives: number; first: number; sendBack: boolean; fresh: boolean }
/** One more letter every time, and you give the whole row back. */
export const echo = (custom?: Echoing, change?: () => void) => cabinet({
  id: 'echo', title: 'Repeat it', change,
  start(f, score, end) {
    const pool = custom?.chars ?? mine();
    const wpm = custom?.charWpm ?? settings.charWpm;
    const byKey = !!custom?.sendBack;
    const full = custom?.lives ?? 3;
    const missed: string[] = [];
    let left = full;
    let best = 0;
    let row: string[] = [];
    let said: string[] = [];
    let open = false;
    let over = false;
    const more = () => choose(row.slice(-1), pool);
    const code = (c: string | undefined) => (c ? [encode(c).words[0][0].code] : []);
    const paint = () => f.lcd.typed(said.map((c) => (c.length > 1 ? '*' : c)).join(''), [row.length]);

    async function play() {
      open = false;
      said = [];
      paint();
      f.lcd.corner.replaceChildren(...lives(left, full), h('b', {}, String(best)));
      // one at a time, so there is room to hear where each one ends
      for (const c of row) {
        await f.lcd.play(compose(c, at(wpm)));
        await wait(Math.max(160, 3600 / wpm));
        if (over) return;
      }
      open = true;
    }
    async function next() {
      row = custom?.fresh ? Array.from({ length: row.length + 1 || 1 }, () => choose([], pool)) : [...row, more()];
      await play();
    }
    async function answer(c: string) {
      if (!open || over) return;
      practiced();
      const want = row[said.length];
      const good = c === want;
      (byKey ? recordSent : recordHeard)(progress, want, good);
      if (good) {
        said.push(c);
        paint();
        if (said.length < row.length) return;
        open = false;
        best = Math.max(best, row.length);
        score.add(true);
        score.bonus(row.length * 2);
        f.lcd.tone('good');
        f.tell(`${row.length} in a row.`, true);
        await wait(700);
        f.lcd.tone('');
        return over ? undefined : next();
      }
      open = false;
      left--;
      missed.push(want);
      score.add(false);
      f.lcd.show(row.map(label).join(''), { tone: 'bad', codes: row.length < 7, slips: [said.length] });
      f.tell(`It was ${row.map(label).join(' ')}.`, true);
      await wait(1700);
      if (over) return;
      if (left <= 0) return end(best, missed);
      f.lcd.clear();
      await play();
    }
    const pad = byKey ? keypad({
      onChar: (c) => void answer(c.text), wanted: () => (open ? code(row[said.length]) : []), upcoming: () => code(row[said.length + 1]),
    }) : undefined;
    const keys = byKey ? undefined : board([...pool].sort(), { onPress: (c) => void answer(c) });
    f.body.append(pad?.el ?? keys!.el, h('div', { class: 'row center' }, button('Again', () => open && void play(), '', 'again')));
    row = Array.from({ length: (custom?.first ?? 1) - 1 }, () => choose([], pool));
    void next();
    return () => ((over = true), pad?.close(), keys?.close(), hush());
  },
});

export interface Picking { make: () => string; lives: number; start: number; step: number; choices: number }
/** One call on the air, a few that look just like it on the keys. */
export const pickOut = (custom?: Picking, change?: () => void) => cabinet({
  id: 'pick', title: 'Pick the call', change,
  start(f, score, end) {
    const make = custom?.make ?? (() => makeText('calls', Math.random));
    const full = custom?.lives ?? 3;
    const missed: string[] = [];
    let wpm = custom?.start ?? 15;
    let left = full;
    let right = 0;
    let text = '';
    let list: string[] = [];
    let open = false;
    let over = false;
    const grid = h('div', { class: 'picks' });
    const play = () => void f.lcd.play(compose(text, at(wpm)));
    f.body.append(grid, h('div', { class: 'row center' }, button('Again', () => open && play(), '', 'again')));

    function next() {
      text = make();
      const all = new Set([text]);
      for (let i = 0; i < 200 && all.size < (custom?.choices ?? 4); i++) all.add(lookalike(text, Math.random));
      list = shuffle([...all]);
      grid.replaceChildren(...list.map((t, i) => h('button', { type: 'button', onclick: () => void choosing(i) }, h('kbd', {}, String(i + 1)), t)));
      f.lcd.ask();
      f.lcd.corner.replaceChildren(...lives(left, full), h('b', {}, `${wpm} wpm`));
      open = true;
      play();
    }
    async function choosing(i: number) {
      if (!open || over || !list[i]) return;
      open = false;
      practiced();
      const good = list[i] === text;
      score.add(good);
      grid.children[list.indexOf(text)].classList.add('right');
      if (good) {
        right++;
        wpm = Math.min(60, wpm + (custom?.step ?? 1));
      } else {
        grid.children[i].classList.add('wrong');
        missed.push(text);
        left--;
        wpm = Math.max(5, wpm - 2);
      }
      hush();
      f.lcd.show(text, { codes: false, tone: good ? 'good' : 'bad' });
      f.tell(good ? `${text}. Right.` : `It was ${text}.`, true);
      await wait(good ? 700 : 1800);
      if (over) return;
      if (left <= 0) return end(right, missed);
      next();
    }
    const off = onKeys((k) => (/^[1-9]$/.test(k) ? (void choosing(Number(k) - 1), true) : k === 'Enter' ? (open && play(), true) : false));
    next();
    return () => ((over = true), off(), hush());
  },
});

export interface Searching { chars: string[]; charWpm: number; size: number; seconds: number; penalty: number }
/** Hear B4, press B4. */
export const square = (custom?: Searching, change?: () => void) => cabinet({
  id: 'square', title: 'Find the square', change,
  start(f, score, end) {
    const size = custom?.size ?? 5;
    const pool = (custom?.chars ?? mine()).filter((c) => c.length === 1);
    const wpm = custom?.charWpm ?? settings.charWpm;
    const length = custom?.seconds ?? 60;
    // letters down the side and numbers on top, or letters both ways until there are enough numbers
    const mixed = shuffle([...pool]);
    const side = mixed.filter((c) => /[A-Z]/.test(c));
    const down = (side.length >= 2 ? side : mixed).slice(0, size).sort();
    const digits = mixed.filter((c) => /\d/.test(c));
    const across = (digits.length >= Math.min(3, size) ? digits : shuffle([...pool]).filter((c) => mixed.length < size * 2 || !down.includes(c))).slice(0, size).sort();
    const missed: string[] = [];
    let left = length;
    let found = 0;
    let want = '';
    let typed = '';
    let open = false;
    let over = false;
    let last = performance.now();
    const cells = new Map<string, HTMLButtonElement>();
    const grid = h('div', { class: 'squares', style: `--cols:${across.length}` }, h('span'), ...across.map((c) => h('b', {}, c)),
      ...down.flatMap((r) => [h('b', {}, r), ...across.map((c) => {
        const cell = h('button', { type: 'button', 'aria-label': `${r} ${c}`, onclick: () => void press(r + c) });
        cells.set(r + c, cell);
        return cell;
      })]));
    const time = h('b', {}, String(length));
    const play = () => void f.lcd.play(compose(want, at(wpm)));
    f.body.append(grid, h('div', { class: 'row center' }, button('Again', () => open && play(), '', 'again')));

    function next() {
      const before = want;
      const all = [...cells.keys()];
      while (want === before) want = pick(Math.random, all);
      cells.forEach((c) => (c.className = ''));
      typed = '';
      f.lcd.ask();
      f.lcd.corner.replaceChildren(h('span', {}, icon('check'), String(found)), time);
      open = true;
      play();
    }
    async function press(spot: string) {
      if (!open || over) return;
      open = false;
      practiced();
      const good = spot === want;
      [...want].forEach((c, i) => recordHeard(progress, c, spot[i] === c));
      score.add(good);
      cells.get(want)!.className = 'right';
      if (good) found++;
      else {
        cells.get(spot)?.classList.add('wrong');
        missed.push(want);
        left -= custom?.penalty ?? 2;
      }
      hush();
      f.lcd.show(want, { tone: good ? 'good' : 'bad' });
      f.tell(good ? `${want}. Right.` : `It was ${want}.`, true);
      await wait(good ? 350 : 1100);
      if (!over) next();
    }
    const off = onKeys((k) => {
      const c = k.toUpperCase();
      if (k === 'Enter') return open && play(), true;
      if (!typed && down.includes(c)) return (typed = c), true;
      if (typed && across.includes(c)) return void press(typed + c), true;
      typed = '';
      return false;
    });
    const timer = window.setInterval(() => {
      const t = performance.now();
      left -= (t - last) / 1000;
      last = t;
      time.textContent = String(Math.max(0, Math.ceil(left)));
      f.fill(1 - Math.max(0, left) / length);
      if (left <= 0) end(found, missed);
    }, 100);
    next();
    return () => ((over = true), clearInterval(timer), off(), hush());
  },
});

export interface Catching { chars: string[]; charWpm: number; lives: number; rest: number; faster: number }
/** Letters keep coming. Press when it's the one on the display. */
export const catchIt = (custom?: Catching, change?: () => void) => cabinet({
  id: 'catch', title: 'Catch the letter', change,
  start(f, score, end) {
    const pool = custom?.chars ?? mine();
    const wpm = custom?.charWpm ?? settings.charWpm;
    const full = custom?.lives ?? 3;
    const missed: string[] = [];
    let left = full;
    let caught = 0;
    let target = '';
    let now = '';
    let pressed = false;
    let over = false;
    const big = h('button', { type: 'button', class: 'primary big now' }, 'Now');
    f.body.append(big);
    const paint = () => f.lcd.corner.replaceChildren(...lives(left, full), h('b', {}, String(caught)));
    function aim() {
      target = choose([target], pool);
      f.lcd.show(target, { codes: false });
      f.tell(`Catch ${label(target)}.`, true);
    }
    function grab() {
      if (over || pressed || !now) return;
      pressed = true;
      practiced();
      const good = now === target;
      score.add(good);
      recordHeard(progress, now, good);
      f.lcd.tone(good ? 'good' : 'bad');
      if (good) caught++;
      else {
        left--;
        missed.push(now);
        f.tell(`That was ${label(now)}.`, true);
      }
      paint();
    }
    async function run() {
      aim();
      paint();
      await wait(900);
      let since = 0;
      while (!over) {
        // comes round often enough to stay awake, and never more than six later
        const hit = since >= 5 || Math.random() < 0.3;
        since = hit ? 0 : since + 1;
        now = hit ? target : pick(Math.random, pool.filter((c) => c !== target));
        pressed = false;
        await say(compose(now, at(wpm)));
        await wait((custom?.rest ?? 1.2) * 1000 * (1 - (custom?.faster ?? 2) / 100) ** caught);
        if (over) return;
        if (hit && !pressed) {
          left--;
          missed.push(target);
          score.add(false);
          recordHeard(progress, target, false);
          f.lcd.tone('bad');
          f.tell(`Missed ${label(target)}.`, true);
          paint();
        }
        now = '';
        if (left <= 0) return end(caught, missed);
        if (pressed || hit) {
          await wait(450);
          if (over) return;
          f.lcd.tone('');
        }
        if (hit && pressed && caught % 4 === 0) {
          aim();
          await wait(900);
        }
      }
    }
    big.addEventListener('pointerdown', (e) => (e.preventDefault(), grab()));
    // the keyboard and screen readers come in as a click with no pointer
    big.addEventListener('click', (e) => e.detail === 0 && grab());
    const off = onKeys((k) => (k === ' ' || k === 'Enter' ? (grab(), true) : false));
    void run();
    return () => ((over = true), off(), hush());
  },
});

export interface Odd { chars: string[]; choices: number; letters: number; start: number; step: number; lives: number }
/** They all sound the same but one. */
export const oddOne = (custom?: Odd, change?: () => void) => cabinet({
  id: 'odd', title: 'Odd one out', change,
  start(f, score, end) {
    const pool = custom?.chars ?? mine();
    const full = custom?.lives ?? 3;
    // two can't have an odd one
    const count = Math.max(3, custom?.choices ?? 4);
    const missed: string[] = [];
    let wpm = custom?.start ?? settings.charWpm;
    let left = full;
    let right = 0;
    let list: string[][] = [];
    let odd = 0;
    let open = false;
    let over = false;
    let turn = 0;
    const grid = h('div', { class: 'tiles odd' });
    const read = (t: string[]) => t.map(label).join('');
    f.body.append(grid, h('div', { class: 'row center' }, button('Again', () => open && void play(), '', 'again')));

    async function play() {
      const mine = ++turn;
      for (let i = 0; i < count; i++) {
        [...grid.children].forEach((t, n) => t.classList.toggle('open', n === i));
        // prosigns stay in one piece
        await f.lcd.play(compose(list[i].join(''), at(wpm)));
        await wait(300);
        if (over || mine !== turn) return;
      }
      [...grid.children].forEach((t) => t.classList.remove('open'));
    }
    function next() {
      // a letter longer every five, unless the length was picked
      const length = custom?.letters ?? Math.min(4, 1 + Math.floor(right / 5));
      const same = Array.from({ length }, () => choose([], pool));
      const other = [...same];
      const spot = Math.floor(Math.random() * length);
      const near = lookalike(same[spot], Math.random);
      other[spot] = near !== same[spot] && pool.includes(near) ? near : pick(Math.random, pool.filter((c) => c !== same[spot]));
      odd = Math.floor(Math.random() * count);
      list = Array.from({ length: count }, (_, i) => (i === odd ? other : same));
      grid.replaceChildren(...list.map((_, i) => h('button', { type: 'button', class: 'tile', 'aria-label': `Sound ${i + 1}`, onclick: () => void choosing(i) }, String(i + 1))));
      f.lcd.ask();
      f.lcd.corner.replaceChildren(...lives(left, full), h('b', {}, `${wpm} wpm`));
      open = true;
      void play();
    }
    async function choosing(i: number) {
      if (!open || over || i >= count) return;
      open = false;
      turn++;
      practiced();
      const good = i === odd;
      score.add(good);
      hush();
      [...grid.children].forEach((t, n) => {
        t.className = `tile${n === odd ? ' right' : n === i ? ' wrong' : ''}`;
        t.replaceChildren(read(list[n]));
      });
      if (good) {
        right++;
        wpm = Math.min(60, wpm + (custom?.step ?? 1));
      } else {
        left--;
        missed.push(list[odd].join(''));
        wpm = Math.max(5, wpm - 2);
      }
      f.lcd.show(read(list[odd]), { tone: good ? 'good' : 'bad' });
      f.tell(good ? `${read(list[odd])}. Right.` : `It was number ${odd + 1}, ${read(list[odd])}.`, true);
      await wait(good ? 900 : 1900);
      if (over) return;
      if (left <= 0) return end(right, missed);
      next();
    }
    const off = onKeys((k) => (/^[1-9]$/.test(k) ? (void choosing(Number(k) - 1), true) : k === 'Enter' ? (open && void play(), true) : false));
    next();
    return () => ((over = true), off(), hush());
  },
});
