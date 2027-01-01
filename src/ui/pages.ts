import { applySettings, compose, hush, player, progress, replaceProgress, saveProgress, saveSettings, saving, say, settings } from '../app';
import { ALL_CHARS, LESSONS, STAGES, stepName, type Lesson } from '../core/course';
import { rank, stars, BADGES } from '../core/game';
import { ALL_COUNTRIES } from '../core/content';
import { starRow } from './score';
import type { ContestSetup, Style } from '../core/contest';
import type { TextKind } from '../core/content';
import { dayKey, empty, isDone, nextLesson, nextStep, parseProgress, passStep, seen, streak, strength, weight } from '../core/progress';
import { encode } from '../core/morse';
import { CALL, LIMITS, type Theme } from '../settings';
import { fx } from '../audio/fx';
import { contestRun } from './contest';
import { desk } from './desk';
import { h, label, marks, slider, type View } from './dom';
import { copy, drillFor, hear, qso, send, sendText, climb, type Drill } from './drills';
import { keypad } from './keypad';
import { drawTape } from './tape';
import { volumeDial } from './volume';

const go = (hash: string) => () => (location.hash = hash);
const button = (text: string, onclick: () => void, primary = false) => h('button', { type: 'button', class: primary ? 'primary' : false, onclick }, text);
const tally = (list: boolean[]) => `${list.filter(Boolean).length} of ${list.length}`;
const minutes = (s: number) => (s < 60 ? 'under a minute' : `${Math.round(s / 60)} min`);

// ---- course

export function course(): View {
  const next = nextLesson(progress);
  const fresh = !Object.keys(progress.lessons).length;
  const tape = h('canvas', { class: 'tape', 'aria-hidden': 'true' });
  const sample = compose(next?.chars.length ? next.chars.join('') : `CQ DE ${settings.myCall}`, { charWpm: 25, overallWpm: 12 });
  const draw = () => drawTape(tape, sample);
  const resize = new ResizeObserver(draw);
  resize.observe(tape);
  void document.fonts.load('500 17px Poppins').then(draw);

  const today = progress.xpDays[dayKey(new Date())] ?? 0;
  const run = streak(progress, new Date());
  const r = rank(progress.xp);
  const meter = (value: number, max: number, name: string) => h('meter', { min: 0, max, value: Math.min(value, max), 'aria-label': name });

  const tile = (l: Lesson) => {
    const got = progress.stars[l.id]?.reduce((x, y) => x + y, 0) ?? 0;
    const passed = progress.lessons[l.id]?.length ?? 0;
    const done = isDone(progress, l);
    const test = l.steps[0].kind === 'challenge';
    return h('li', { class: l === next ? 'next' : done ? 'done' : test ? 'test' : false },
      h('a', { href: `#/lesson/${l.id}` },
        h('b', {}, l.chars.length ? l.chars.map(label).join(' ') : l.title),
        h('small', {}, l.chars.length ? l.title : l.about),
        h('span', { class: 't-state' }, done || got ? starRow(Math.round(got / l.steps.length)) : '', done ? '' : passed ? `${passed} of ${l.steps.length} steps` : l === next ? 'Play next' : l.chars.length ? '' : `${l.wpm} wpm`)));
  };

  return {
    title: 'Course',
    leave: () => resize.disconnect(),
    el: h('div', {},
      h('header', { class: 'top home' },
        h('div', {},
          h('h1', {}, fresh ? 'Learn CW by ear' : next ? next.title : 'You finished the course'),
          h('p', {}, fresh ? 'Start with four letters and play your way to contest pileups. The first levels are only listening.' : next ? next.about : 'Every level is done. Go run a pileup.'),
          h('div', { class: 'row' },
            next ? button(fresh ? 'Start with T, E, A and N' : 'Carry on', go(`#/lesson/${next.id}`), true) : button('Open the contest', go('#/contest'), true),
            fresh ? button('I know some already', go('#/check')) : seen(progress).length > 3 && button('Practice weak letters', go('#/practice/weak')))),
        h('dl', { class: 'standing' },
          h('div', {}, h('dt', {}, 'Rank'), h('dd', {}, r.name), meter(r.part * 100, 100, 'Way to the next rank'), h('small', {}, r.next ? `${r.left} XP to ${r.next}` : `${progress.xp} XP`)),
          h('div', {}, h('dt', {}, 'Today'), h('dd', {}, `${today} XP`), meter(today, settings.goal, 'Daily goal'), h('small', {}, today >= settings.goal ? 'Goal done' : `Goal is ${settings.goal}`)),
          h('div', {}, h('dt', {}, 'Streak'), h('dd', {}, `${run} ${run === 1 ? 'day' : 'days'}`), h('small', {}, !run ? 'Play today to start one' : progress.days[dayKey(new Date())] ? 'Today counts' : 'Play today to keep it')))),
      tape,
      ...STAGES.map(([stage, about]) => h('section', { class: 'level' },
        h('h2', {}, stage), h('p', {}, about),
        h('ol', { class: 'tiles-grid' }, ...LESSONS.filter((l) => l.stage === stage).map(tile))))),
  };
}

// ---- lesson

const INTRO: Record<Lesson['steps'][number]['kind'], string> = {
  meet: 'Hear each one a few times. Learn it as a sound, not as dots and dashes.',
  hear: 'A letter plays, you say which one it was. Every right answer fills it up, every miss drains it.',
  challenge: 'Every letter so far, and no hints. Miss three and it starts from the top.',
  send: 'A letter shows up, you send it on the key.',
  copy: 'Listen all the way through, then type what you heard.',
  sendText: 'Send the whole thing. Even spacing matters more than speed.',
  qso: 'One side of a contact plays. Write down who, where and how they heard you.',
  climb: 'Starts at 20 wpm. Every right call is 1 wpm faster, every miss 1 slower.',
  contest: 'You have the frequency. Call CQ, give each caller a 5NN and a number, copy theirs, say thanks.',
};
const NEED: Partial<Record<Lesson['steps'][number]['kind'], string>> = {
  hear: 'Fill them all to pass. First try answers earn the stars.', send: '80% on the first try passes.', copy: '80% passes.', sendText: 'Three out of four passes.', qso: 'Three out of four details passes.',
};

export function lesson(id: string, at?: number): View | undefined {
  const l = LESSONS.find((x) => x.id === id);
  if (!l) return;
  const i = at !== undefined && l.steps[at] ? at : nextStep(progress, l);
  const step = l.steps[i];
  const url = (n: number) => `#/lesson/${l.id}/${n + 1}`;
  const steps = h('ol', { class: 'steps', 'aria-label': 'Steps in this lesson' }, ...l.steps.map((s, n) =>
    h('li', { class: progress.lessons[l.id]?.includes(n) ? 'done' : false }, h('a', { href: url(n), 'aria-current': n === i ? 'step' : false }, stepName(s)))));
  const title = l.title;

  const onward = (): HTMLElement[] => {
    const left = nextLesson(progress);
    if (!isDone(progress, l)) return [button('Next step', go(url(nextStep(progress, l))), true)];
    return left ? [button(`Next lesson: ${left.title}`, go(`#/lesson/${left.id}`), true)] : [button('Back to the course', go('#/'), true)];
  };
  const paintSteps = () => steps.children[i].classList.add('done');

  if (step.kind === 'contest') {
    const holder = h('div');
    let leave = () => {};
    const setup: ContestSetup = { ...step.setup, myCall: settings.myCall, myName: settings.myName, myRegion: settings.myRegion };
    const ready = (top: (HTMLElement | string)[] = [], first: HTMLElement[] = []) => {
      let byKey = false;
      const key = h('input', { type: 'checkbox', onchange: (e: Event) => (byKey = (e.target as HTMLInputElement).checked) });
      holder.replaceChildren(h('div', { class: 'work' }, h('div', { class: 'desk-head' }, h('h1', {}, title)), ...top,
        h('p', { class: 'intro' }, top.length ? '' : `${INTRO.contest} ${l.about}`),
        h('p', { class: 'hint' }, `${step.goal} good contacts inside ${setup.minutes} minutes passes.`),
        h('label', { class: 'tick' }, key, 'Send my side on the key'),
        h('div', { class: 'row' }, ...first, button(first.length ? 'Run it again' : 'Start', () => {
          const run = contestRun(setup, byKey, (end) => {
            const pass = end.qsos >= step.goal;
            if (pass) passStep(progress, l, i, stars(end.qsos / Math.max(1, end.log.length))), saveProgress(), paintSteps();
            ready([h('p', { class: 'score' }, `${end.qsos} good contacts`), h('p', { class: 'intro' }, pass ? `Passed, with a score of ${end.score}.` : contestTip(end.log.length, end.qsos, step.goal)), end.news], pass ? onward() : []);
          }, step.goal);
          leave = run.leave;
          holder.replaceChildren(run.el);
        }, !first.length))));
    };
    ready();
    return { title, el: h('div', {}, steps, holder), leave: () => leave() };
  }

  const d = desk({
    heading: title,
    intro: INTRO[step.kind],
    need: NEED[step.kind],
    wpm: l.wpm,
    fixedSpeed: step.kind === 'meet' || step.kind === 'send' || step.kind === 'sendText' || step.kind === 'climb',
    drill: drillFor(step),
    after: (r, again, wpm) => {
      const fast = wpm >= l.wpm;
      if (r.pass && fast) {
        passStep(progress, l, i, stars(r.right / r.total));
        saveProgress();
        paintSteps();
        return [...onward(), button('Do it again', again)];
      }
      r.note = [r.note, r.pass ? `That was at ${wpm} wpm. Do it at ${l.wpm} to pass.` : step.kind === 'climb' ? '' : 'Not there yet. Go again, the ones you missed come up more.'].filter(Boolean).join(' ');
      return [button('Go again', again, true), button('Back to the course', go('#/'))];
    },
  });
  return { title, el: h('div', {}, steps, d.el), leave: d.leave };
}

const contestTip = (logged: number, good: number, goal: number) =>
  logged > good ? `${goal} passes. ${logged - good} of the ones you logged had a mistake, so ask for a repeat when you are not sure.` : `${goal} passes. Keep the frequency busy, call CQ again as soon as it goes quiet.`;

// ---- finding out what someone knows

export function check(): View {
  const pool = ALL_CHARS.filter((c) => /^[A-Z0-9]$/.test(c));
  const d = desk({
    heading: 'What do you know?',
    intro: 'Every letter and number once, no second tries. Lessons where you get them all are marked done. Guessing only hurts you.',
    wpm: 10,
    drill: hear({ pool, mode: 'once' }),
    after: (r) => {
      const known = LESSONS.filter((l) => l.chars.length && l.chars.every((c) => pool.includes(c) && !r.missed.includes(c)));
      known.forEach((l) => l.steps.forEach((_, n) => passStep(progress, l, n, 0)));
      saveProgress();
      r.note = known.length ? `Marked done: ${known.map((l) => l.title).join(', ')}.` : 'Starting from the top then.';
      const next = nextLesson(progress)!;
      return [button(`Go to ${next.title}`, go(`#/lesson/${next.id}`), true)];
    },
  });
  return { title: 'What do you know?', el: d.el, leave: d.leave };
}

// ---- practice

interface Practice { name: string; about: string; intro: string; drill: () => Drill; byKey?: boolean }
const text = (kind: TextKind, count: number) => ({ text: kind, count });
const ready = () => {
  const s = seen(progress);
  return s.length >= 4 ? s : LESSONS[0].chars;
};
const PRACTICE: Record<string, Practice> = {
  weak: {
    name: 'Weak letters', about: 'The ones you miss or take longest on.', intro: 'Your shakiest letters, with a few easy ones mixed in.',
    drill: () => {
      const order = ready().slice().sort((a, b) => weight(progress, b) - weight(progress, a));
      return hear({ pool: order.slice(0, 10), focus: order.slice(0, 5), mode: 'count', count: 30 });
    },
  },
  all: { name: 'Everything you have met', about: 'Letters by ear, missed ones more often.', intro: 'Everything from the lessons you have started.', drill: () => hear({ pool: ready(), mode: 'count', count: 40 }) },
  words: { name: 'Words', about: 'Common words, by ear.', intro: 'Type each word after you hear it.', drill: () => copy({ kind: 'copy', ...text('words', 20) }) },
  calls: { name: 'Callsigns', about: 'From all over, by ear.', intro: 'Type each call after you hear it.', drill: () => copy({ kind: 'copy', ...text('calls', 20) }) },
  exchanges: { name: 'Contest exchanges', about: 'Reports and serial numbers, with cut numbers.', intro: 'T is a zero and N is a nine. Type them either way.', drill: () => copy({ kind: 'copy', ...text('exchanges', 20) }) },
  contact: { name: 'Contacts', about: 'One side of a contact, pick out the details.', intro: 'Write down their call, your report, their name and where they are.', drill: () => qso(3) },
  climb: { name: 'Callsign climb', about: 'How fast can you copy a call?', intro: 'Every right call is 1 wpm faster, every miss 1 slower.', drill: () => climb(25) },
  'send-letters': { name: 'Send letters', about: 'One at a time, graded on timing.', intro: 'Send each letter as it shows up.', byKey: true, drill: () => send(ready(), [], 20) },
  'send-words': { name: 'Send words', about: 'Keep the spacing even.', intro: 'Send each word.', byKey: true, drill: () => sendText({ kind: 'sendText', ...text('words', 10) }) },
  'send-calls': { name: 'Send callsigns', about: 'Yours should be automatic. So should everyone else\'s.', intro: 'Send each call.', byKey: true, drill: () => sendText({ kind: 'sendText', ...text('calls', 10) }) },
};

export function practice(): View {
  const list = (byKey: boolean, ...extra: [string, string, string][]) => h('ul', { class: 'lessons' },
    ...[...Object.entries(PRACTICE).filter(([, p]) => !!p.byKey === byKey).map(([id, p]): [string, string, string] => [id, p.name, p.about]), ...extra].map(([id, name, about]) =>
      h('li', {}, h('a', { href: `#/practice/${id}` }, h('span', { class: 'l-name' }, h('b', {}, name), h('small', {}, about))))));
  return {
    title: 'Drills',
    el: h('div', {},
      h('header', { class: 'top' }, h('h1', {}, 'Drills'), h('p', {}, 'Pick one thing and work on it. It all counts toward your letter scores.')),
      h('section', { class: 'stage' }, h('div', {}, h('h2', {}, 'By ear')), list(false, ['play', 'Play any text', 'Type something and hear it.'])),
      h('section', { class: 'stage' }, h('div', {}, h('h2', {}, 'By key')), list(true, ['key', 'Just the key', 'Send whatever you like and see how it reads.']))),
  };
}

export function practiceRun(id: string): View | undefined {
  if (id === 'play') return playText();
  if (id === 'key') return freeKey();
  const p = PRACTICE[id];
  if (!p) return;
  const climbing = id === 'climb';
  const d = desk({
    heading: p.name, intro: p.intro, wpm: climbing ? 20 : settings.overallWpm, fixedSpeed: p.byKey,
    drill: (x) => p.drill()(x),
    after: (_, again) => [button('Go again', again, true), button('Pick something else', go('#/practice'))],
  });
  return { title: p.name, el: d.el, leave: d.leave };
}

function freeKey(): View {
  const tape = h('canvas', { class: 'tape', 'aria-hidden': 'true' });
  const out = h('p', { class: 'printed', 'aria-live': 'polite' });
  const wpm = h('p', { class: 'count' });
  const pad = keypad({
    tape,
    onChar: (c) => {
      out.append(label(c.text));
      wpm.textContent = `about ${Math.round(1.2 / pad.reader.dit)} wpm`;
    },
    onSpace: () => out.append(' '),
  });
  const blank = new ResizeObserver(() => drawTape(tape, { marks: [], symbols: [], duration: 0 }));
  blank.observe(tape);
  return {
    title: 'Just the key',
    leave: () => (pad.close(), blank.disconnect()),
    el: h('section', { class: 'desk' },
      h('div', { class: 'desk-head' }, h('h1', {}, 'Just the key'), wpm), tape,
      h('div', { class: 'work' }, out, pad.el, h('p', { class: 'hint' }, 'A star is something that is not a letter.'),
        h('div', { class: 'row' }, button('Clear', () => (pad.clear(), (out.textContent = ''), drawTape(tape, { marks: [], symbols: [], duration: 0 })))))),
  };
}

function playText(): View {
  const tape = h('canvas', { class: 'tape', 'aria-hidden': 'true' });
  const input = h('input', { id: 'text', type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 200 });
  const note = h('p', { class: 'hint', role: 'status' });
  const play = h('button', { type: 'submit', class: 'primary' }, 'Play');
  input.value = settings.text;
  let message = compose(settings.text, settings);

  function change() {
    hush();
    settings.text = input.value;
    saveSettings();
    const { skipped } = encode(input.value);
    message = compose(input.value, settings);
    note.textContent = !message.marks.length ? 'Type some letters or numbers to hear them.' : skipped.length ? `No morse code for ${skipped.join(' ')}, so it gets skipped.` : '';
    play.disabled = !message.marks.length;
    idle();
  }
  function idle() {
    play.textContent = 'Play';
    drawTape(tape, message);
  }
  function frame() {
    if (!player.playing) return;
    drawTape(tape, message, Math.max(0, player.position));
    requestAnimationFrame(frame);
  }
  const form = h('form', { class: 'work' }, h('label', { for: 'text' }, 'Message'), h('div', { class: 'send' }, input, play), note, speedDials(change));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (player.playing) return hush(), idle();
    play.textContent = 'Stop';
    void say(message).then((ended) => ended && idle());
    requestAnimationFrame(frame);
  });
  input.addEventListener('input', change);
  const resize = new ResizeObserver(() => !player.playing && drawTape(tape, message));
  resize.observe(tape);
  return {
    title: 'Play any text', leave: () => (hush(), resize.disconnect()),
    el: h('section', { class: 'desk' }, h('div', { class: 'desk-head' }, h('h1', {}, 'Play any text')), tape, form),
  };
}

// ---- contest

const last: Omit<ContestSetup, 'myCall' | 'myName' | 'myRegion'> & { byKey: boolean } = { style: 'serial', wpm: 22, minutes: 10, callers: 2, noise: 0.3, qrm: false, qrn: false, qsb: true, flutter: false, lids: false, byKey: false };

export function contest(): View {
  const holder = h('div');
  let leave = () => {};

  function setup(top: (HTMLElement | string)[] = []) {
    const call = h('input', { id: 'mycall', type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 12 });
    call.value = settings.myCall;
    const who = h('input', { id: 'myname', type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 10 });
    who.value = settings.myName;
    const where = h('input', { id: 'myregion', type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 2 });
    where.value = settings.myRegion;
    const style = (value: Style, name: string, about: string) => {
      const box = h('input', { type: 'radio', name: 'style', value, onchange: () => (last.style = value) });
      box.checked = last.style === value;
      return h('label', { class: 'tick' }, box, h('span', {}, name, h('small', {}, about)));
    };
    const bad = h('p', { class: 'hint bad', role: 'alert' });
    const tick = (key: 'qrm' | 'qrn' | 'qsb' | 'flutter' | 'lids' | 'byKey', name: string, about: string) => {
      const box = h('input', { type: 'checkbox', onchange: () => (last[key] = box.checked) });
      box.checked = last[key];
      return h('label', { class: 'tick' }, box, h('span', {}, name, h('small', {}, about)));
    };
    const form = h('form', { class: 'work setup' },
      h('div', { class: 'who' },
        h('div', {}, h('label', { for: 'mycall' }, 'Your call'), call), h('div', {}, h('label', { for: 'myname' }, 'Name'), who), h('div', {}, h('label', { for: 'myregion' }, 'State or province'), where)), bad,
      h('fieldset', {}, h('legend', {}, 'What you trade'),
        style('serial', 'Serial numbers', 'WPX style. 5NN 001, then 002 and up.'), style('pota', 'Parks on the Air', 'A report and a state or province.'), style('names', 'Names', 'SST style. First name and state.')),
      h('div', { class: 'dials' },
        slider('Speed', last.wpm, [10, 45], 'wpm', (v) => (last.wpm = v)),
        slider('Callers each time', last.callers, [1, 9], 'or so', (v) => (last.callers = v)),
        slider('Length', last.minutes, [2, 60], 'min', (v) => (last.minutes = v)),
        slider('Band noise', Math.round(last.noise * 100), [0, 100], '%', (v) => (last.noise = v / 100))),
      h('fieldset', {}, h('legend', {}, 'Conditions'),
        tick('qsb', 'QSB', 'Signals fade in and out'), tick('qrm', 'QRM', 'Other stations on top of you'), tick('qrn', 'QRN', 'Static crashes'),
        tick('flutter', 'Flutter', 'Some signals come over the pole'), tick('lids', 'Lids', 'Callers who don\'t wait their turn'),
        tick('byKey', 'Send on the key', 'Your side goes out by hand')),
      h('div', { class: 'row' }, h('button', { type: 'submit', class: 'primary' }, top.length ? 'Run another' : 'Start the run')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const mine = call.value.trim().toUpperCase();
      if (!CALL.test(mine)) {
        bad.textContent = 'That doesn\'t look like a callsign. Use something like VE7ABC.';
        return call.focus();
      }
      const name = who.value.trim().toUpperCase();
      const region = where.value.trim().toUpperCase();
      if (!/^[A-Z]{2,10}$/.test(name) || !/^[A-Z]{2}$/.test(region)) {
        bad.textContent = 'Name is letters only, and the state or province is two letters, like BC.';
        return (/^[A-Z]{2,10}$/.test(name) ? where : who).focus();
      }
      settings.myName = name;
      settings.myRegion = region;
      settings.myCall = mine;
      saveSettings();
      const { byKey, ...rest } = last;
      const run = contestRun({ ...rest, myCall: mine, myName: name, myRegion: region }, byKey, (end) => {
        const wrong = end.log.filter((q) => q.status !== 'ok').length;
        setup([h('p', { class: 'score' }, `${end.qsos} good contacts`), h('p', { class: 'intro' }, `Score ${end.score}. ${wrong ? `${wrong} logged wrong.` : 'Clean log.'}`), end.news]);
      });
      leave = run.leave;
      holder.replaceChildren(run.el);
    });
    holder.replaceChildren(h('header', { class: 'top' }, h('h1', {}, 'Contest'),
      ...(top.length ? top : [h('p', {}, 'You run the frequency. Call CQ, work whoever answers, and get the call and number right. Every new prefix multiplies your score.')])), form);
  }
  setup();
  return { title: 'Contest', el: holder, leave: () => leave() };
}

// ---- progress

export function progressPage(): View {
  const el = h('div');
  const said = h('p', { class: 'hint', role: 'status' });

  function paint() {
    const total = Object.values(progress.days).reduce((a, b) => a + b, 0);
    const days = Object.values(progress.days).filter(Boolean).length;
    const best = Math.max(0, ...progress.contests.map((c) => c.score));
    const cell = (c: string) => {
      const s = progress.chars[c];
      const ear = Math.round(strength(s?.heard) * 100);
      const key = Math.round(strength(s?.sent) * 100);
      return h('tr', {}, h('th', { scope: 'row' }, label(c)), h('td', {}, marks(encode(c).words[0][0].code)),
        h('td', {}, s?.heard.length ? h('meter', { min: 0, max: 100, value: ear, 'aria-label': `${label(c)} by ear` }) : '', s?.heard.length ? tally(s.heard) : ''),
        h('td', {}, s?.sent.length ? h('meter', { min: 0, max: 100, value: key, 'aria-label': `${label(c)} by key` }) : '', s?.sent.length ? tally(s.sent) : ''),
        h('td', {}, s?.time ? `${s.time.toFixed(1)} s` : ''));
    };
    const met = ALL_CHARS.filter((c) => progress.chars[c]);
    const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: () => void load() });

    async function load() {
      const picked = file.files?.[0];
      if (!picked) return;
      const next = parseProgress(await picked.text());
      file.value = '';
      if (!next) return void (said.textContent = "That file isn't CW Trainer progress. Nothing was changed.");
      if (!confirmed('import', 'This replaces what is here. Pick the file again to go ahead.')) return;
      replaceProgress(next);
      paint();
      said.textContent = 'Progress loaded.';
    }
    const reset = button('Erase progress', () => {
      if (!confirmed('reset', 'This wipes every lesson and score. Press it again to go ahead.')) return;
      replaceProgress(empty());
      paint();
      said.textContent = 'Progress erased.';
    });

    el.replaceChildren(
      h('header', { class: 'top' }, h('h1', {}, 'Stats'),
        h('p', {}, total ? `${total < 60 ? 'Under a minute' : minutes(total)} of practice over ${days} ${days === 1 ? 'day' : 'days'}. ${LESSONS.filter((l) => isDone(progress, l)).length} of ${LESSONS.length} lessons done.${progress.topCall ? ` Fastest call ${progress.topCall} wpm.` : ''}${best ? ` Best contest score ${best}.` : ''}` : 'Your scores show up here once you have done a drill.')),
      h('div', { class: 'sheet' }, met.length
        ? h('table', { class: 'letters-table' }, h('thead', {}, h('tr', {}, ...['Letter', 'Code', 'By ear', 'By key', 'Time to answer'].map((t) => h('th', { scope: 'col' }, t)))), h('tbody', {}, ...met.map(cell)))
        : h('p', {}, h('a', { href: '#/' }, 'Start the first lesson'))),
      h('section', { class: 'level' }, h('h2', {}, 'Badges'), h('p', {}, `${Object.keys(progress.badges).length} of ${BADGES.length}`),
        h('ul', { class: 'badges' }, ...BADGES.map((b) => h('li', { class: progress.badges[b.id] ? 'got' : false }, h('b', {}, b.name), h('small', {}, b.how), progress.badges[b.id] ? h('span', {}, dayKey(new Date(progress.badges[b.id]))) : '')))),
      h('section', { class: 'level' }, h('h2', {}, 'Countries worked'), h('p', {}, `${Object.keys(progress.countries).length} of ${ALL_COUNTRIES.length}. Each one comes from a good contact in the contest.`),
        h('ul', { class: 'countries' }, ...ALL_COUNTRIES.map((c) => h('li', { class: progress.countries[c] ? 'got' : false }, h('span', {}, c), h('b', {}, progress.countries[c] ?? ''))))),
      progress.contests.length ? h('div', { class: 'sheet' }, h('table', {}, h('caption', {}, 'Contest runs'),
        h('thead', {}, h('tr', {}, ...['Date', 'Speed', 'Callers', 'Minutes', 'Contacts', 'Score'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, ...progress.contests.slice(-20).reverse().map((c) => h('tr', {}, ...[dayKey(new Date(c.at)), `${c.wpm} wpm`, c.callers, c.minutes, c.qsos, c.score].map((v) => h('td', {}, String(v)))))))) : '',
      h('div', { class: 'work' }, h('h2', {}, 'Backup'),
        h('p', { class: 'intro' }, saving ? 'Progress lives in this browser only. Save a copy before you clear your browser data or to move to another device.' : 'This browser is not letting the page save anything, so progress is gone when you close the tab. Export it to keep it.'),
        h('div', { class: 'row' }, button('Export', save, true), button('Import', () => file.click()), reset, file), said));
  }

  // pressing twice is the confirmation
  let asked = '';
  function confirmed(what: string, warning: string): boolean {
    if (asked === what) return (asked = ''), true;
    asked = what;
    said.textContent = warning;
    return false;
  }

  function save() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(progress)], { type: 'application/json' }));
    h('a', { href: url, download: `cw-trainer-${dayKey(new Date())}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    said.textContent = 'Exported.';
  }
  paint();
  return { title: 'Stats', el };
}

// ---- settings

function speedDials(change: () => void): HTMLElement {
  const box = h('div', { class: 'dials' });
  const paint = () => box.replaceChildren(
    slider('Letter speed', settings.charWpm, LIMITS.charWpm, 'wpm', (v) => {
      settings.charWpm = v;
      if (settings.overallWpm > v) settings.overallWpm = v;
      sync();
    }),
    slider('Overall speed', settings.overallWpm, LIMITS.overallWpm, 'wpm', (v) => {
      settings.overallWpm = v;
      if (settings.charWpm < v) settings.charWpm = v;
      sync();
    }),
    slider('Pitch', settings.pitch, LIMITS.pitch, 'Hz', (v) => ((settings.pitch = v), change()), 10));
  // moving one can drag the other along, without losing the one being dragged
  function sync() {
    const [a, b] = box.querySelectorAll('input');
    const [x, y] = box.querySelectorAll('output');
    a.value = String(settings.charWpm);
    b.value = String(settings.overallWpm);
    x.textContent = `${settings.charWpm} wpm`;
    y.textContent = `${settings.overallWpm} wpm`;
    change();
  }
  paint();
  return box;
}

export function settingsPage(): View {
  const holder = h('div');
  let pad = keypad({ onChar: () => {} });
  const showPad = () => {
    pad.close();
    pad = keypad({ onChar: (c) => (read.textContent = `That reads as ${label(c.text)}.`) });
    holder.replaceChildren(pad.el);
  };
  const read = h('p', { class: 'hint', role: 'status' });
  const radio = (value: 'straight' | 'paddle', name: string, about: string) => {
    const box = h('input', { type: 'radio', name: 'key', value, onchange: () => ((settings.key = value), saveSettings(), showPad()) });
    box.checked = settings.key === value;
    return h('label', { class: 'tick' }, box, h('span', {}, name, h('small', {}, about)));
  };
  const saved = () => (saveSettings(), applySettings());
  const look = (value: Theme, name: string, about: string) => {
    const box = h('input', { type: 'radio', name: 'theme', value, onchange: () => ((settings.theme = value), saved()) });
    box.checked = settings.theme === value;
    return h('label', { class: 'tick' }, box, h('span', {}, name, h('small', {}, about)));
  };
  const extra = (key: 'lamp' | 'buzz' | 'fx', name: string, about: string) => {
    const box = h('input', { type: 'checkbox', onchange: () => ((settings[key] = box.checked), saved(), key === 'fx' ? fx('right') : void say(compose('CQ', settings))) });
    box.checked = settings[key];
    return h('label', { class: 'tick' }, box, h('span', {}, name, h('small', {}, about)));
  };
  showPad();
  return {
    title: 'Settings',
    leave: () => (pad.close(), hush()),
    el: h('div', {},
      h('header', { class: 'top' }, h('h1', {}, 'Settings')),
      h('div', { class: 'work' },
        h('h2', {}, 'Sound'),
        h('p', { class: 'intro' }, 'Letter speed applies everywhere. Keep it at 20 or more so you never learn to count. Lessons set their own overall speed.'),
        speedDials(saveSettings),
        h('div', { class: 'dials' }, volumeDial(), slider('Your key', settings.keyVolume, LIMITS.keyVolume, '%', (v) => ((settings.keyVolume = v), saveSettings(), showPad()), 5)),
        h('div', { class: 'row' }, button('Test it', () => void say(compose('CQ', settings)))),
        h('h2', {}, 'Key'),
        h('fieldset', {}, h('legend', { class: 'sr-only' }, 'Kind of key'),
          radio('straight', 'Tap key', 'One pad. You time the dits and dahs.'), radio('paddle', 'Paddles', 'Two pads. It times them for you, hold both to alternate.')),
        h('div', { class: 'dials' }, slider('Sending speed', settings.sendWpm, LIMITS.sendWpm, 'wpm', (v) => ((settings.sendWpm = v), saveSettings(), showPad()))),
        holder, read,
        h('h2', {}, 'Game'),
        h('div', { class: 'dials' }, slider('Daily goal', settings.goal, LIMITS.goal, 'XP', (v) => ((settings.goal = v), saved()), 50)),
        h('div', { class: 'row' }, extra('fx', 'Game sounds', 'A tick for right and a thump for wrong.')),
        h('h2', {}, 'Accessibility'),
        h('fieldset', {}, h('legend', {}, 'Colours'),
          look('auto', 'Match my device', 'Light, dark or high contrast, whatever it is set to.'), look('light', 'Light', 'Green panel, paper tape.'),
          look('dark', 'Dark', 'Easier on the eyes at night.'), look('contrast', 'High contrast', 'Black on white with heavy outlines.')),
        h('div', { class: 'dials' },
          slider('Text size', settings.textSize, LIMITS.textSize, '%', (v) => ((settings.textSize = v), saved()), 5),
          slider('Extra time between questions', settings.gap, LIMITS.gap, 's', (v) => ((settings.gap = v), saved()), 0.5)),
        h('fieldset', {}, h('legend', {}, 'More than sound'),
          extra('lamp', 'Light', 'A lamp in the corner that follows the tone in lessons and practice. It flickers.'),
          extra('buzz', 'Vibrate', 'Buzzes the tone. Android phones only.')),
        h('p', { class: 'hint' }, 'Trouble holding a steady press? Paddles time the dits and dahs for you. If high tones are hard to hear, turn the pitch down.'))),
  };
}
