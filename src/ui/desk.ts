import { hush } from '../app';
import { h } from './dom';
import type { Drill, Result } from './drills';
import { stars } from '../core/game';
import { fx } from '../audio/fx';
import { scorer, starRow, type Scorer } from './score';
import { drawTape } from './tape';
import { volumeDial } from './volume';

interface Session {
  heading: string;
  /** What they are about to do */
  intro: string;
  wpm: number;
  drill: Drill;
  /** Buttons for the result screen, most useful first */
  after: (r: Result, again: () => void, wpm: number) => HTMLElement[];
  need?: string;
  fixedSpeed?: boolean;
}

/** The screen every drill runs on: tape on top, controls underneath. */
export function desk(session: Session) {
  let stop: (() => void) | undefined;
  let wpm = session.wpm;
  let score: Scorer | undefined;
  const hud = h('div', { class: 'huds' });
  const count = h('p', { class: 'count' });
  const tape = h('canvas', { class: 'tape', 'aria-hidden': 'true' });
  const status = h('p', { class: 'status', role: 'status' });
  const body = h('div', { class: 'body' });
  const el = h('section', { class: 'desk' },
    h('div', { class: 'desk-head' }, h('h1', {}, session.heading), h('div', { class: 'huds' }, hud, count)), tape, h('div', { class: 'work' }, status, body, h('div', { class: 'quick' }, volumeDial())));

  const blank = () => drawTape(tape, { marks: [], symbols: [], duration: 0 });

  function clear() {
    stop?.();
    stop = undefined;
    body.replaceChildren();
    status.replaceChildren();
    status.className = 'status';
    count.textContent = '';
  }

  function ready() {
    clear();
    const start = h('button', { type: 'button', class: 'primary', onclick: run }, 'Start');
    const out = h('output', { for: 'pace' }, `${wpm} wpm`);
    const pace = h('input', { id: 'pace', type: 'range', min: 5, max: Math.max(35, session.wpm), value: wpm });
    pace.value = String(wpm);
    pace.addEventListener('input', () => ((wpm = Number(pace.value)), (out.textContent = `${wpm} wpm`)));
    body.append(h('p', { class: 'intro' }, session.intro),
      session.fixedSpeed ? '' : h('div', { class: 'dial pace' }, h('label', { for: 'pace' }, 'Speed'), out, pace),
      h('div', { class: 'row' }, start), session.need ? h('p', { class: 'hint' }, session.need) : '');
    blank();
    start.focus({ preventScroll: true });
  }

  function run() {
    clear();
    score = scorer();
    hud.replaceChildren(score.el);
    stop = session.drill({ score, body, tape, status, wpm, count: (n, total, what = '') => (count.textContent = `${n} of ${total} ${what}`), done: finish });
  }

  function finish(r: Result) {
    clear();
    blank();
    hud.replaceChildren();
    const buttons = session.after(r, ready, wpm);
    const passed = r.pass && session.wpm <= wpm;
    if (passed) fx('win');
    body.append(
      r.pass && r.total > 1 ? h('p', { class: 'big-stars' }, starRow(stars(r.right / r.total))) : '',
      r.total > 1 ? h('p', { class: 'score' }, `${r.right} of ${r.total}`, h('small', {}, ' first try')) : '',
      r.note ? h('p', { class: 'intro' }, r.note) : '',
      r.missed.length ? h('p', { class: 'intro' }, `Missed: ${r.missed.slice(0, 12).join(', ').replace(/[<>]/g, '')}`) : '',
      score!.wrapUp(),
      h('div', { class: 'row' }, ...buttons));
    buttons[0]?.focus({ preventScroll: true });
  }

  const resize = new ResizeObserver(() => !stop && blank());
  resize.observe(tape);
  ready();
  return { el, run, leave: () => (stop?.(), resize.disconnect(), hush()) };
}
