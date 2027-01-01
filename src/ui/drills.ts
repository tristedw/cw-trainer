import { compose, hush, practiced, progress, saveProgress, say, settings } from '../app';
import { makeQso, makeText, SHORTHAND, uncut, wordsFrom } from '../core/content';
import type { Step } from '../core/course';
import { fill, headStart } from '../core/game';
import { critique, type Keyed } from '../core/key';
import { encode } from '../core/morse';
import { recordHeard, recordSent, strength, weight } from '../core/progress';
import { pickWeighted } from '../core/random';
import type { Schedule } from '../core/timing';
import { h, label, marks } from './dom';
import { keypad } from './keypad';
import type { Scorer } from './score';
import { drawTape } from './tape';

export interface Result {
  right: number;
  total: number;
  missed: string[];
  pass: boolean;
  /** Anything worth saying past the score */
  note?: string;
}

export interface Desk {
  /** Where the controls go */
  body: HTMLElement;
  tape: HTMLCanvasElement;
  /** One line under the tape that screen readers hear */
  status: HTMLElement;
  count: (done: number, total: number, what?: string) => void;
  score: Scorer;
  done: (r: Result) => void;
  wpm: number;
}

/** Starts a drill and returns how to stop it. */
export type Drill = (desk: Desk) => () => void;

const random = Math.random;
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** The extra time between questions from settings. */
const breathe = () => pause(settings.gap * 1000);
const codeOf = (char: string) => encode(char).words[0][0].code;
const BLANK: Schedule = { marks: [], symbols: [], duration: 0 };

const speed = (desk: Desk) => ({ charWpm: Math.max(settings.charWpm, desk.wpm), overallWpm: desk.wpm });
const result = (right: number, total: number, missed: string[], need: number): Result => ({ right, total, missed: [...new Set(missed)], pass: right / total >= need });

function tell(desk: Desk, text: string | (string | Node)[], tone: '' | 'good' | 'bad' = ''): void {
  // prompts stay quiet so a screen reader doesn't talk over the morse
  desk.status.setAttribute('aria-live', tone ? 'assertive' : 'off');
  desk.status.className = `status ${tone}`;
  desk.status.replaceChildren(...(typeof text === 'string' ? [text] : text));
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

export const meet = (chars: string[]): Drill => (desk) => {
  let alive = true;
  const tiles = chars.map((char) =>
    h('button', { type: 'button', class: 'tile', onclick: () => void play(char) }, h('b', {}, label(char)), marks(codeOf(char))));
  const go = h('button', { type: 'button', class: 'primary', disabled: true, onclick: () => desk.done({ right: 1, total: 1, missed: [], pass: true }) }, 'I know the sounds, drill me');
  desk.body.append(h('div', { class: 'tiles' }, ...tiles), h('div', { class: 'row' }, go));

  async function play(char: string): Promise<boolean> {
    practiced();
    const message = compose(char, speed(desk));
    tiles.forEach((t, i) => t.classList.toggle('on', chars[i] === char));
    tell(desk, `This is ${label(char)}. Listen to the whole sound, don't count.`);
    const ended = await say(message);
    if (ended && alive) drawTape(desk.tape, message);
    return ended;
  }

  void (async () => {
    for (const char of chars) {
      for (let i = 0; i < 3; i++) {
        // stops for good once they start pressing letters themselves
        if (!alive || !(await play(char))) return;
        await pause(450);
      }
      if (!alive) return;
      await pause(300);
    }
    go.disabled = false;
    tell(desk, 'Press any of them to hear it again.');
  })();
  // pressing a letter skips ahead, so the button opens up either way
  tiles.forEach((t) => t.addEventListener('click', () => (go.disabled = false)));
  return () => ((alive = false), hush());
};

const TYPED: Record<string, string> = { '=': '<BT>', '+': '<AR>' };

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
}

const shuffle = <T>(list: T[]) => list.map((v) => [random(), v] as const).sort((a, b) => a[0] - b[0]).map(([, v]) => v);

export const hear = ({ pool, focus = [], mode, count = 20 }: HearOptions): Drill => (desk) => {
  // mixing in every letter so far would take all day, the shakiest few will do
  const rest = pool.filter((c) => !focus.includes(c)).sort((a, b) => weight(progress, b) - weight(progress, a));
  const asking = mode === 'fill' && focus.length ? [...focus, ...rest.slice(0, 7)] : pool;
  const levels = new Map(asking.map((c) => [c, mode === 'fill' ? headStart(progress, c, focus.includes(c) || !focus.length) : 0]));
  const noHints = mode === 'once' || mode === 'strikes';
  const choose = chooser(pool, focus, 'heard');
  let deck: string[] = [];
  let alive = true;
  let asked = 0;
  let right = 0;
  let strikes = 0;
  let char = '';
  let endedAt = 0;
  let firstTry = true;
  let helped = false;
  let hints = 0;
  let busy = true;
  let missed: string[] = [];

  // a big pad is quicker to search in order
  const layout = asking.length > 12 ? [...asking].sort((a, b) => Number(a.length > 1) - Number(b.length > 1) || Number(/\d/.test(a)) - Number(/\d/.test(b)) || a.localeCompare(b)) : asking;
  const keys = new Map(layout.map((c) => [c, h('button', { type: 'button', class: 'letter', onclick: () => void answer(c) }, h('span', {}, label(c)), mode === 'fill' && h('i', { class: 'fill' }))]));
  const lives = h('p', { class: 'strikes', role: 'status' });
  const hintButton = h('button', { type: 'button', onclick: () => void hint() }, 'Hint');
  desk.body.append(
    mode === 'strikes' ? lives : '',
    h('div', { class: `letters${asking.length > 12 ? ' many' : ''}` }, ...keys.values()),
    h('div', { class: 'row' },
      h('button', { type: 'button', onclick: () => void replay() }, 'Play again'),
      mode === 'once' ? h('button', { type: 'button', onclick: () => void answer('') }, "Don't know") : mode === 'strikes' ? '' : hintButton),
    h('p', { class: 'hint' }, mode === 'fill' ? 'Fill every letter to finish. Quick answers fill faster, hints fill slower. You can type too, and Enter plays it again.' : 'You can type the answer. Enter plays it again.'),
  );

  const paint = () => keys.forEach((k, c) => k.style.setProperty('--fill', String(levels.get(c) ?? 0)));
  const full = () => [...levels.values()].filter((l) => l >= 1).length;
  const over = () => (mode === 'fill' ? full() === asking.length : mode === 'count' ? asked === count : asked > 0 && !deck.length);

  function deal() {
    asked = right = strikes = 0;
    missed = [];
    deck = mode === 'once' ? shuffle(pool) : mode === 'strikes' ? [...shuffle(pool), ...(pool.length > 20 ? [] : shuffle(pool))] : [];
    lives.textContent = 'Three misses and it starts over.';
  }

  function pick(): string {
    if (mode === 'count') return choose();
    if (mode !== 'fill') return deck.pop()!;
    const open = asking.filter((c) => levels.get(c)! < 1);
    // a full one sneaks in now and then, or the last letter would be a giveaway
    const from = (open.length < 3 ? [...open, ...open, ...shuffle(asking.filter((c) => !open.includes(c))).slice(0, 3)] : open).filter((c, _, all) => c !== char || all.every((x) => x === char));
    return pickWeighted(random, from, (c) => 1.3 - levels.get(c)!);
  }

  async function play() {
    const message = compose(char, speed(desk));
    endedAt = performance.now() + (message.duration + 0.15) * 1000;
    await say(message);
  }
  const replay = () => {
    if (busy) return;
    if (!noHints) helped = true;
    return play();
  };

  async function next() {
    if (!alive) return;
    if (over()) return desk.done(result(right, asked, missed, mode === 'count' ? 0.85 : 0));
    char = pick();
    asked++;
    if (mode === 'fill') desk.count(full(), asking.length, 'full');
    else desk.count(asked, mode === 'count' ? count : asked + deck.length);
    firstTry = true;
    helped = false;
    hints = 0;
    busy = false;
    hintButton.textContent = 'Hint';
    drawTape(desk.tape, BLANK);
    keys.forEach((k) => k.classList.remove('wrong', 'right'));
    tell(desk, 'What was that?');
    await play();
  }

  /** First the dits and dahs, then the answer. */
  async function hint() {
    if (busy) return;
    helped = true;
    hints++;
    if (hints === 1) {
      hintButton.textContent = 'Tell me';
      tell(desk, ['It looks like ', marks(codeOf(char))]);
      await play();
    } else void answer('');
  }

  async function answer(guess: string) {
    if (!alive || busy || !char || (guess && !asking.includes(guess))) return;
    practiced();
    const good = guess === char;
    const seconds = Math.max(0.1, (performance.now() - endedAt) / 1000);
    if (firstTry) {
      recordHeard(progress, char, good && hints === 0, seconds);
      desk.score.add(good, { seconds, helped });
      if (good && hints === 0) right++;
      else missed.push(char);
    }
    if (mode === 'fill' && (good || firstTry)) levels.set(char, fill(levels.get(char)!, good, seconds, helped || !firstTry));
    paint();
    firstTry = false;
    drawTape(desk.tape, compose(char, speed(desk)));

    if (mode === 'strikes' && !good) {
      busy = true;
      strikes++;
      lives.textContent = strikes >= 3 ? 'Three misses. From the top.' : `${strikes} ${strikes === 1 ? 'miss' : 'misses'}, ${3 - strikes} left.`;
      tell(desk, `That was ${label(char)}.`, 'bad');
      await play();
      await pause(900);
      if (!alive) return;
      if (strikes >= 3) deal();
      else deck.unshift(char); // comes back at the end
      await breathe();
      return next();
    }
    if (good || mode === 'once') {
      busy = true;
      if (good) keys.get(char)!.classList.add('right');
      tell(desk, good ? `${label(char)}, right.` : `That was ${label(char)}.`, good ? 'good' : 'bad');
      await pause(good ? 450 : 1000);
      await breathe();
      return next();
    }
    if (guess) keys.get(guess)!.classList.add('wrong');
    tell(desk, `${guess ? `Not ${label(guess)}. ` : ''}That was ${label(char)}. Press it to go on.`, 'bad');
    await breathe();
    if (alive && !busy) await play();
  }

  const type = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Enter') {
      // someone tabbing between the buttons needs Enter to press them
      if (e.target instanceof HTMLElement && e.target.matches('button:focus-visible')) return;
      e.preventDefault();
      void replay();
    } else if (e.key.length === 1 && e.key !== ' ') void answer(TYPED[e.key] ?? e.key.toUpperCase());
  };
  window.addEventListener('keydown', type);
  deal();
  paint();
  void next();
  return () => {
    alive = false;
    window.removeEventListener('keydown', type);
    hush();
  };
};

export const send = (pool: string[], focus: string[], count: number): Drill => (desk) => {
  let alive = true;
  let asked = 0;
  let right = 0;
  let char = '';
  let firstTry = true;
  let busy = false;
  const missed: string[] = [];
  const choose = chooser(pool, focus, 'sent');
  const prompt = h('p', { class: 'prompt' });
  const pad = keypad({ onChar: (c) => void check(c), patience: 3.2, tape: desk.tape, onDown: hush });
  desk.body.append(prompt, pad.el, h('div', { class: 'row' },
    h('button', { type: 'button', onclick: () => void say(compose(char, speed(desk))) }, 'Hear it')));

  function next() {
    if (!alive) return;
    if (asked === count) return desk.done(result(right, count, missed, 0.8));
    char = choose();
    desk.count(++asked, count);
    firstTry = true;
    busy = false;
    prompt.textContent = label(char);
    pad.clear();
    drawTape(desk.tape, BLANK);
    tell(desk, `Send ${label(char)}.`);
  }

  async function check(c: Keyed) {
    if (busy) return;
    practiced();
    const good = c.code === codeOf(char);
    if (firstTry) {
      recordSent(progress, char, good);
      desk.score.add(good);
      if (good) right++;
      else missed.push(char);
    }
    firstTry = false;
    if (good) {
      busy = true;
      const tip = critique(c);
      tell(desk, `${label(char)}, good. ${tip}`, 'good');
      await pause(tip ? 1600 : 700);
      await breathe();
      next();
    } else {
      const sent = c.text === '*' ? "That isn't a letter." : `That came out as ${label(c.text)}.`;
      tell(desk, [`${sent} ${label(char)} is `, marks(codeOf(char))], 'bad');
    }
  }

  next();
  return () => {
    alive = false;
    pad.close();
    hush();
  };
};

type TextStep = Extract<Step, { kind: 'copy' | 'sendText' }>;

function texts(step: TextStep): () => string {
  const words = step.known ? wordsFrom(step.known, step.focus) : undefined;
  let last = '';
  return () => {
    let text = last;
    while (text === last) text = makeText(step.text, random, words);
    return (last = text);
  };
}

const squash = (s: string) => s.toUpperCase().replace(/\s+/g, '');

function copyBox(name: string, onsubmit: () => void) {
  const input = h('input', { id: 'copy', type: 'text', autocomplete: 'off', autocapitalize: 'characters', autocorrect: 'off', spellcheck: 'false' });
  const check = h('button', { type: 'submit', class: 'primary' }, 'Check');
  const form = h('form', { class: 'copy' }, h('label', { for: 'copy' }, name), h('div', { class: 'send' }, input, check));
  form.addEventListener('submit', (e) => (e.preventDefault(), onsubmit()));
  return { form, input, check };
}

/** The right text with the characters they got wrong marked. */
function compare(wanted: string, got: string): Node[] {
  const given = squash(got);
  let i = 0;
  return [...wanted].map((c) => (c === ' ' ? document.createTextNode(' ') : h('span', { class: given[i++] === c ? '' : 'slip' }, c)));
}

export const copy = (step: TextStep): Drill => (desk) => {
  let alive = true;
  let asked = 0;
  let right = 0;
  let text = '';
  let checked = false;
  const missed: string[] = [];
  const choose = texts(step);
  const box = copyBox('What you hear', () => void check());
  desk.body.append(box.form, h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => (void play(), box.input.focus()) }, 'Play again')));

  const play = () => say(compose(text, speed(desk)));

  function next() {
    if (!alive) return;
    if (asked === step.count) return desk.done(result(right, step.count, missed, 0.8));
    text = choose();
    desk.count(++asked, step.count);
    checked = false;
    box.input.value = '';
    box.input.readOnly = false;
    box.check.textContent = 'Check';
    box.input.focus();
    drawTape(desk.tape, BLANK);
    tell(desk, 'Listen, then type it.');
    void play();
  }

  async function check() {
    if (checked) return next();
    const got = box.input.value;
    if (!got.trim()) return void play();
    practiced();
    checked = true;
    box.input.readOnly = true;
    box.check.textContent = 'Next';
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
    drawTape(desk.tape, compose(text, { charWpm: speed(desk).charWpm, overallWpm: speed(desk).charWpm }));
    const meaning = SHORTHAND[text] && step.text === 'shorthand' ? `, ${SHORTHAND[text]}` : '';
    tell(desk, good ? `${text}${meaning}. Right.` : ['It was ', h('b', {}, ...compare(text, got)), `${meaning}.`], good ? 'good' : 'bad');
    const now = asked;
    if (good) {
      await pause(meaning ? 1800 : 900);
      await breathe();
      if (asked === now && checked) next();
    }
  }

  next();
  return () => ((alive = false), hush());
};

export const sendText = (step: TextStep): Drill => (desk) => {
  let alive = true;
  let asked = 0;
  let right = 0;
  let text = '';
  let wanted: string[] = [];
  let at = 0;
  let slips = 0;
  let tip = '';
  let busy = false;
  const missed: string[] = [];
  const choose = texts(step);
  const prompt = h('p', { class: 'prompt text' });
  const pad = keypad({ onChar: (c) => void check(c), patience: 2.5, tape: desk.tape, onDown: hush });
  desk.body.append(prompt, pad.el, h('div', { class: 'row' },
    h('button', { type: 'button', onclick: () => void say(compose(text, { charWpm: settings.sendWpm, overallWpm: settings.sendWpm })) }, 'Hear it'),
    h('button', { type: 'button', onclick: restart }, 'Start over')));

  function restart() {
    at = slips = 0;
    tip = '';
    busy = false;
    wanted = encode(text).words.flat().map((s) => s.code);
    prompt.replaceChildren(...[...text].map((c) => h('span', {}, c)));
    pad.clear();
    drawTape(desk.tape, BLANK);
    tell(desk, 'Send it at a speed you can keep even.');
  }

  function next() {
    if (!alive) return;
    if (asked === step.count) return desk.done(result(right, step.count, missed, 0.75));
    text = choose();
    desk.count(++asked, step.count);
    restart();
  }

  async function check(c: Keyed) {
    if (busy) return;
    practiced();
    const good = c.code === wanted[at];
    const letters = [...prompt.children].filter((s) => s.textContent !== ' ');
    const letter = letters[at]?.textContent ?? '';
    letters[at]?.classList.add(good ? 'sent' : 'slip');
    recordSent(progress, letter === '=' ? '<BT>' : letter, good);
    saveProgress();
    if (!good) slips++;
    tip ||= critique(c);
    if (!good) tell(desk, `${c.text === '*' ? 'That letter was not readable' : `${letter} came out as ${label(c.text)}`}. Keep going.`, 'bad');
    if (++at < wanted.length) return;
    busy = true;
    // one slip in something long is still good copy
    const pass = slips <= Math.floor(wanted.length / 8);
    desk.score.add(pass);
    if (pass) right++;
    else missed.push(text);
    tell(desk, `${pass ? 'Good copy.' : `${slips} ${slips === 1 ? 'letter' : 'letters'} off.`} ${tip}`, pass ? 'good' : 'bad');
    await pause(tip || !pass ? 2000 : 1000);
    await breathe();
    if (busy) next();
  }

  next();
  return () => {
    alive = false;
    pad.close();
    hush();
  };
};

const FIELDS = [['call', 'Their call'], ['report', 'Report they gave you'], ['name', 'Name'], ['town', 'Location']] as const;

export const qso = (count: number): Drill => (desk) => {
  let alive = true;
  let asked = 0;
  let right = 0;
  let current = makeQso(random, settings.myCall);
  let checked = false;
  const missed: string[] = [];
  const inputs = FIELDS.map(([name]) => h('input', { id: name, type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' }));
  const button = h('button', { type: 'submit', class: 'primary' }, 'Check');
  const script = h('p', { class: 'script' });
  const form = h('form', { class: 'fields' },
    ...FIELDS.map(([name, text], i) => h('div', {}, h('label', { for: name }, text), inputs[i])),
    h('div', { class: 'row' }, button, h('button', { type: 'button', onclick: () => void play() }, 'Play again')));
  desk.body.append(form, script);
  const play = () => say(compose(current.text, speed(desk)));

  function next() {
    if (!alive) return;
    if (asked === count) return desk.done(result(right, count * FIELDS.length, missed, 0.75));
    current = makeQso(random, settings.myCall);
    desk.count(++asked, count);
    checked = false;
    inputs.forEach((i) => ((i.value = ''), (i.className = ''), i.removeAttribute('aria-invalid')));
    script.textContent = '';
    button.textContent = 'Check';
    drawTape(desk.tape, BLANK);
    tell(desk, 'Somebody came back to your CQ. Most things get sent twice.');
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
    FIELDS.forEach(([name, text], i) => {
      const tidy = name === 'report' ? uncut(squash(inputs[i].value)) : squash(inputs[i].value);
      const good = tidy === squash(current.answers[name]);
      inputs[i].className = good ? 'right' : 'wrong';
      if (!good) {
        inputs[i].setAttribute('aria-invalid', 'true');
        missed.push(text);
      } else got++;
    });
    right += got;
    desk.score.add(got === FIELDS.length);
    desk.score.bonus(got * 10);
    script.textContent = current.text;
    button.textContent = asked === count ? 'See the result' : 'Next contact';
    tell(desk, got === 4 ? 'All four right.' : `${got} of 4. It was ${Object.values(current.answers).join(', ')}.`, got === 4 ? 'good' : 'bad');
  });

  next();
  return () => ((alive = false), hush());
};

export const climb = (count: number): Drill => (desk) => {
  let alive = true;
  let asked = 0;
  let right = 0;
  let wpm = desk.wpm;
  let best = 0;
  let text = '';
  let checked = false;
  const missed: string[] = [];
  const box = copyBox('Callsign', () => void check());
  desk.body.append(box.form, h('p', { class: 'hint' }, 'You only hear each one once.'));

  function next() {
    if (!alive) return;
    if (asked === count) {
      const record = best > progress.topCall;
      if (record) progress.topCall = best;
      saveProgress();
      return desk.done({ ...result(right, count, missed, 0), pass: best >= 24, note: `Fastest call copied: ${best} wpm${record ? ', your best yet' : ''}.${best >= 24 ? '' : ' Get one at 24 to pass.'}` });
    }
    text = makeText('calls', random);
    desk.count(++asked, count);
    checked = false;
    box.input.value = '';
    box.input.focus();
    tell(desk, `${wpm} wpm`);
    void say(compose(text, { charWpm: wpm, overallWpm: wpm }));
  }

  async function check() {
    if (checked || !box.input.value.trim()) return;
    checked = true;
    practiced();
    hush();
    const good = squash(box.input.value) === text;
    tell(desk, good ? `${text}, right.` : ['It was ', h('b', {}, ...compare(text, box.input.value)), '.'], good ? 'good' : 'bad');
    drawTape(desk.tape, compose(text, { charWpm: wpm, overallWpm: wpm }));
    desk.score.add(good);
    if (good) {
      right++;
      best = Math.max(best, wpm);
    } else missed.push(text);
    wpm = Math.max(10, Math.min(50, wpm + (good ? 1 : -1)));
    await pause(good ? 800 : 1800);
    await breathe();
    drawTape(desk.tape, BLANK);
    next();
  }

  next();
  return () => ((alive = false), hush());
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
