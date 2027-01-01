import { compose, hush, practiced, progress, saveProgress, say, settings } from '../app';
import { wordOfTheDay } from '../core/content';
import { LESSONS } from '../core/course';
import { pace, WORD_SPEEDS } from '../core/game';
import { dayKey, recordHeard, recordSent, seen, weight } from '../core/progress';
import { pickWeighted, seeded } from '../core/random';
import { encode } from '../core/morse';
import { board } from './board';
import { bigPlay, ending, frame, touched, type Frame_ } from './desk';
import { button, go, h, label, marks, type View } from './dom';
import { keypad } from './keypad';
import { scorer, type Scorer } from './score';

/** Plain letters and numbers they have met, or the first four. */
export const mine = () => {
  const s = seen(progress).filter((c) => c.length === 1 && /[A-Z0-9]/.test(c));
  return s.length >= 4 ? s : LESSONS[0].chars;
};
const choose = (not: string[] = []) => {
  const pool = mine();
  const from = pool.filter((c) => !not.includes(c));
  return pickWeighted(Math.random, from.length ? from : pool, (c) => weight(progress, c));
};

interface Game {
  title: string;
  /** Where the best score is kept */
  id: string;
  start: (f: Frame_, score: Scorer, end: (n: number, missed: string[]) => void) => () => void;
}

function cabinet({ title, id, start }: Game): View {
  const f = frame({ exit: '#/play' });
  let stop: (() => void) | undefined;
  const clear = () => {
    stop?.();
    stop = undefined;
    f.body.replaceChildren();
    f.lcd.clear();
    f.lcd.corner.replaceChildren();
  };
  function run() {
    clear();
    const score = scorer();
    f.hud.replaceChildren(score.el);
    stop = start(f, score, (n, missed) => {
      clear();
      const best = progress.games[id] ?? 0;
      if (n > best) progress.games[id] = n;
      saveProgress();
      f.fill(0);
      // stars against your own best, so there is always something to chase
      ending(f, { right: n, total: Math.max(n, best, 1), missed: [...new Set(missed)], pass: n > 0, headline: n > best && best ? `${n}, new best` : best ? `${n}, best ${Math.max(n, best)}` : String(n) }, score,
        { passed: n > 0, buttons: [button('Again', run, 'primary big', 'again'), button('Done', go('#/play'))] });
    });
  }
  if (touched()) run();
  else {
    f.lcd.ask();
    f.body.append(bigPlay(run));
  }
  return { title, full: true, el: f.el, leave: () => (stop?.(), hush()) };
}

interface Block { char: string; el: HTMLElement; born: number; fall: number }

/** Blocks drop, clear them before they land. By ear they are blank and the
 * lowest one keeps sounding. By key they are labelled and you send them. */
export const falling = (byKey: boolean) => cabinet({
  id: byKey ? 'fall-key' : 'fall',
  title: byKey ? 'Falling letters, by key' : 'Falling letters',
  start(f, score, end) {
    const field = h('div', { class: 'field' });
    f.lcd.put(field);
    f.lcd.el.classList.add('playfield');
    const missed: string[] = [];
    // the first couple show how it works by lighting up the answer
    let showing = progress.games[byKey ? 'fall-key' : 'fall'] ? 0 : 3;
    let blocks: Block[] = [];
    let cleared = 0;
    let lives = 3;
    let now = 0;
    let last = performance.now();
    let nextAt = 0.3;
    let lane = 0;
    let sounding: Block | undefined;
    let heardAt = 0;
    let over = false;
    const paintLives = () => f.lcd.corner.replaceChildren(...[0, 1, 2].map((i) => h('i', { class: `life${i < lives ? '' : ' lost'}` })), h('b', {}, String(cleared)));
    paintLives();

    const lowest = () => blocks.reduce<Block | undefined>((a, b) => (!a || (now - b.born) / b.fall > (now - a.born) / a.fall ? b : a), undefined);

    async function sound() {
      // keeps repeating the lowest block until it is gone
      while (!over) {
        const b = lowest();
        if (!b) {
          await new Promise((r) => setTimeout(r, 60));
          continue;
        }
        if (b !== sounding) {
          sounding?.el.classList.remove('live');
          sounding = b;
          b.el.classList.add('live');
          heardAt = now;
          keys?.set();
          if (showing > 0) keys?.set('show', b.char);
        }
        await say(compose(b.char, { charWpm: settings.charWpm, overallWpm: settings.charWpm }));
        for (let i = 0; i < 12 && !over && blocks.includes(b); i++) await new Promise((r) => setTimeout(r, 80));
      }
    }

    function drop(b: Block, how: 'hit' | 'land') {
      blocks = blocks.filter((x) => x !== b);
      b.el.replaceChildren(label(b.char));
      b.el.classList.add(how);
      setTimeout(() => b.el.remove(), 450);
    }

    function hit(char: string) {
      if (over) return;
      practiced();
      const live = sounding && blocks.includes(sounding) ? sounding : undefined;
      const targets = byKey ? blocks.filter((b) => b.char === char) : live?.char === char ? [live] : [];
      if (live && !byKey) recordHeard(progress, live.char, targets.length > 0, now - heardAt);
      if (byKey && targets.length) recordSent(progress, char, true);
      if (targets.length) hush();
      if (targets.length) showing--;
      targets.forEach((b) => drop(b, 'hit'));
      cleared += targets.length;
      score.add(targets.length > 0, { seconds: byKey ? undefined : now - heardAt });
      if (targets.length > 1) score.bonus(10 * (targets.length - 1));
      if (!targets.length && !byKey) keys?.set('wrong', char);
      paintLives();
      f.tell(targets.length ? `${label(char)}, ${cleared} cleared.` : `Not ${label(char)}.`, true);
    }

    function land(b: Block) {
      drop(b, 'land');
      lives--;
      missed.push(b.char);
      if (byKey) recordSent(progress, b.char, false);
      else recordHeard(progress, b.char, false);
      score.add(false);
      paintLives();
      f.tell(`${label(b.char)} landed. ${lives} ${lives === 1 ? 'life' : 'lives'} left.`, true);
      if (lives === 0) end(cleared, missed);
    }

    const tick = () => {
      if (over) return;
      const t = performance.now();
      // a hidden tab pauses the game
      now += Math.min((t - last) / 1000, 0.1);
      last = t;
      const speed = pace(cleared);
      if (now >= nextAt || (!blocks.length && now > nextAt - speed.every + 0.5)) {
        const char = choose(byKey ? [] : blocks.slice(-1).map((b) => b.char));
        lane = (lane + 1 + Math.floor(Math.random() * 4)) % 6;
        const el = h('div', { class: 'block' }, byKey ? label(char) : '', byKey && showing > 0 ? marks(encode(char).words[0][0].code) : '');
        el.style.left = `${3 + lane * 16}%`;
        field.append(el);
        blocks.push({ char, el, born: now, fall: speed.fall * (byKey ? 1.4 : 1) });
        nextAt = now + speed.every * (byKey ? 1.3 : 1);
      }
      const floor = field.clientHeight - 52;
      for (const b of [...blocks]) {
        const part = (now - b.born) / b.fall;
        b.el.style.transform = `translateY(${Math.min(part, 1) * floor}px)`;
        if (part >= 1) land(b);
        if (over) return;
      }
      requestAnimationFrame(tick);
    };

    const pad = byKey ? keypad({ onChar: (c) => hit(c.text), wanted: () => blocks.map((b) => encode(b.char).words[0][0].code) }) : undefined;
    const keys = byKey ? undefined : board([...mine()].sort(), { onPress: hit });
    f.body.append(pad?.el ?? keys!.el);
    requestAnimationFrame(tick);
    if (!byKey) void sound();
    return () => {
      over = true;
      f.lcd.el.classList.remove('playfield');
      keys?.close();
      pad?.close();
      hush();
    };
  },
});

export const sprint = () => cabinet({
  id: 'sprint', title: 'Sixty seconds',
  start(f, score, end) {
    let left = 60;
    let right = 0;
    let char = '';
    let over = false;
    let heardAt = 0;
    const missed: string[] = [];
    let last = performance.now();
    const time = h('b', { class: 'clock' }, '60');
    const count = h('b', { class: 'tally' }, '0');
    f.lcd.put(h('div', { class: 'sprint' }, time, count));

    function next() {
      char = choose([char]);
      const message = compose(char, { charWpm: settings.charWpm, overallWpm: settings.charWpm });
      heardAt = performance.now() + message.duration * 1000;
      void say(message);
    }
    function answer(guess: string) {
      if (over) return;
      practiced();
      const good = guess === char;
      const seconds = Math.max(0.1, (performance.now() - heardAt) / 1000);
      recordHeard(progress, char, good, seconds);
      score.add(good, { seconds });
      keys.set();
      keys.set('right', char);
      if (good) right++;
      else {
        left -= 2;
        missed.push(char);
        keys.set('wrong', guess);
      }
      f.lcd.tone(good ? 'good' : 'bad');
      count.textContent = String(right);
      f.tell(good ? `${char}.` : `That was ${char}.`, true);
      next();
    }
    const keys = board([...mine()].sort(), { onPress: answer, onEnter: () => void say(compose(char, { charWpm: settings.charWpm, overallWpm: settings.charWpm })) });
    f.body.append(keys.el);
    const timer = window.setInterval(() => {
      const t = performance.now();
      left -= (t - last) / 1000;
      last = t;
      time.textContent = String(Math.max(0, Math.ceil(left)));
      f.fill(1 - Math.max(0, left) / 60);
      if (left <= 0) end(right, missed);
    }, 100);
    next();
    return () => {
      over = true;
      clearInterval(timer);
      keys.close();
      hush();
    };
  },
});

/** One word a day. It starts fast and slows down with every miss. */
export function word(): View {
  const day = dayKey(new Date());
  const answer = wordOfTheDay(seeded(Number(day.replace(/-/g, ''))));
  const f = frame({ exit: '#/play' });
  const rows = h('ol', { class: 'guesses' });
  let text = '';
  let turn = 0;
  let open = false;
  let keys: ReturnType<typeof board> | undefined;
  const score = scorer();
  const play = (wpm = WORD_SPEEDS[turn]) => void say(compose(answer, { charWpm: Math.max(wpm, settings.charWpm), overallWpm: wpm }));
  const cells = (guess: string, state: (i: number) => string) => h('span', { class: 'cells' }, ...[...answer].map((_, i) => h('b', { class: state(i) }, guess[i] ?? '')));
  const current = h('li');
  const paint = () => current.replaceChildren(cells(text, (i) => (i === text.length ? 'next' : '')), h('small', {}, `${WORD_SPEEDS[turn]} wpm`));

  function finish(wpm: number, won?: HTMLElement) {
    open = false;
    keys?.close();
    f.fill(1);
    f.lcd.el.classList.remove('list');
    f.lcd.show(answer, { tone: wpm ? 'good' : 'bad' });
    f.lcd.note(wpm ? `${wpm} wpm` : '');
    f.tell(`${wpm ? `Got it at ${wpm} words a minute` : 'Missed it'}. The word was ${answer}. A new one comes up tomorrow.`, true);
    f.body.replaceChildren(rows, won ?? '', h('p', { class: 'center' }, 'New word tomorrow'), h('div', { class: 'row center' }, button('Done', go('#/play'), 'primary big', 'check'), button('Hear it', () => void f.lcd.play(compose(answer, { charWpm: settings.charWpm, overallWpm: 15 })), '', 'sound')));
    current.remove();
  }

  function guess() {
    if (!open || text.length < answer.length) return;
    practiced();
    const speed = WORD_SPEEDS[turn];
    const good = text === answer;
    const said = text;
    current.before(h('li', {}, cells(said, (i) => (said[i] === answer[i] ? 'hit' : 'miss')), h('small', {}, `${speed} wpm`)));
    f.tell([...said].map((c, i) => `${c} ${c === answer[i] ? 'right' : 'wrong'}`).join(', '), true);
    score.add(good);
    f.fill((turn + 1) / WORD_SPEEDS.length);
    text = '';
    if (good || ++turn === WORD_SPEEDS.length) {
      progress.words[day] = good ? speed : 0;
      if (good) score.bonus(speed * 2);
      saveProgress();
      return finish(good ? speed : 0, score.wrapUp());
    }
    paint();
    setTimeout(() => open && play(), 500);
  }

  function begin() {
    open = true;
    f.hud.replaceChildren(score.el);
    f.lcd.put(rows);
    rows.append(current);
    f.lcd.el.classList.add('list');
    keys = board([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'], {
      onPress: (c) => text.length < answer.length && ((text += c), paint()),
      onBack: () => ((text = text.slice(0, -1)), paint()),
      onDone: () => (text ? guess() : play()),
    });
    f.body.replaceChildren(keys.el, h('div', { class: 'row center' }, button('Again', () => play(), '', 'again')));
    paint();
    play();
  }

  const done = progress.words[day];
  if (done !== undefined) finish(done);
  else if (touched()) begin();
  else f.body.append(bigPlay(begin));
  return { title: 'Word of the day', full: true, leave: () => (keys?.close(), hush()), el: f.el };
}
