import { compose, hush, progress, settings, saveSettings } from '../app';
import type { TextKind } from '../core/content';
import { ALL_CHARS, LESSONS } from '../core/course';
import { dayKey, seen, weight } from '../core/progress';
import { LIMITS } from '../settings';
import { modeSample, savedModes } from './custom';
import { desk, frame } from './desk';
import { button, go, h, label, marks, slider, type View } from './dom';
import { climb, copy, hear, qso, send, sendText } from './drills';
import type { Drill } from './desk';
import { falling, sprint, word } from './games';
import { icon } from './icons';
import { keypad } from './keypad';
import { catchIt, echo, oddOne, pairs, pickOut, square } from './minigames';

const text = (kind: TextKind, count: number) => ({ text: kind, count });
const met = () => {
  const s = seen(progress);
  return s.length >= 4 ? s : LESSONS[0].chars;
};

/** What they have met of one kind, shakiest first. All of that kind if it hasn't come up yet. */
function weakest(kind: RegExp): string[] {
  const known = met().filter((c) => kind.test(c));
  return (known.length > 1 ? known : ALL_CHARS.filter((c) => kind.test(c))).slice().sort((a, b) => weight(progress, b) - weight(progress, a));
}
const shaky = (order: string[]) => hear({ pool: order.slice(0, 10), focus: order.slice(0, 5), mode: 'count', count: 30 });

interface Drilling { name: string; sample: string; drill: () => Drill; byKey?: boolean }
const DRILLS: Record<string, Drilling> = {
  weak: { name: 'Weak letters', sample: '', drill: () => shaky(weakest(/^[A-Z]$/)) },
  'weak-numbers': { name: 'Weak numbers', sample: '', drill: () => shaky(weakest(/^\d$/)) },
  all: { name: 'Everything so far', sample: 'A-9', drill: () => hear({ pool: met(), mode: 'count', count: 40 }) },
  words: { name: 'Words', sample: 'THE', drill: () => copy({ kind: 'copy', ...text('words', 20) }) },
  calls: { name: 'Callsigns', sample: 'W1AW', drill: () => copy({ kind: 'copy', ...text('calls', 20) }) },
  exchanges: { name: 'Exchanges', sample: '5NN 042', drill: () => copy({ kind: 'copy', ...text('exchanges', 20) }) },
  letters: { name: 'Letter groups', sample: 'XKRTL', drill: () => copy({ kind: 'copy', ...text('letters', 15) }) },
  digits: { name: 'Number groups', sample: '40718', drill: () => copy({ kind: 'copy', ...text('digits', 15) }) },
  mixed: { name: 'Mixed groups', sample: 'K3X7R', drill: () => copy({ kind: 'copy', ...text('mixed', 15) }) },
  prefixes: { name: 'Prefixes', sample: 'VE7', drill: () => copy({ kind: 'copy', ...text('prefixes', 20) }) },
  names: { name: 'Names', sample: 'BOB', drill: () => copy({ kind: 'copy', ...text('names', 20) }) },
  shorthand: { name: 'Shorthand', sample: 'QTH', drill: () => copy({ kind: 'copy', ...text('shorthand', 20) }) },
  phrases: { name: 'Phrases', sample: 'WX RAIN', drill: () => copy({ kind: 'copy', ...text('phrases', 10) }) },
  contact: { name: 'Contacts', sample: 'NAME BOB', drill: () => qso(3) },
  'send-letters': { name: 'Letters', sample: 'K', byKey: true, drill: () => send(met(), [], 20) },
  'send-words': { name: 'Words', sample: 'THE', byKey: true, drill: () => sendText({ kind: 'sendText', ...text('words', 10) }) },
  'send-groups': { name: 'Letter groups', sample: 'XKRTL', byKey: true, drill: () => sendText({ kind: 'sendText', ...text('letters', 10) }) },
  'send-digits': { name: 'Number groups', sample: '40718', byKey: true, drill: () => sendText({ kind: 'sendText', ...text('digits', 10) }) },
  'send-shorthand': { name: 'Shorthand', sample: 'QTH', byKey: true, drill: () => sendText({ kind: 'sendText', ...text('shorthand', 10) }) },
  'send-calls': { name: 'Callsigns', sample: 'W1AW', byKey: true, drill: () => sendText({ kind: 'sendText', ...text('calls', 10) }) },
};

/** Little pictures of each game being played. */
const i = (style = '', text = '') => h('i', { style }, text);
const DEMOS: Record<string, () => HTMLElement> = {
  word: () => h('div', { class: 'demo d-word' }, ...['R', 'A', 'D', 'I', 'O'].map((c, n) => i(`--d:${n}`, c))),
  fall: () => h('div', { class: 'demo d-fall' }, i('--x:12%;--d:0', 'E'), i('--x:42%;--d:1', 'T'), i('--x:70%;--d:2', 'A')),
  'fall-key': () => h('div', { class: 'demo d-key' }, i('', 'N'), h('span', {}, h('b', { class: 'dah' }), h('b', { class: 'dit' }))),
  sprint: () => h('div', { class: 'demo d-sprint' }, h('b', {}, '60')),
  climb: () => h('div', { class: 'demo d-climb' }, ...[20, 24, 28, 32, 36].map((_, n) => i(`--d:${n}`))),
  pairs: () => h('div', { class: 'demo d-pairs' }, ...['', 'K', '', '', '', 'K'].map((c) => i('', c))),
  echo: () => h('div', { class: 'demo d-echo' }, ...['E', 'T', 'A', 'N'].map((c, n) => i(`--d:${n}`, c))),
  odd: () => h('div', { class: 'demo d-odd' }, ...['-.-', '-.-', '.-.', '-.-'].map((c) => h('i', {}, marks(c)))),
  pick: () => h('div', { class: 'demo d-pick' }, ...['W1AW', 'W1UW', 'J1AW', 'W1AJ'].map((c) => i('', c))),
  square: () => h('div', { class: 'demo d-square' }, ...Array.from({ length: 15 }, () => i())),
  catch: () => h('div', { class: 'demo d-catch' }, ...['R', 'D', 'K', 'N'].map((c, n) => i(`--d:${n}`, c))),
  contest: () => h('div', { class: 'demo d-contest' }, i('--d:0', 'CQ'), i('--d:1', 'W1AW'), i('--d:2', '5NN')),
};
const best = (id: string) => (progress.games[id] ? String(progress.games[id]) : '');
const GAMES: [id: string, name: string, href: string, best: () => string][] = [
  ['contest', 'Contest', '#/contest', () => (progress.contests.length ? `${Math.max(...progress.contests.map((c) => c.qsos))} contacts` : '')],
  ['fall', 'Falling letters', '#/arcade/fall', () => best('fall')],
  ['fall-key', 'Knock them out', '#/arcade/fall-key', () => best('fall-key')],
  ['sprint', 'Sixty seconds', '#/arcade/sprint', () => best('sprint')],
  ['word', 'Word of the day', '#/arcade/word', () => (progress.words[dayKey(new Date())] ? `${progress.words[dayKey(new Date())]} wpm` : '')],
  ['pairs', 'Pairs', '#/arcade/pairs', () => best('pairs')],
  ['echo', 'Repeat it', '#/arcade/echo', () => best('echo')],
  ['pick', 'Pick the call', '#/arcade/pick', () => best('pick')],
  ['square', 'Find the square', '#/arcade/square', () => best('square')],
  ['catch', 'Catch the letter', '#/arcade/catch', () => best('catch')],
  ['odd', 'Odd one out', '#/arcade/odd', () => best('odd')],
  ['climb', 'Callsign climb', '#/practice/climb', () => (progress.topCall ? `${progress.topCall} wpm` : '')],
];

export function play(): View {
  const cards = GAMES.map(([id, name, href, score]) => h('li', {}, h('a', { href }, DEMOS[id](), h('span', {}, h('b', {}, name), h('small', {}, score())))));
  // one demo runs at a time, so the page isn't all moving at once
  let n = 0;
  const turn = (to: number) => cards.forEach((c, x) => c.classList.toggle('on', x === to));
  turn(0);
  const timer = window.setInterval(() => turn(++n % cards.length), 3600);
  const weak: Record<string, string> = { weak: weakest(/^[A-Z]$/).slice(0, 3).join(' '), 'weak-numbers': weakest(/^\d$/).slice(0, 3).join(' ') };
  const list = (byKey: boolean, ...more: [string, string, string][]) => h('ul', { class: 'chips' },
    ...[...Object.entries(DRILLS).filter(([, d]) => !!d.byKey === byKey).map(([id, d]): [string, string, string] => [id, d.name, weak[id] ?? d.sample]), ...more].map(([id, name, sample]) =>
      h('li', {}, h('a', { href: `#/practice/${id}` }, h('b', {}, sample), h('small', {}, name)))));
  const mine = savedModes();
  return {
    title: 'Play',
    leave: () => clearInterval(timer),
    el: h('div', { class: 'page' },
      h('h1', { class: 'sr-only' }, 'Play'),
      mine.length > 0 && h('section', { class: 'stage' }, h('h2', {}, icon('check'), 'Yours'), h('ul', { class: 'chips' },
        ...mine.map((m) => h('li', {}, h('a', { href: `#/custom/${m.kind}/${m.id}` }, h('b', {}, modeSample(m)), h('small', {}, m.name)))))),
      h('ul', { class: 'games' }, ...cards),
      h('section', { class: 'stage' }, h('h2', {}, icon('ear'), 'Listen'), list(false, ['play', 'Type your own', 'ABC'])),
      h('section', { class: 'stage' }, h('h2', {}, icon('key'), 'Send'), list(true, ['key', 'Just the key', '. _'])),
      h('section', { class: 'stage' }, h('h2', {}, icon('settings'), 'Make your own'), h('ul', { class: 'chips' },
        ...([['listen', 'Listening', 'ear'], ['send', 'Sending', 'key'], ['game', 'Game', 'play'], ['contest', 'Contest', 'stats']] as const).map(([kind, name, pic]) =>
          h('li', {}, h('a', { href: `#/custom/${kind}` }, icon(pic), h('small', {}, name))))))),
  };
}

export function arcade(id: string): View {
  switch (id) {
    case 'word': return word();
    case 'fall': return falling(false);
    case 'fall-key': return falling(true);
    case 'sprint': return sprint();
    case 'pairs': return pairs();
    case 'echo': return echo();
    case 'pick': return pickOut();
    case 'square': return square();
    case 'catch': return catchIt();
    case 'odd': return oddOne();
    default: return play();
  }
}

export function practice(id: string): View {
  if (id === 'play') return playText();
  if (id === 'key') return freeKey();
  const climbing = id === 'climb';
  const p = climbing ? { name: 'Callsign climb', drill: () => climb(25), byKey: true } : DRILLS[id];
  if (!p) return play();
  const d = desk({
    exit: '#/play', wpm: climbing ? 20 : settings.overallWpm, pace: !p.byKey,
    drill: (x) => p.drill()(x),
    after: (r, again) => ({ passed: r.pass, buttons: [button('Again', again, 'primary big', 'again'), button('Done', go('#/play'))] }),
  });
  return { title: p.name, full: true, el: d.el, leave: d.leave };
}

/** Send anything, see what it reads as. */
function freeKey(): View {
  const f = frame({ exit: '#/play' });
  let sent = '';
  const pad = keypad({
    live: f.lcd.keyed,
    onChar: (c) => {
      sent = (sent + (c.text === '*' ? '?' : label(c.text))).slice(-10);
      f.lcd.show(sent, { codes: false });
      f.tell(label(c.text), true);
    },
    onSpace: () => (sent += ' '),
  });
  f.lcd.note('Send anything');
  f.body.append(pad.el);
  return { title: 'Just the key', full: true, el: f.el, leave: pad.close };
}

/** Type anything, hear and see it. */
function playText(): View {
  const f = frame({ exit: '#/play', speed: () => slider('Speed', settings.overallWpm, LIMITS.overallWpm, 'wpm', (v) => ((settings.overallWpm = v), (settings.charWpm = Math.max(v, settings.charWpm)), saveSettings())) });
  const input = h('input', { id: 'text', type: 'text', 'aria-label': 'Message', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 60 });
  input.value = settings.text;
  const show = () => f.lcd.show(input.value || ' ');
  input.addEventListener('input', () => {
    hush();
    settings.text = input.value;
    saveSettings();
    show();
  });
  const form = h('form', { class: 'one' }, input, h('button', { type: 'submit', class: 'primary' }, icon('play'), 'Play'));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const message = compose(input.value, settings);
    if (message.marks.length) void f.lcd.play(message);
  });
  f.body.append(form);
  show();
  return { title: 'Type your own', full: true, el: f.el, leave: hush };
}
