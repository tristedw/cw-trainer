import { compose, hush, practiced, progress, saveProgress, say, settings } from '../app';
import { wordOfTheDay } from '../core/content';
import { ALL_CHARS, LESSONS } from '../core/course';
import { pace, WORD_SPEEDS } from '../core/game';
import { dayKey, recordHeard, recordSent, seen, weight } from '../core/progress';
import { pickWeighted, seeded } from '../core/random';
import { h, label, type View } from './dom';
import { keypad } from './keypad';
import { scorer, type Scorer } from './score';
import { volumeDial } from './volume';

const go = (hash: string) => () => (location.hash = hash);
const button = (text: string, onclick: () => void, primary = false) => h('button', { type: 'button', class: primary ? 'primary' : false, onclick }, text);
/** Plain letters and numbers they have met, or the first four. */
const mine = () => {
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
  intro: string;
  /** Where the best score is kept */
  id: string;
  unit: string;
  start: (stage: HTMLElement, score: Scorer, set: (n: number, note?: string) => void, end: (n: number, note?: string) => void) => () => void;
}

/** The screen around a game: start, score, how it went. */
function cabinet({ title, intro, id, unit, start }: Game): View {
  let stop: (() => void) | undefined;
  const best = () => progress.games[id] ?? 0;
  const points = h('p', { class: 'count' });
  const hud = h('div', { class: 'huds' });
  const stage = h('div', { class: 'stage-box' });

  function ready(top: Node[] = []) {
    stop?.();
    stop = undefined;
    hud.replaceChildren();
    points.textContent = best() ? `Best ${best()}` : '';
    const play = button(top.length ? 'Play again' : 'Start', run, true);
    stage.replaceChildren(h('div', { class: 'work' }, ...top, top.length ? '' : h('p', { class: 'intro' }, intro),
      h('div', { class: 'row' }, play, button('Other games', go('#/arcade'))), h('div', { class: 'quick' }, volumeDial())));
    play.focus({ preventScroll: true });
  }

  function run() {
    const score = scorer();
    hud.replaceChildren(score.el);
    const box = h('div');
    stage.replaceChildren(box);
    const set = (n: number, note = '') => (points.textContent = `${n} ${unit}${note}`);
    set(0);
    stop = start(box, score, set, (n, note = '') => {
      stop?.();
      stop = undefined;
      const record = n > best();
      if (record) progress.games[id] = n;
      saveProgress();
      ready([h('p', { class: 'score' }, `${n} ${unit}`), h('p', { class: 'intro' }, `${record ? 'Your best yet.' : `Your best is ${best()}.`} ${note}`), score.wrapUp()]);
    });
  }
  ready();
  return {
    title, leave: () => (stop?.(), hush()),
    el: h('section', { class: 'desk' }, h('div', { class: 'desk-head' }, h('h1', {}, title), h('div', { class: 'huds' }, hud, points)), stage),
  };
}

interface Block { char: string; el: HTMLElement; born: number; fall: number }

/** Blocks drop, clear them before they land. By ear they are blank and the
 * lowest one keeps sounding. By key they are labelled and you send them. */
function falling(byKey: boolean): View {
  return cabinet({
    id: byKey ? 'fall-key' : 'fall',
    title: byKey ? 'Falling letters, by key' : 'Falling letters',
    intro: byKey
      ? 'Letters drop. Send one on the key to knock it out, and every copy of it goes too. Three landings and it is over.'
      : 'Blank blocks drop. The lowest one sounds, type what it is to knock it out. Three landings and it is over.',
    unit: 'cleared',
    start(stage, score, set, end) {
      const field = h('div', { class: 'field-box' });
      const status = h('p', { class: 'status', role: 'status' }, 'Three lives.');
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
          }
          await say(compose(b.char, { charWpm: settings.charWpm, overallWpm: settings.charWpm }));
          for (let i = 0; i < 12 && !over && blocks.includes(b); i++) await new Promise((r) => setTimeout(r, 80));
        }
      }

      function drop(b: Block, how: 'hit' | 'land') {
        blocks = blocks.filter((x) => x !== b);
        b.el.textContent = label(b.char);
        b.el.classList.add(how);
        setTimeout(() => b.el.remove(), 350);
      }

      function hit(char: string) {
        if (over) return;
        practiced();
        const targets = byKey ? blocks.filter((b) => b.char === char) : sounding && blocks.includes(sounding) && sounding.char === char ? [sounding] : [];
        if (!byKey && sounding && blocks.includes(sounding)) recordHeard(progress, sounding.char, targets.length > 0, now - heardAt);
        if (byKey && targets.length) recordSent(progress, char, true);
        if (targets.length) hush();
        targets.forEach((b) => drop(b, 'hit'));
        cleared += targets.length;
        score.add(targets.length > 0, { seconds: byKey ? undefined : now - heardAt });
        if (targets.length > 1) score.bonus(10 * (targets.length - 1));
        set(cleared);
        if (!targets.length) status.textContent = `Not ${label(char)}.`;
        else status.textContent = targets.length > 1 ? `${label(char)}, ${targets.length} at once.` : `${label(char)}.`;
      }

      function land(b: Block) {
        drop(b, 'land');
        lives--;
        if (byKey) recordSent(progress, b.char, false);
        else recordHeard(progress, b.char, false);
        score.add(false);
        status.textContent = `${label(b.char)} landed. ${lives} ${lives === 1 ? 'life' : 'lives'} left.`;
        if (lives === 0) end(cleared, `The last one was ${label(b.char)}.`);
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
          const el = h('div', { class: 'block' }, byKey ? label(char) : '');
          el.style.left = `${4 + lane * 15.5}%`;
          field.append(el);
          blocks.push({ char, el, born: now, fall: speed.fall * (byKey ? 1.4 : 1) });
          nextAt = now + speed.every * (byKey ? 1.3 : 1);
        }
        const floor = field.clientHeight - 48;
        for (const b of [...blocks]) {
          const part = (now - b.born) / b.fall;
          b.el.style.transform = `translateY(${Math.min(part, 1) * floor}px)`;
          if (part >= 1) land(b);
          if (over) return;
        }
        requestAnimationFrame(tick);
      };

      const pad = byKey ? keypad({ onChar: (c) => hit(c.text) }) : undefined;
      const keys = byKey ? undefined : h('div', { class: 'letters many' }, ...[...mine()].sort().map((c) => h('button', { type: 'button', class: 'letter', onclick: () => hit(c) }, label(c))));
      const type = (e: KeyboardEvent) => {
        if (!byKey && !e.ctrlKey && !e.metaKey && !e.altKey && /^[a-z0-9]$/i.test(e.key)) hit(e.key.toUpperCase());
      };
      window.addEventListener('keydown', type);
      stage.append(field, h('div', { class: 'work' }, status, h('div', { class: 'body' }, pad?.el ?? keys!)));
      requestAnimationFrame(tick);
      if (!byKey) void sound();
      return () => {
        over = true;
        window.removeEventListener('keydown', type);
        pad?.close();
        hush();
      };
    },
  });
}

const sprint = () => cabinet({
  id: 'sprint', title: 'Sixty seconds', unit: 'right',
  intro: 'Name as many as you can in a minute. A miss costs you two seconds.',
  start(stage, score, set, end) {
    let left = 60;
    let right = 0;
    let char = '';
    let over = false;
    let heardAt = 0;
    const missed: string[] = [];
    const time = h('p', { class: 'clock' }, '60');
    const status = h('p', { class: 'status', role: 'status' });
    let last = performance.now();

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
      if (good) right++;
      else {
        left -= 2;
        missed.push(char);
      }
      status.textContent = good ? `${char}.` : `That was ${char}.`;
      set(right);
      next();
    }
    const timer = window.setInterval(() => {
      const t = performance.now();
      left -= (t - last) / 1000;
      last = t;
      time.textContent = String(Math.max(0, Math.ceil(left)));
      if (left <= 0) end(right, missed.length ? `Missed: ${[...new Set(missed)].join(', ')}.` : 'Not one miss.');
    }, 100);
    const type = (e: KeyboardEvent) => {
      if (!e.ctrlKey && !e.metaKey && !e.altKey && /^[a-z0-9]$/i.test(e.key)) answer(e.key.toUpperCase());
    };
    window.addEventListener('keydown', type);
    stage.append(h('div', { class: 'work' }, time, status, h('div', { class: 'body' },
      h('div', { class: 'letters many' }, ...[...mine()].sort().map((c) => h('button', { type: 'button', class: 'letter', onclick: () => answer(c) }, c))))));
    next();
    return () => {
      over = true;
      clearInterval(timer);
      window.removeEventListener('keydown', type);
      hush();
    };
  },
});

function word(): View {
  const day = dayKey(new Date());
  const answer = wordOfTheDay(seeded(Number(day.replace(/-/g, ''))));
  const input = h('input', { id: 'guess', type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: answer.length });
  const rows = h('ol', { class: 'guesses' });
  const body = h('div', { class: 'work' });
  let turn = 0;
  let score: Scorer | undefined;
  const play = () => say(compose(answer, { charWpm: WORD_SPEEDS[turn], overallWpm: WORD_SPEEDS[turn] }));

  function finish(wpm: number, news?: HTMLElement) {
    body.replaceChildren(rows, h('p', { class: 'score' }, wpm ? `${answer} at ${wpm} wpm` : `It was ${answer}`),
      news ?? '', h('p', { class: 'intro' }, 'A new word comes up tomorrow.'), h('div', { class: 'row' }, button('Other games', go('#/arcade'), true), button('Hear it', () => void say(compose(answer, { charWpm: 20, overallWpm: 15 })))));
  }

  function begin() {
    score = scorer();
    const status = h('p', { class: 'status', role: 'status' }, `${answer.length} letters at ${WORD_SPEEDS[0]} wpm.`);
    const form = h('form', { class: 'copy' }, h('label', { for: 'guess' }, 'Your guess'), h('div', { class: 'send' }, input, h('button', { type: 'submit', class: 'primary' }, 'Guess')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const guess = input.value.trim().toUpperCase();
      if (!guess) return void play();
      practiced();
      const speed = WORD_SPEEDS[turn];
      rows.append(h('li', {}, h('span', { class: 'cells' }, ...[...answer].map((c, i) => h('b', { class: guess[i] === c ? 'hit' : '', 'aria-label': `${guess[i] ?? 'blank'}${guess[i] === c ? ', right' : ', wrong'}` }, guess[i] ?? ''))), ` ${speed} wpm`));
      input.value = '';
      const good = guess === answer;
      score!.add(good);
      if (good || ++turn === WORD_SPEEDS.length) {
        progress.words[day] = good ? speed : 0;
        if (good) score!.bonus(speed * 2);
        saveProgress();
        return finish(good ? speed : 0, score!.wrapUp());
      }
      status.textContent = `Not it. Slower now, ${WORD_SPEEDS[turn]} wpm.`;
      void play();
    });
    body.replaceChildren(status, rows, form, h('div', { class: 'row' }, button('Play again', () => (void play(), input.focus()))));
    input.focus();
    void play();
  }

  const done = progress.words[day];
  if (done !== undefined) finish(done);
  else body.append(h('p', { class: 'intro' }, `One word a day. It starts at ${WORD_SPEEDS[0]} wpm and slows down with every wrong guess. Letters you put in the right spot stay marked. Six guesses.`), h('div', { class: 'row' }, button("Play today's word", begin, true)));
  return { title: 'Word of the day', leave: hush, el: h('section', { class: 'desk' }, h('div', { class: 'desk-head' }, h('h1', {}, 'Word of the day')), body) };
}

const GAMES: [id: string, name: string, about: string, best: () => string, view: () => View][] = [
  ['word', 'Word of the day', 'Starts at 40 wpm and slows with each wrong guess.', () => {
    const w = progress.words[dayKey(new Date())];
    return w === undefined ? 'Not played today' : w ? `Got it at ${w} wpm` : 'Missed today';
  }, word],
  ['fall', 'Falling letters', 'Name the sound before the block lands.', () => best('fall'), () => falling(false)],
  ['fall-key', 'Falling letters, by key', 'Send the letter to knock it out.', () => best('fall-key'), () => falling(true)],
  ['sprint', 'Sixty seconds', 'As many as you can in a minute.', () => best('sprint'), sprint],
  ['climb', 'Callsign climb', 'Every call you get comes faster.', () => (progress.topCall ? `Best ${progress.topCall} wpm` : ''), () => { throw new Error('opens in practice'); }],
];
const best = (id: string) => (progress.games[id] ? `Best ${progress.games[id]}` : '');

export function arcade(id: string): View {
  const game = GAMES.find((g) => g[0] === id && id !== 'climb');
  if (game) return game[4]();
  const known = mine().length;
  return {
    title: 'Arcade',
    el: h('div', {},
      h('header', { class: 'top' }, h('h1', {}, 'Arcade'), h('p', {}, `Games use the ${known} letters and numbers you have met so far${known < ALL_CHARS.length - 7 ? ', so they grow as you do' : ''}. Your shaky ones turn up more.`)),
      h('ul', { class: 'tiles-grid games' }, ...GAMES.map(([gid, name, about, score]) =>
        h('li', {}, h('a', { href: gid === 'climb' ? '#/practice/climb' : `#/arcade/${gid}` }, h('b', {}, name), h('small', {}, about), h('span', { class: 't-state' }, score())))))),
  };
}

