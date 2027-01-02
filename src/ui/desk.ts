import { compose, hush, settings } from '../app';
import { fx } from '../audio/fx';
import { stars } from '../core/game';
import { button, go, h, iconButton, label, slider, volumeDial } from './dom';
import { icon } from './icons';
import { lcd, type Lcd } from './lcd';
import { scorer, starRow, type Scorer } from './score';

export interface Result {
  right: number;
  total: number;
  /** Letters, words or calls to go over again */
  missed: string[];
  /** What they had for some of those */
  wrote?: Record<string, string>;
  pass: boolean;
  /** Shown big in place of the share they got right */
  headline?: string;
}

export interface Desk {
  /** Where the controls go */
  body: HTMLElement;
  lcd: Lcd;
  /** Says out loud what the display shows, for screen readers */
  tell: (text: string, loud?: boolean) => void;
  /** 0 to 1 */
  fill: (part: number) => void;
  score: Scorer;
  done: (r: Result) => void;
  /** Can change mid drill, so read it every time */
  wpm: number;
  /** Speed of the letters themselves, when it isn't the one from settings */
  charWpm?: number;
  /** Seconds between questions, same */
  gap?: number;
}

/** Starts a drill and returns how to stop it. */
export type Drill = (desk: Desk) => () => void;

/** Browsers only make sound after a press, so a page opened by link has to wait for one. */
export const touched = (): boolean => navigator.userActivation?.hasBeenActive ?? false;
export const bigPlay = (onclick: () => void, text = 'Play') => h('div', { class: 'row center' }, button(text, onclick, 'primary big', 'play'));

interface Frame { exit: string; steps?: number; at?: number; speed?: () => HTMLElement }

/** The bar on top of everything you play: out, how far along, score, volume. */
export function frame({ exit, steps = 1, at = 0, speed }: Frame) {
  const parts = Array.from({ length: steps }, (_, i) => h('i', { style: `--part:${i < at ? 1 : 0}` }));
  const bar = h('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Progress', 'aria-valuemin': 0, 'aria-valuemax': 100 }, ...parts);
  const hud = h('div', { class: 'huds' });
  const sound = h('details', { class: 'pop' }, h('summary', { 'aria-label': 'Sound', title: 'Sound' }, icon('sound')), h('div', {}, volumeDial(), speed?.()));
  const display = lcd();
  const body = h('div', { class: 'controls' });
  const status = h('p', { class: 'sr-only', role: 'status' });
  const head = h('header', {}, iconButton('close', 'Leave', go(exit)), bar, hud, sound);
  const el = h('section', { class: 'run' }, head, display.el, body, status);
  el.addEventListener('pointerdown', (e) => !sound.contains(e.target as Node) && (sound.open = false));
  return {
    el, head, lcd: display, body, hud,
    fill(part: number) {
      parts[at].style.setProperty('--part', String(part));
      bar.setAttribute('aria-valuenow', String(Math.round(((at + part) / steps) * 100)));
    },
    tell(text: string, loud = false) {
      // prompts stay quiet so a screen reader doesn't talk over the morse
      status.setAttribute('aria-live', loud ? 'assertive' : 'off');
      status.textContent = text;
    },
  };
}
export type Frame_ = ReturnType<typeof frame>;

export interface Ending { passed: boolean; buttons: HTMLElement[] }

/** How it went: stars on the display, what to go over again underneath. */
export function ending(f: Frame_, r: Result, score: Scorer, { passed, buttons }: Ending, extra: HTMLElement[] = []): void {
  const got = passed ? stars(r.right / Math.max(r.total, 1)) : 0;
  const text = r.headline ?? `${Math.round((r.right / Math.max(r.total, 1)) * 100)}%`;
  f.lcd.put(h('div', { class: 'ending' }, starRow(got), h('b', {}, text), h('span', {}, `+${score.total()} XP`)));
  f.hud.replaceChildren();
  if (passed) {
    f.fill(1);
    fx('win');
  }
  const won = score.wrapUp();
  won.append(...extra);
  f.tell(`${passed ? 'Passed' : 'Not passed'}. ${text}, ${got} stars, ${score.total()} XP. ${[...won.children].map((n) => n.textContent).join('. ')}`, true);
  const again = r.missed.slice(0, 10).map((m) => h('button', { type: 'button', class: 'missed', onclick: () => {
    f.lcd.show(m);
    void f.lcd.play(compose(m, { charWpm: settings.charWpm, overallWpm: Math.min(settings.charWpm, 15) }));
  } }, icon('sound'), r.wrote?.[m] ? h('del', {}, r.wrote[m]) : '', label(m)));
  f.body.replaceChildren(won.children.length ? won : '', again.length ? h('div', { class: 'row center', 'aria-label': 'Missed, press to hear' }, ...again) : '', h('div', { class: 'row center' }, ...buttons));
  buttons[0]?.focus({ preventScroll: true });
}

interface Session {
  exit: string;
  steps?: number;
  at?: number;
  wpm: number;
  charWpm?: number;
  gap?: number;
  /** Lets them change the speed as they go */
  pace?: boolean;
  drill: Drill;
  /** What to do when it ends. Nothing back means it moved on by itself. */
  after: (r: Result, again: () => void) => Ending | undefined;
}

/** The screen every drill runs on: display on top, controls underneath. */
export function desk(session: Session) {
  let stop: (() => void) | undefined;
  const f = frame({
    exit: session.exit, steps: session.steps, at: session.at,
    speed: session.pace ? () => slider('Speed', session.wpm, [5, 40], 'wpm', (v) => (d.wpm = v)) : undefined,
  });
  const d: Desk = { body: f.body, lcd: f.lcd, tell: f.tell, fill: f.fill, done: finish, wpm: session.wpm, charWpm: session.charWpm, gap: session.gap, score: scorer() };

  function clear() {
    stop?.();
    stop = undefined;
    f.body.replaceChildren();
    f.lcd.clear();
  }
  function run() {
    clear();
    d.score = scorer();
    f.hud.replaceChildren(d.score.el);
    f.fill(0);
    stop = session.drill(d);
  }
  function finish(r: Result) {
    clear();
    const end = session.after(r, run);
    if (end) ending(f, r, d.score, end);
  }
  if (touched()) run();
  else {
    f.lcd.ask();
    f.body.append(bigPlay(run));
  }
  return { el: f.el, leave: () => (stop?.(), hush()) };
}
