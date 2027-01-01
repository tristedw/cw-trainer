import { compose, practiced, progress, saveProgress, settings } from '../app';
import { Band } from '../audio/band';
import { audio } from '../audio/context';
import { Contest, type ContestSetup, type LogEntry } from '../core/contest';
import { countryOf } from '../core/content';
import { Player } from '../audio/player';
import { h } from './dom';
import { fx } from '../audio/fx';
import { keypad } from './keypad';
import { scorer } from './score';
import { volumeDial } from './volume';

export interface ContestEnd {
  qsos: number;
  score: number;
  log: LogEntry[];
  /** XP, badges and countries to show */
  news: HTMLElement;
}

const clockText = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const WHY: Record<LogEntry['status'], string> = { ok: '', dupe: 'dupe', call: 'wrong call', number: 'copied wrong' };

/** Running a frequency. byKey means our side is sent by hand instead of by button. */
export function contestRun(setup: ContestSetup, byKey: boolean, done: (end: ContestEnd) => void, goal?: number) {
  const sim = new Contest(setup, Math.random);
  const band = new Band(setup, settings.pitch);
  const voice = new Player();
  band.start();

  const zero = audio().currentTime;
  const now = () => audio().currentTime - zero;
  const limit = setup.minutes * 60;
  let sending = false;
  let called = ''; // the call we last sent an exchange to
  let over = false;

  const time = h('b', {}, clockText(limit));
  const qsos = h('b', {}, '0');
  const score = h('b', {}, '0');
  const rate = h('b', {}, '0');
  const call = h('input', { id: 'hiscall', type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
  const nr = h('input', { id: 'hisnr', type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', inputmode: 'text' });
  const onAir = h('p', { class: 'status', role: 'status' }, 'Call CQ to get started.');
  const rows = h('tbody');
  const exchange = () => sim.mine();
  const theirs = { serial: 'Number', pota: 'State', names: 'Name and state' }[setup.style];
  const again = setup.style === 'serial' ? 'NR?' : 'AGN?';
  const hisCall = () => call.value.trim().toUpperCase();

  async function transmit(text: string) {
    if (over) return;
    sending = true;
    sim.startSending();
    band.mute(true);
    onAir.textContent = `Sending: ${text}`;
    await new Promise<void>((end) => void voice.play(compose(text, { charWpm: setup.wpm, overallWpm: setup.wpm }), settings.pitch, end));
    if (over) return;
    sending = false;
    band.mute(false);
    onAir.textContent = 'Listening.';
    sim.sent(text, now());
  }

  function cut_() {
    if (!sending) return;
    voice.stop();
    sending = false;
    band.mute(false);
    onAir.textContent = 'Stopped. Listening.';
    sim.sent('', now());
  }

  function write() {
    const entry = sim.logQso(hisCall(), nr.value.trim(), now());
    fx(entry.status === 'ok' ? 'right' : 'wrong');
    practiced();
    rows.prepend(h('tr', { class: entry.status === 'ok' ? '' : 'slip' },
      h('td', {}, clockText(entry.at)), h('td', {}, entry.call), h('td', {}, entry.nr),
      h('td', {}, entry.status === 'ok' ? 'OK' : `${WHY[entry.status]}${entry.actual && entry.status !== 'dupe' ? `, was ${entry.actual}` : ''}`)));
    call.value = nr.value = called = '';
    call.focus();
    paint();
    if (goal && sim.score.qsos >= goal) window.setTimeout(finish, 2500);
  }

  function cq() {
    called = '';
    void transmit(`CQ TEST ${setup.myCall}`);
  }
  function answer() {
    if (!hisCall()) return call.focus();
    called = hisCall();
    nr.focus();
    void transmit(`${hisCall()} ${exchange()}`);
  }
  function thank() {
    if (!hisCall() || !nr.value.trim()) return (hisCall() ? nr : call).focus();
    const fixed = called && called !== hisCall() ? `${hisCall()} ` : '';
    write();
    void transmit(`${fixed}TU ${setup.myCall}`);
  }

  /** Enter does whatever comes next. */
  function enter() {
    if (sending) return;
    if (byKey) {
      if (hisCall() && nr.value.trim()) write();
      else (hisCall() ? nr : call).focus();
      return;
    }
    if (!hisCall()) cq();
    else if (nr.value.trim()) thank();
    else if (called === hisCall()) void transmit(again);
    else answer();
  }

  const buttons: [string, string, () => void][] = [
    ['F1', 'CQ', cq],
    ['F2', 'Call and report', answer],
    ['F3', 'Thanks and log', thank],
    ['F4', 'Again?', () => void transmit(called ? again : hisCall() ? `${hisCall()}?` : '?')],
    ['F5', 'My report', () => void transmit(exchange())],
    ['F8', 'Drop them', () => (void transmit('NIL'), (call.value = nr.value = called = ''), call.focus())],
  ];

  // by key, a message ends after about a second of nothing
  let typed = '';
  let quiet = 0;
  const pad = byKey
    ? keypad({
        onDown: () => {
          clearTimeout(quiet);
          if (!sending) {
            sending = true;
            sim.startSending();
            band.mute(true);
          }
        },
        onChar: (c) => {
          typed += c.text;
          onAir.textContent = `Sending: ${typed}`;
          clearTimeout(quiet);
          quiet = window.setTimeout(() => {
            sending = false;
            band.mute(false);
            onAir.textContent = `You sent: ${typed.trim()}`;
            sim.sent(typed, now());
            typed = '';
          }, Math.max(700, (8 * 1200) / settings.sendWpm));
        },
        onSpace: () => (typed += ' '),
      })
    : undefined;

  const entry = h('form', { class: 'entry' },
    h('div', {}, h('label', { for: 'hiscall' }, 'Call'), call),
    h('div', {}, h('label', { for: 'hisnr' }, theirs), nr),
    h('button', { type: 'submit', class: 'primary' }, byKey ? 'Log it' : 'Send'));
  entry.addEventListener('submit', (e) => (e.preventDefault(), enter()));
  // space hops between the two boxes, like logging software does
  for (const [from, to] of [[call, nr], [nr, call]]) {
    from.addEventListener('keydown', (e) => {
      // name and state has a space of its own in it
      if (e.key === ' ' && !(from === nr && setup.style === 'names')) {
        e.preventDefault();
        to.focus();
      }
    });
  }

  const el = h('section', { class: 'contest' },
    h('dl', { class: 'board' },
      h('div', {}, h('dt', {}, 'Time left'), h('dd', {}, time)),
      h('div', {}, h('dt', {}, goal ? `Good contacts of ${goal}` : 'Good contacts'), h('dd', {}, qsos)),
      h('div', {}, h('dt', {}, 'An hour'), h('dd', {}, rate)),
      h('div', {}, h('dt', {}, 'Score'), h('dd', {}, score))),
    h('div', { class: 'work' },
      onAir, entry,
      byKey ? pad!.el : h('div', { class: 'messages' }, ...buttons.map(([key, text, go]) =>
        h('button', { type: 'button', onclick: () => !sending && go() }, h('kbd', {}, key), ` ${text}`))),
      h('p', { class: 'hint' }, byKey
        ? `Key CQ TEST ${setup.myCall}, then their call and ${exchange()}, then TU. Click outside the boxes to key with the space bar.`
        : 'Enter sends whatever comes next. Space hops between the boxes. Escape stops sending.'),
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => finish() }, 'End run'), volumeDial())),
    h('div', { class: 'sheet' }, h('table', {},
      h('caption', {}, 'Log'),
      h('thead', {}, h('tr', {}, ...['Time', 'Call', theirs, 'Check'].map((t) => h('th', { scope: 'col' }, t)))), rows)));

  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Escape') return cut_();
    const hit = buttons.find(([key]) => key === e.key);
    if (!hit || byKey) return;
    e.preventDefault();
    if (!sending) hit[2]();
  };
  window.addEventListener('keydown', keys);

  function paint() {
    const t = now();
    time.textContent = clockText(Math.max(0, limit - t));
    qsos.textContent = String(sim.score.qsos);
    score.textContent = String(sim.score.total);
    rate.textContent = t > 20 ? String(Math.round((sim.score.qsos / t) * 3600)) : '0';
  }

  const ticker = window.setInterval(() => {
    sim.tick(now()).forEach((t) => band.play(t));
    paint();
    if (now() >= limit) finish();
  }, 50);

  function close() {
    over = true;
    clearInterval(ticker);
    clearTimeout(quiet);
    window.removeEventListener('keydown', keys);
    pad?.close();
    voice.stop();
    band.stop();
  }

  function finish() {
    if (over) return;
    const minutes = Math.round((now() / 60) * 10) / 10;
    close();
    const { qsos, total } = sim.score;
    const score = scorer();
    const worked = sim.log.filter((q) => q.status === 'ok').map((q) => [countryOf(q.call), q.call] as const).filter(([c]) => !progress.countries[c]);
    const fresh = new Map(worked.reverse());
    fresh.forEach((c, country) => (progress.countries[country] = c));
    if (sim.log.length) {
      progress.contests.push({ at: Date.now(), qsos, score: total, wpm: setup.wpm, callers: setup.callers, minutes });
      saveProgress();
    }
    score.bonus(qsos * 30 + fresh.size * 20);
    if (qsos) fx('win');
    const news = score.wrapUp();
    if (fresh.size) news.append(h('p', { class: 'news' }, h('span', {}, fresh.size === 1 ? 'New country' : 'New countries'), h('b', {}, [...fresh.keys()].join(', '))));
    done({ qsos, score: total, log: sim.log, news });
  }

  practiced();
  queueMicrotask(() => call.focus());
  return { el, leave: () => !over && close() };
}
