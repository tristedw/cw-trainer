import { compose, hush, progress, saveProgress, say, settings } from '../app';
import { ALL_CHARS, LESSONS, STAGES, type Lesson } from '../core/course';
import { rank, stars } from '../core/game';
import { dayKey, isDone, nextLesson, nextStep, passStep, streak } from '../core/progress';
import type { ContestSetup } from '../core/contest';
import { encode } from '../core/morse';
import { contestRun } from './contest';
import { desk, type Ending } from './desk';
import { button, go, h, label, marks, type View } from './dom';
import { drillFor, hear } from './drills';
import { icon } from './icons';
import { starRow } from './score';

// what a level sounds like says more than a name for it
const SAMPLE: Record<string, string> = {
  'words-12': 'THE', shorthand: 'QTH', 'calls-12': 'W1AW', phrases: 'RIG', 'qso-13': 'R 599', 'words-16': 'WITH', 'calls-16': 'JA1YL', 'qso-18': 'TU 73',
  exchange: '5NN', climb: 'K3LR', single: 'CQ', pota: 'POTA', 'two-up': 'QRZ', rough: 'QRN', pileup: 'AGN', contest: 'TEST',
};
const sample = (l: Lesson) => (l.chars.length ? l.chars.map(label).join(' ') : (SAMPLE[l.id] ?? ''));

/** One line of the path. Done ones carry their stars, the next one is lit. */
function node(l: Lesson, next?: Lesson): HTMLElement {
  const done = isDone(progress, l);
  const got = progress.stars[l.id]?.reduce((x, y) => x + y, 0) ?? 0;
  const passed = progress.lessons[l.id]?.length ?? 0;
  const face = l.id === 'first-key' ? icon('key') : l.steps[0].kind === 'challenge' ? h('span', { class: 'lives' }, h('i'), h('i'), h('i')) : h('b', {}, sample(l));
  return h('li', { class: l === next ? 'next' : done ? 'done' : false },
    h('a', { href: `#/lesson/${l.id}`, 'aria-label': `${l.title}${done ? ', done' : l === next ? ', up next' : ''}`, 'aria-current': l === next ? 'step' : false, style: `--part:${passed / l.steps.length}` },
      face, done ? starRow(Math.round(got / l.steps.length)) : h('span', { class: 'part' })),
    l.chars.length ? '' : h('small', { 'aria-hidden': 'true' }, l.title.replace(/^Challenge: /, '')));
}

export function course(): View {
  const next = nextLesson(progress);
  const fresh = !Object.keys(progress.lessons).length;
  const today = progress.xpDays[dayKey(new Date())] ?? 0;
  const run = streak(progress, new Date());
  const r = rank(progress.xp);
  const chars = next ? (next.chars.length ? next.chars : [sample(next)]) : ['CQ'];

  // the display shows what the next level is about, and every bit of it plays
  const cards = chars.map((c) => h('button', { type: 'button', class: 'card', 'aria-label': `Hear ${label(c)}`, onclick: async () => {
    cards.forEach((k) => k.classList.toggle('on', k === cards[chars.indexOf(c)]));
    if (await say(compose(c, { charWpm: settings.charWpm, overallWpm: settings.charWpm }))) cards.forEach((k) => k.classList.remove('on'));
  } }, h('b', {}, label(c)), ...encode(c).words.map((w) => h('span', {}, ...w.map((s) => marks(s.code))))));

  const el = h('div', { class: 'page learn' },
    h('h1', { class: 'sr-only' }, 'CW Trainer'),
    h('section', { class: 'lcd hero', 'aria-label': next?.title ?? 'Finished' },
      h('div', { class: 'cards' }, ...cards),
      h('div', { class: 'hero-foot' },
        next && !fresh ? h('p', {}, next.title) : '',
        button(fresh ? 'Play' : next ? 'Keep going' : 'Run a contest', go(next ? `#/lesson/${next.id}` : '#/contest'), 'primary big', 'play'))),
    h('div', { class: 'today' },
      fresh ? button('I know some letters already', go('#/check')) : '',
      run ? h('p', { title: `${run} days in a row` }, icon('streak'), h('b', {}, String(run)), h('span', { class: 'sr-only' }, ' days in a row')) : '',
      progress.xp ? h('div', { class: 'goal', title: 'Daily goal' }, h('span', {}, `${today} / ${settings.goal} XP`), h('i', { style: `--part:${Math.min(1, today / settings.goal)}` })) : '',
      progress.xp ? h('div', { class: 'goal', title: r.next ? `${r.left} XP to ${r.next}` : r.name }, h('span', {}, r.name), h('i', { style: `--part:${r.part}` })) : ''),
    ...STAGES.map(([stage]) => h('section', { class: 'stage' }, h('h2', {}, stage), h('ol', { class: 'path' }, ...LESSONS.filter((l) => l.stage === stage).map((l) => node(l, next))))));
  return { title: 'Learn', el, leave: hush };
}

/** Plays a lesson through, one step after the other. */
export function lesson(id: string, at?: number): View | undefined {
  const l = LESSONS.find((x) => x.id === id);
  if (!l) return;
  const holder = h('div');
  let leave = () => {};

  const finished = (i: number, pass: boolean, again: () => void): Ending => {
    const left = nextLesson(progress);
    const onward = !pass ? undefined
      : i + 1 < l.steps.length ? button('Next', () => step(i + 1), 'primary big', 'next')
      : left ? button('Next level', go(`#/lesson/${left.id}`), 'primary big', 'next')
      : button('Done', go('#/'), 'primary big', 'check');
    return { passed: pass, buttons: [onward, button('Again', again, pass ? '' : 'primary big', 'again')].filter((b): b is HTMLButtonElement => !!b) };
  };

  function step(i: number) {
    leave();
    const s = l!.steps[i];
    const place = { exit: '#/', steps: l!.steps.length, at: i };
    if (s.kind === 'contest') {
      const setup: ContestSetup = { ...s.setup, myCall: settings.myCall, myName: settings.myName, myRegion: settings.myRegion };
      const run = contestRun({
        setup, ...place, goal: s.goal, captions: l!.id === 'single' || l!.id === 'pota' ? 'start' : 'off', demo: l!.id === 'single' && !progress.contests.length,
        after: (end) => {
          const pass = end.qsos >= s.goal;
          if (pass) passStep(progress, l!, i, stars(end.qsos / Math.max(1, end.log.length))), saveProgress();
          return finished(i, pass, () => step(i));
        },
      });
      leave = run.leave;
      return holder.replaceChildren(run.el);
    }
    const d = desk({
      ...place, wpm: l!.wpm, drill: drillFor(s),
      after(r, again) {
        if (r.pass) passStep(progress, l!, i, stars(r.right / r.total)), saveProgress();
        // meeting the letters runs straight on into the drill
        if (s.kind === 'meet') return void step(i + 1);
        return finished(i, r.pass, again);
      },
    });
    leave = d.leave;
    holder.replaceChildren(d.el);
  }
  step(at !== undefined && l.steps[at] ? at : nextStep(progress, l));
  return { title: l.title, el: holder, full: true, leave: () => leave() };
}

/** Every letter and number once, to skip what somebody already knows. */
export function check(): View {
  const pool = ALL_CHARS.filter((c) => /^[A-Z0-9]$/.test(c));
  const d = desk({
    exit: '#/', wpm: 10, drill: hear({ pool, mode: 'once' }),
    after: (r) => {
      const known = LESSONS.filter((l) => l.chars.length && l.chars.every((c) => pool.includes(c) && !r.missed.includes(c)));
      known.forEach((l) => l.steps.forEach((_, n) => passStep(progress, l, n, 0)));
      saveProgress();
      r.headline = `${r.right} of ${r.total}`;
      r.missed = [];
      return { passed: false, buttons: [button(`Start with ${sample(nextLesson(progress)!)}`, go(`#/lesson/${nextLesson(progress)!.id}`), 'primary big', 'play')] };
    },
  });
  return { title: 'What do you know?', el: d.el, full: true, leave: d.leave };
}
