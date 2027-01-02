import { compose, hush, practiced, progress, saveProgress, settings } from '../app';
import { makeQso, makeText, SHORTHAND, uncut, wordsFrom } from '../core/content';
import { ALL_CHARS, type Step } from '../core/course';
import { fill, headStart } from '../core/game';
import { Copybook } from '../core/key';
import { encode } from '../core/morse';
import { recordHeard, recordSent, strength, weight } from '../core/progress';
import { pickWeighted } from '../core/random';
import { board } from './board';
import type { Desk, Drill, Result } from './desk';
import { button, h, label } from './dom';
import { keypad, type Keyed } from './keypad';

const random = Math.random;
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** The extra time between questions from settings. */
const breathe = (desk: Desk) => pause((desk.gap ?? settings.gap) * 1000);
const codeOf = (char: string) => encode(char).words[0][0].code;
const speed = (desk: Desk) => ({ charWpm: Math.max(desk.charWpm ?? settings.charWpm, desk.wpm), overallWpm: desk.wpm });
const result = (right: number, total: number, missed: string[], need: number): Result => ({ right, total, missed: [...new Set(missed)], pass: right / total >= need });
const shuffle = <T>(list: T[]) => list.map((v) => [random(), v] as const).sort((a, b) => a[0] - b[0]).map(([, v]) => v);

/** Hands out presses one at a time to whoever is waiting for the next one. */
function presses() {
  let waiting: ((c: string) => void) | undefined;
  return {
    push(c: string) {
      const w = waiting;
      waiting = undefined;
      w?.(c);
    },
    next: () => new Promise<string>((r) => (waiting = r)),
  };
}

/** Picks what to ask, never the same thing twice running. */
function chooser(pool: string[], focus: string[], stat: 'heard' | 'sent') {
  let last = '';
  return () => {
    const from = pool.length > 1 ? pool.filter((c) => c !== last) : pool;
    const need = (c: string) => (stat === 'heard' ? weight(progress, c) : 1 + 4 * (1 - strength(progress.chars[c]?.sent)));
    last = pickWeighted(random, from, (c) => need(c) * (focus.includes(c) ? 2 : 1));
    return last;
  };
}

/** New letters, one at a time. Each one shows itself and sounds until you
 * press it, then you get asked about the ones you have so far. */
export const meet = (chars: string[]): Drill => (desk) => {
  let alive = true;
  let showing = '';
  const press = presses();
  const keys = board(chars, { onPress: press.push, onEnter: () => showing && void desk.lcd.play(compose(showing, speed(desk))) });
  desk.body.append(keys.el);
  const play = (c: string) => desk.lcd.play(compose(c, speed(desk)));

  async function introduce(c: string) {
    showing = c;
    desk.lcd.show(c);
    desk.tell(`This is ${label(c)}. Listen, then press it.`);
    keys.set();
    keys.set('show', c);
    let pressed = false;
    void (async () => {
      while (alive && !pressed) {
        await play(c);
        await pause(700);
      }
    })();
    while ((await press.next()) !== c);
    pressed = true;
    practiced();
    keys.set();
    keys.set('right', c);
    desk.lcd.tone('good');
    await play(c);
    await pause(350);
  }

  async function quiz(c: string) {
    if (!alive) return;
    keys.set();
    desk.lcd.ask();
    desk.tell('Which one was that?');
    showing = c;
    void play(c);
    let first = true;
    for (;;) {
      const got = await press.next();
      if (!alive) return;
      practiced();
      const good = got === c;
      if (first) recordHeard(progress, c, good);
      desk.score.add(good, { helped: !first });
      first = false;
      desk.lcd.show(c, { tone: good ? 'good' : 'bad' });
      desk.tell(good ? `${label(c)}, right.` : `That was ${label(c)}. Press it.`, true);
      if (good) break;
      keys.set('wrong', got);
      keys.set('show', c);
      void play(c);
    }
    keys.set();
    keys.set('right', c);
    await pause(500);
    await breathe(desk);
  }

  void (async () => {
    for (let i = 0; i < chars.length && alive; i++) {
      const sofar = chars.slice(0, i + 1);
      keys.only(sofar);
      await introduce(chars[i]);
      if (i) {
        const rest = shuffle(sofar.slice(0, -1));
        for (const c of [chars[i], rest[0], chars[i]]) await quiz(c);
      }
      if (alive) desk.fill((i + 1) / chars.length);
    }
    if (alive) desk.done({ right: 1, total: 1, missed: [], pass: true });
  })();
  return () => ((alive = false), keys.close(), hush());
};

interface HearOptions {
  pool: string[];
  focus?: string[];
  /**
   * fill: keep going until every letter is full, the way the lessons work.
   * count: a set number of questions.
   * once: each letter a single time with no second tries, to find out what someone knows.
   * strikes: each letter twice, no hints, and three misses starts it over.
   */
  mode: 'fill' | 'count' | 'once' | 'strikes';
  count?: number;
  /** The button that gives it away a bit at a time */
  hints?: boolean;
}

export const hear = ({ pool, focus = [], mode, count = 20, hints: allowed = true }: HearOptions): Drill => (desk) => {
  // mixing in every letter so far would take all day, the shakiest few will do
  const rest = pool.filter((c) => !focus.includes(c)).sort((a, b) => weight(progress, b) - weight(progress, a));
  const asking = mode === 'fill' && focus.length ? [...focus, ...rest.slice(0, 7)] : pool;
  const levels = new Map(asking.map((c) => [c, mode === 'fill' ? headStart(progress, c, focus.includes(c) || !focus.length) : 0]));
  const choose = chooser(pool, focus, 'heard');
  const press = presses();
  let deck: string[] = [];
  let alive = true;
  let asked = 0;
  let right = 0;
  let strikes = 0;
  let char = '';
  let endedAt = 0;
  let helped = false;
  let hints = 0;
  let open = false;
  let missed: string[] = [];

  const keys = board(asking, { onPress: press.push, onEnter: () => void replay() });
  const hintButton = button('Hint', () => void hint(), '', 'hint');
  desk.body.append(keys.el, h('div', { class: 'row center' },
    button('Again', () => void replay(), '', 'again'),
    mode === 'once' ? button("Don't know", () => press.push('')) : mode === 'strikes' || !allowed ? '' : hintButton));

  const paint = () => levels.forEach((l, c) => keys.fill(c, l));
  const over = () => (mode === 'fill' ? [...levels.values()].every((l) => l >= 1) : mode === 'count' ? asked === count : asked > 0 && !deck.length);
  const lives = () => mode === 'strikes' && desk.lcd.corner.replaceChildren(...[0, 1, 2].map((i) => h('i', { class: `life${i < 3 - strikes ? '' : ' lost'}` })));

  function deal() {
    asked = right = strikes = 0;
    missed = [];
    deck = mode === 'once' ? shuffle(pool) : mode === 'strikes' ? [...shuffle(pool), ...(pool.length > 20 ? [] : shuffle(pool))] : [];
    lives();
  }

  function pick(): string {
    if (mode === 'count') return choose();
    if (mode !== 'fill') return deck.pop()!;
    const empty = asking.filter((c) => levels.get(c)! < 1);
    // a full one sneaks in now and then, or the last letter would be a giveaway
    const from = (empty.length < 3 ? [...empty, ...empty, ...shuffle(asking.filter((c) => !empty.includes(c))).slice(0, 3)] : empty).filter((c, _, all) => c !== char || all.every((x) => x === char));
    return pickWeighted(random, from, (c) => 1.3 - levels.get(c)!);
  }

  async function play() {
    const message = compose(char, speed(desk));
    endedAt = performance.now() + (message.duration + 0.15) * 1000;
    await desk.lcd.play(message);
  }
  const replay = () => {
    if (!open) return;
    if (mode === 'fill' || mode === 'count') helped = true;
    return play();
  };
  /** First the dits and dahs, then the answer. */
  function hint() {
    if (!open) return;
    helped = true;
    if (++hints > 1) return keys.set('show', char);
    desk.lcd.show(char, { hide: true });
    void play();
  }

  async function question() {
    char = pick();
    asked++;
    helped = false;
    hints = 0;
    keys.set();
    desk.lcd.ask();
    desk.tell('What was that?');
    open = true;
    void play();
    for (let first = true; ; first = false) {
      const got = await press.next();
      if (!alive) return;
      practiced();
      const good = got === char;
      const seconds = Math.max(0.1, (performance.now() - endedAt) / 1000);
      if (first) {
        recordHeard(progress, char, good && !hints, seconds);
        desk.score.add(good, { seconds, helped });
        if (good && !hints) right++;
        else missed.push(char);
      }
      if (mode === 'fill' && (good || first)) levels.set(char, fill(levels.get(char)!, good, seconds, helped || !first));
      paint();
      desk.lcd.show(char, { tone: good ? 'good' : 'bad' });
      desk.tell(good ? `${label(char)}, right.` : `That was ${label(char)}.`, true);
      if (good) {
        keys.set();
        keys.set('right', char);
        open = false;
        return void (await pause(450));
      }
      if (got) keys.set('wrong', got);
      if (mode === 'once' || mode === 'strikes') {
        open = false;
        if (mode === 'strikes') {
          strikes++;
          lives();
        }
        await play();
        await pause(700);
        if (!alive || mode === 'once') return;
        if (strikes >= 3) {
          desk.tell('Three misses. From the top.', true);
          await pause(900);
          deal();
        } else deck.unshift(char); // comes back at the end
        return;
      }
      keys.set('show', char);
      void play();
    }
  }

  void (async () => {
    deal();
    paint();
    while (alive && !over()) {
      await question();
      if (!alive) return;
      desk.fill(mode === 'fill' ? [...levels.values()].reduce((a, b) => a + b, 0) / asking.length : asked / (mode === 'count' ? count : asked + deck.length));
      await breathe(desk);
    }
    if (alive) desk.done(result(right, asked, missed, mode === 'count' ? 0.85 : 0));
  })();
  return () => {
    alive = false;
    keys.close();
    desk.lcd.corner.replaceChildren();
    hush();
  };
};

export type Codes = 'new' | 'always' | 'never';

/** Misses on one letter before it counts against you, and the share it takes to pass. */
const SLIPS = 3;
const SENT_OK = 0.6;

export const send = (pool: string[], focus: string[], count: number, codes: Codes = 'new'): Drill => (desk) => {
  let alive = true;
  let asked = 0;
  let right = 0;
  let char = '';
  let tries = 0;
  let busy = false;
  let reminder = 0;
  const missed: string[] = [];
  const choose = chooser(pool, focus, 'sent');
  const pad = keypad({ onChar: (c) => void check(c), wanted: () => (busy ? [] : [codeOf(char)]), live: desk.lcd.keyed, onDown: () => (clearTimeout(reminder), hush(), !busy && desk.lcd.tone('')) });
  desk.body.append(pad.el, h('div', { class: 'row center' },
    button('Show me', () => show(true), '', 'ear')));

  /** The code stays up until they have it, then they are on their own. */
  function show(code: boolean) {
    desk.lcd.show(char, { codes: code });
    if (code) void desk.lcd.play(compose(char, { charWpm: settings.sendWpm, overallWpm: settings.sendWpm }));
  }
  function next() {
    if (!alive) return;
    if (asked === count) return desk.done(result(right, count, missed, SENT_OK));
    char = choose();
    desk.fill(asked++ / count);
    tries = 0;
    busy = false;
    pad.clear();
    desk.tell(`Send ${label(char)}.`, true);
    show(codes === 'new' ? strength(progress.chars[char]?.sent) < 0.5 : codes === 'always');
  }

  async function check(c: Keyed) {
    if (busy) return;
    practiced();
    const good = c.code === codeOf(char);
    // fingers slip, so the first two misses on a letter are free
    if (good && tries < SLIPS) {
      recordSent(progress, char, true);
      desk.score.add(true, { helped: tries > 0 });
      right++;
    } else if (!good && ++tries === SLIPS) {
      recordSent(progress, char, false);
      desk.score.add(false);
      missed.push(char);
    }
    if (good) {
      busy = true;
      desk.lcd.tone('good');
      desk.tell(`${label(char)}, good.`, true);
      await pause(650);
      await breathe(desk);
      return next();
    }
    // theirs stays up under the real one, and the key is live right away
    desk.lcd.show(char, { tone: 'bad' });
    desk.lcd.keyed(c.code);
    desk.tell(`That was ${c.text === '*' ? 'not a letter' : label(c.text)}. Try ${label(char)} again.`, true);
    reminder = window.setTimeout(() => show(true), 900);
  }

  next();
  return () => {
    alive = false;
    clearTimeout(reminder);
    pad.close();
    hush();
  };
};

type TextStep = Extract<Step, { kind: 'copy' | 'sendText' }>;
/** What a custom mode can change about working through texts. */
export interface Texts {
  make?: () => string;
  /** The keys to answer with */
  chars?: string[];
  blind?: boolean;
  codes?: Codes;
}

function texts(step: TextStep, make?: () => string): () => string {
  const words = step.known ? wordsFrom(step.known, step.focus) : undefined;
  let last = '';
  return () => {
    let text = last;
    // someone's own list can be a single word
    for (let i = 0; i < 20 && text === last; i++) text = make ? make() : makeText(step.text, random, words);
    return (last = text);
  };
}

const squash = (s: string) => s.toUpperCase().replace(/\s+/g, '');
const PLAIN = ALL_CHARS.filter((c) => c.length === 1);

/** Type what you hear, straight onto the display. With a length it checks
 * itself when the last spot is full, without one you say when you are done. */
function catcher(desk: Desk, chars: string[], blind: boolean, onDone: (got: string) => void) {
  let text = '';
  let shape: number[] | undefined;
  let length: number | undefined;
  let open = false;
  const paint = () => desk.lcd.typed(text, shape);
  const finish = () => {
    if (!open || !text) return;
    open = false;
    onDone(text);
  };
  const keys = board(chars, {
    onPress(c) {
      if (!open || text.length >= (length ?? 16)) return;
      text += c;
      paint();
      if (text.length === length) setTimeout(finish, 120);
    },
    onBack() {
      if (!open) return;
      text = text.slice(0, -1);
      paint();
    },
    onDone: blind ? finish : undefined,
  });
  return {
    ...keys,
    ask(words?: number[]) {
      text = '';
      shape = words;
      length = words?.reduce((a, b) => a + b, 0);
      open = true;
      desk.lcd.ask();
      paint();
    },
    giveUp() {
      if (!open) return;
      open = false;
      onDone(text || ' ');
    },
  };
}
/** Which letters they got wrong, by position. */
const slipsIn = (wanted: string, got: string) => [...squash(wanted)].flatMap((c, i) => (squash(got)[i] === c ? [] : [i]));

export const copy = (step: TextStep, custom: Texts = {}): Drill => (desk) => {
  let alive = true;
  let asked = 0;
  let right = 0;
  let text = '';
  let open = false;
  const missed: string[] = [];
  const choose = texts(step, custom.make);
  // real calls and reports don't tell you how long they are
  const blind = custom.blind ?? (step.text === 'calls' || step.text === 'exchanges');
  const box = catcher(desk, custom.chars ?? step.known?.filter((c) => c.length === 1) ?? PLAIN, blind, (got) => void check(got));
  const play = () => desk.lcd.play(compose(text, speed(desk)));
  desk.body.append(box.el, h('div', { class: 'row center' }, button('Again', () => open && void play(), '', 'again'), button('Show me', box.giveUp, '', 'hint')));

  function next() {
    if (!alive) return;
    if (asked === step.count) return desk.done(result(right, step.count, missed, 0.8));
    text = choose();
    desk.fill(asked++ / step.count);
    desk.tell('Listen, then type it.');
    open = true;
    box.ask(blind ? undefined : text.split(' ').map((w) => w.length));
    void play();
  }

  async function check(got: string) {
    practiced();
    open = false;
    const wanted = squash(text);
    // cut numbers count either way, 5NN or 599
    const good = squash(got) === wanted || (step.text === 'exchanges' && uncut(squash(got)) === uncut(wanted));
    desk.score.add(good);
    if (good) right++;
    else missed.push(text);
    if (good || squash(got).length === wanted.length) {
      [...wanted].forEach((c, i) => recordHeard(progress, c === '=' ? '<BT>' : c, good || squash(got)[i] === c));
      saveProgress();
    }
    hush();
    const meaning = step.text === 'shorthand' ? (SHORTHAND[text] ?? '') : '';
    desk.lcd.show(text, { tone: good ? 'good' : 'bad', slips: good ? [] : slipsIn(text, got) });
    desk.lcd.note(meaning);
    desk.tell(good ? `${text}. ${meaning} Right.` : `It was ${text}. ${meaning}`, true);
    if (good) await pause(meaning ? 1700 : 800);
    else {
      // hear it once more with the answer in front of you
      await play();
      await pause(1100);
    }
    await breathe(desk);
    next();
  }

  next();
  return () => ((alive = false), box.close(), hush());
};

export const sendText = (step: TextStep, custom: Texts = {}): Drill => (desk) => {
  let alive = true;
  let asked = 0;
  let right = 0;
  let text = '';
  let book = new Copybook([]);
  let letters: string[] = [];
  let busy = false;
  const missed: string[] = [];
  const choose = texts(step, custom.make);
  const pad = keypad({ onChar: (c) => void check(c), wanted: () => (busy || book.done ? [] : [book.wanted[book.at]]), upcoming: () => book.wanted.slice(book.at + 1, book.at + 2), live: desk.lcd.keyed, onDown: hush });
  desk.body.append(pad.el, h('div', { class: 'row center' },
    button('Show me', () => {
      restart(true);
      void desk.lcd.play(compose(text, { charWpm: settings.sendWpm, overallWpm: settings.sendWpm }));
    }, '', 'ear'),
    button('Start over', () => restart(), '', 'again')));

  const showing = custom.codes ? custom.codes !== 'never' : !!step.known;
  function restart(codes = showing) {
    busy = false;
    const symbols = encode(text).words.flat();
    book = new Copybook(symbols.map((s) => s.code));
    letters = symbols.map((s) => s.text);
    pad.clear();
    desk.lcd.show(text, { codes });
    desk.lcd.mark(0, 'next');
  }

  function next() {
    if (!alive) return;
    if (asked === step.count) return desk.done(result(right, step.count, missed, SENT_OK));
    text = choose();
    desk.fill(asked++ / step.count);
    desk.tell(`Send ${text}.`, true);
    restart();
  }

  async function check(c: Keyed) {
    if (busy) return;
    practiced();
    const { index, good } = book.take(c.code);
    desk.lcd.mark(index, good ? 'sent' : 'slip');
    desk.lcd.mark(book.at, 'next');
    if (good) desk.lcd.keyed('');
    else {
      desk.lcd.reveal(index);
      desk.tell(`That was ${c.text === '*' ? 'not a letter' : label(c.text)}, not ${letters[index]}.`, true);
    }
    if (!book.done) return;
    busy = true;
    letters.forEach((letter, i) => recordSent(progress, letter === '=' ? '<BT>' : letter, book.right(i)));
    saveProgress();
    // a letter in four can go wrong and it still reads fine
    const pass = book.wrong <= Math.ceil(letters.length / 4);
    desk.score.add(pass);
    if (pass) right++;
    else missed.push(text);
    desk.lcd.tone(pass ? 'good' : 'bad');
    desk.tell(pass ? 'Good copy.' : `${book.wrong} off.`, true);
    await pause(900);
    await breathe(desk);
    if (busy) next();
  }

  next();
  return () => {
    alive = false;
    pad.close();
    hush();
  };
};

const FIELDS = [['call', 'Call', 'W1AW'], ['report', 'Report', '599'], ['name', 'Name', 'BOB'], ['town', 'Place', 'OHIO']] as const;

export const qso = (count: number): Drill => (desk) => {
  let alive = true;
  let asked = 0;
  let right = 0;
  let current = makeQso(random, settings.myCall);
  let checked = false;
  const inputs = FIELDS.map(([name]) => h('input', { id: name, type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' }));
  const truth = FIELDS.map(() => h('small'));
  const submit = h('button', { type: 'submit', class: 'primary' }, 'Check');
  const form = h('form', { class: 'fields' },
    ...FIELDS.map(([name, text], i) => h('div', {}, h('label', { for: name }, text), inputs[i], truth[i])),
    h('div', { class: 'row center' }, submit, button('Again', () => void play(), '', 'again')));
  desk.body.append(form);
  const play = () => desk.lcd.play(compose(current.text, speed(desk)));

  function next() {
    if (!alive) return;
    if (asked === count) return desk.done(result(right, count * FIELDS.length, [], 0.75));
    current = makeQso(random, settings.myCall);
    desk.fill(asked++ / count);
    checked = false;
    inputs.forEach((x) => ((x.value = ''), (x.className = ''), x.removeAttribute('aria-invalid')));
    truth.forEach((t) => (t.textContent = ''));
    submit.textContent = 'Check';
    desk.lcd.ask();
    desk.tell('Somebody came back to your CQ. Most things get sent twice.');
    inputs[0].focus();
    void play();
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (checked) return next();
    checked = true;
    practiced();
    hush();
    let got = 0;
    FIELDS.forEach(([name], i) => {
      const tidy = name === 'report' ? uncut(squash(inputs[i].value)) : squash(inputs[i].value);
      const good = tidy === squash(current.answers[name]);
      inputs[i].className = good ? 'right' : 'wrong';
      if (good) got++;
      else {
        inputs[i].setAttribute('aria-invalid', 'true');
        truth[i].textContent = current.answers[name];
      }
    });
    right += got;
    desk.score.add(got === FIELDS.length);
    desk.score.bonus(got * 10);
    desk.lcd.show(current.text, { codes: false, tone: got === 4 ? 'good' : 'bad' });
    submit.textContent = 'Next';
    desk.tell(got === 4 ? 'All four right.' : `${got} of 4. It was ${Object.values(current.answers).join(', ')}.`, true);
  });

  next();
  return () => ((alive = false), hush());
};

export const climb = (count: number, { step = 1, make, chars = PLAIN.filter((c) => /[A-Z0-9/]/.test(c)) }: { step?: number; make?: () => string; chars?: string[] } = {}): Drill => (desk) => {
  let alive = true;
  let asked = 0;
  let right = 0;
  let wpm = desk.wpm;
  let best = 0;
  let text = '';
  const missed: string[] = [];
  const box = catcher(desk, chars, true, (got) => void check(got));
  desk.body.append(box.el, h('div', { class: 'row center' }, button('Show me', box.giveUp, '', 'hint')));
  const dial = (move = '') => desk.lcd.corner.replaceChildren(h('b', { class: `speed ${move}` }, `${wpm} wpm`));

  function next() {
    if (!alive) return;
    if (asked === count) {
      if (!make && best > progress.topCall) progress.topCall = best;
      saveProgress();
      return desk.done({ ...result(right, count, missed, 0), pass: best >= 24, headline: `${best} wpm` });
    }
    text = make ? make() : makeText('calls', random);
    desk.fill(asked++ / count);
    desk.tell(`${wpm} words a minute.`);
    box.ask();
    void desk.lcd.play(compose(text, { charWpm: wpm, overallWpm: wpm }));
  }

  async function check(got: string) {
    practiced();
    hush();
    const good = squash(got) === squash(text);
    desk.lcd.show(text, { tone: good ? 'good' : 'bad', slips: good ? [] : slipsIn(text, got) });
    desk.tell(good ? `${text}, right.` : `It was ${text}.`, true);
    desk.score.add(good);
    if (good) {
      right++;
      best = Math.max(best, wpm);
    } else missed.push(text);
    wpm = Math.max(10, Math.min(50, wpm + (good ? step : -step)));
    dial(good ? 'up' : 'down');
    await pause(good ? 800 : 1700);
    await breathe(desk);
    next();
  }

  dial();
  next();
  return () => ((alive = false), box.close(), desk.lcd.corner.replaceChildren(), hush());
};

export function drillFor(step: Exclude<Step, { kind: 'contest' }>): Drill {
  switch (step.kind) {
    case 'meet': return meet(step.chars);
    case 'hear': return hear({ pool: step.pool, focus: step.focus, mode: 'fill' });
    case 'challenge': return hear({ pool: step.pool, mode: 'strikes' });
    case 'send': return send(step.pool, step.focus, step.count);
    case 'copy': return copy(step);
    case 'sendText': return sendText(step);
    case 'qso': return qso(step.count);
    case 'climb': return climb(step.count);
  }
}
