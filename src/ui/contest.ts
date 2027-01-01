import { compose, practiced, progress, saveProgress, saveSettings, settings } from '../app';
import { Band } from '../audio/band';
import { audio } from '../audio/context';
import { fx } from '../audio/fx';
import { Player } from '../audio/player';
import { Contest, type ContestSetup, type LogEntry, type Style, type Transmission } from '../core/contest';
import { countryOf } from '../core/content';
import { encode } from '../core/morse';
import { CALL } from '../settings';
import { bigPlay, ending, frame, touched, type Ending } from './desk';
import { button, go, h, iconButton, marks, slider, type View } from './dom';
import { icon } from './icons';
import { keypad } from './keypad';
import { news, scorer } from './score';

export interface ContestEnd { qsos: number; score: number; log: LogEntry[] }

interface Run {
  setup: ContestSetup;
  exit: string;
  steps?: number;
  at?: number;
  /** Ends early once this many are in the log */
  goal?: number;
  /** Writes out what the other station sends for the first couple of contacts */
  coach?: boolean;
  after: (end: ContestEnd) => Ending;
}

const clockText = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const COACHED = 2;
const fine = () => matchMedia('(pointer: fine)').matches;

/** Running a frequency. Whatever comes next is always the big button, and
 * it says exactly what it will send. */
export function contestRun({ setup, exit, steps, at, goal, coach, after }: Run) {
  const f = frame({ exit, steps, at });
  let close = () => {};
  let byKey = false;

  function start() {
    close();
    const sim = new Contest(setup, Math.random);
    const band = new Band(setup, settings.pitch);
    const voice = new Player();
    band.start();
    const zero = audio().currentTime;
    const now = () => audio().currentTime - zero;
    const limit = setup.minutes * 60;
    const timers = new Set<number>();
    let captions = !!coach;
    let sending = false;
    let called = ''; // the call we last sent an exchange to
    let over = false;

    // ---- the conversation, on the display
    const lines = h('ol', { class: 'talk' });
    f.lcd.put(lines);
    f.lcd.el.classList.add('list', 'top');
    const line = (who: 'me' | 'them', ...what: (Node | string)[]) => {
      const el = h('li', { class: who }, ...what);
      lines.append(el);
      while (lines.children.length > 5) lines.firstElementChild!.remove();
      return el;
    };
    function theirs(t: Transmission) {
      const text = h('b', {});
      const el = line('them', h('span', { class: 'wave' }, h('i'), h('i'), h('i'), h('i'), h('i')), text);
      el.classList.add('live');
      const message = compose(t.text, { charWpm: t.wpm, overallWpm: t.wpm });
      const later = (s: number, what: () => void) => {
        const id = window.setTimeout(() => (timers.delete(id), what()), s * 1000);
        timers.add(id);
      };
      if (captions) {
        // the letters show up as they finish, the same as copying them
        let i = 0;
        t.text.split(' ').forEach((word, w) => [...word].forEach((c, n) => {
          const s = message.symbols[i++];
          if (s) later(s.end, () => text.append((w && !n ? ' ' : '') + c));
        }));
      }
      later(message.duration, () => {
        el.classList.remove('live');
        if (captions) ready();
      });
    }

    // ---- controls
    const call = h('input', { id: 'hiscall', type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
    const nr = h('input', { id: 'hisnr', type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
    const hisCall = () => call.value.trim().toUpperCase();
    const again = setup.style === 'serial' ? 'NR?' : 'AGN?';
    const main = h('button', { type: 'submit', class: 'primary big' });
    const time = h('b', {}, clockText(limit));
    const count = h('b', {}, '0');
    f.lcd.corner.replaceChildren(h('span', {}, icon('check'), count, goal ? ` / ${goal}` : ''), time);

    /** What the big button does right now. */
    function step(): { does: string; text: string; go: () => void } {
      const his = hisCall();
      if (!his) return { does: 'Call for anyone', text: `CQ TEST ${setup.myCall}`, go: cq };
      if (nr.value.trim()) return { does: 'Thank them and log it', text: `TU ${setup.myCall}`, go: thank };
      if (called === his) return { does: 'Ask them to repeat', text: again, go: () => void transmit(again) };
      return { does: 'Answer them', text: `${his} ${sim.mine()}`, go: answer };
    }
    /** Points at what to do next while they are still learning it. */
    function ready() {
      if (!coach || sim.score.qsos >= COACHED) return;
      const his = hisCall();
      call.classList.toggle('show', !his && lines.lastElementChild?.className.includes('them') === true);
      nr.classList.toggle('show', !!his && called === his && !nr.value.trim());
      main.classList.toggle('show', !sending && (his ? called !== his || !!nr.value.trim() : lines.lastElementChild?.className.includes('them') !== true));
    }
    function paint() {
      const { does, text } = step();
      main.replaceChildren(does ? h('small', {}, does) : '', text);
      main.disabled = sending;
      ready();
    }

    async function transmit(text: string) {
      if (over) return;
      sending = true;
      sim.startSending();
      band.mute(true);
      paint();
      const el = line('me', text);
      el.classList.add('live');
      await new Promise<void>((end) => byKey ? byHand(el, text, end) : void voice.play(compose(text, { charWpm: setup.wpm, overallWpm: setup.wpm }), settings.pitch, end));
      if (over) return;
      el.classList.remove('live');
      sending = false;
      band.mute(false);
      sim.sent(text, now());
      paint();
    }
    // by hand, the message waits on the display and each letter lights up once it's sent
    let codes: string[] = [];
    let letterDone: (good: boolean) => void = () => {};
    function byHand(el: HTMLElement, text: string, end: () => void) {
      const words = encode(text).words;
      const letters = words.flat();
      const spots = letters.map((s) => h('span', {}, s.text));
      const help = h('span', { class: 'help' });
      let at = 0;
      let n = 0;
      el.classList.add('by-hand');
      el.replaceChildren(h('span', {}, ...words.flatMap((w, i) => [i ? ' ' : '', ...w.map(() => spots[n++])])), help);
      const move = () => {
        codes = at < letters.length ? [letters[at].code] : [];
        spots.forEach((s, i) => (s.className = i < at ? 'sent' : i === at ? 'next' : ''));
      };
      letterDone = (good) => {
        help.replaceChildren(good ? '' : marks(letters[at].code));
        if (!good) return;
        at++;
        move();
        if (!codes.length) end();
      };
      move();
    }
    function cutOff() {
      if (!sending || byKey) return;
      voice.stop();
      lines.querySelector('.me.live')?.classList.remove('live');
      sending = false;
      band.mute(false);
      sim.sent('', now());
      paint();
    }

    const score = scorer();
    f.hud.replaceChildren(score.el);
    function write() {
      const entry = sim.logQso(hisCall(), nr.value.trim(), now());
      const ok = entry.status === 'ok';
      practiced();
      if (ok) score.bonus(30);
      fx(ok ? 'right' : 'wrong');
      const el = line('them', icon(ok ? 'check' : 'close'), h('b', {}, `${entry.call} ${entry.nr}`), ok || !entry.actual || entry.status === 'dupe' ? '' : h('small', {}, entry.actual));
      el.classList.add(ok ? 'ok' : 'slip');
      f.tell(ok ? `${entry.call} logged.` : entry.status === 'dupe' ? `${entry.call} was already in the log.` : `Wrong. It was ${entry.actual}.`, true);
      call.value = nr.value = called = '';
      if (fine()) call.focus();
      if (coach && sim.score.qsos >= COACHED) captions = false;
      count.textContent = String(sim.score.qsos);
      if (goal) f.fill(Math.min(1, sim.score.qsos / goal));
      cc.setAttribute('aria-pressed', String(captions));
      paint();
      if (goal && sim.score.qsos >= goal) timers.add(window.setTimeout(finish, 2500));
    }
    const cq = () => ((called = ''), void transmit(`CQ TEST ${setup.myCall}`));
    function answer() {
      if (!hisCall()) return call.focus();
      called = hisCall();
      if (fine()) nr.focus();
      void transmit(`${hisCall()} ${sim.mine()}`);
    }
    function thank() {
      if (!hisCall() || !nr.value.trim()) return (hisCall() ? nr : call).focus();
      const fixed = called && called !== hisCall() ? `${hisCall()} ` : '';
      write();
      void transmit(`${fixed}TU ${setup.myCall}`);
    }
    const repeat = () => void transmit(called ? again : hisCall() ? `${hisCall()}?` : '?');
    const skip = () => (void transmit('NIL'), (call.value = nr.value = called = ''), paint());
    // the keys every contest logger uses
    const keys: Record<string, () => void> = { F1: cq, F2: answer, F3: thank, F4: repeat, F5: () => void transmit(sim.mine()), F8: skip };

    const pad = byKey ? keypad({
      onDown: () => !sending && step().go(),
      wanted: () => (sending ? codes : []),
      onChar: (c) => letterDone(codes.includes(c.code)),
    }) : undefined;

    const cc = iconButton('captions', 'Show what they send', () => {
      captions = !captions;
      cc.setAttribute('aria-pressed', String(captions));
    });
    cc.setAttribute('aria-pressed', String(captions));
    const hand = iconButton('key', 'Send by hand', () => ((byKey = !byKey), start()));
    hand.setAttribute('aria-pressed', String(byKey));
    const form = h('form', { class: 'entry' },
      h('div', {}, h('label', { for: 'hiscall' }, 'Call'), call),
      h('div', {}, h('label', { for: 'hisnr' }, { serial: 'Number', pota: 'State', names: 'Name, state' }[setup.style]), nr),
      main);
    form.addEventListener('submit', (e) => (e.preventDefault(), !sending && step().go()));
    form.addEventListener('input', paint);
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
    f.body.replaceChildren(form, pad?.el ?? '', h('div', { class: 'row center' },
      button('Again?', () => !sending && repeat(), '', 'again'), button('Skip them', () => !sending && skip(), '', 'close'), cc, hand, button('Finish', () => finish(), '', 'stop')));

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return cutOff();
      if (!keys[e.key] || byKey) return;
      e.preventDefault();
      if (!sending) keys[e.key]();
    };
    window.addEventListener('keydown', onKey);
    const ticker = window.setInterval(() => {
      sim.tick(now()).forEach((t) => (band.play(t), theirs(t)));
      time.textContent = clockText(Math.max(0, limit - now()));
      if (!goal) f.fill(Math.min(1, now() / limit));
      if (now() >= limit) finish();
    }, 50);

    close = () => {
      over = true;
      clearInterval(ticker);
      timers.forEach((id) => clearTimeout(id));
      window.removeEventListener('keydown', onKey);
      pad?.close();
      voice.stop();
      band.stop();
      close = () => {};
      f.lcd.el.classList.remove('list', 'top');
      f.lcd.corner.replaceChildren();
    };
    function finish() {
      if (over) return;
      const minutes = Math.round((now() / 60) * 10) / 10;
      close();
      const { qsos, total } = sim.score;
      const worked = sim.log.filter((q) => q.status === 'ok').map((q) => [countryOf(q.call), q.call] as const).filter(([c]) => !progress.countries[c]);
      const fresh = new Map(worked.reverse());
      fresh.forEach((c, country) => (progress.countries[country] = c));
      if (sim.log.length) {
        progress.contests.push({ at: Date.now(), qsos, score: total, wpm: setup.wpm, callers: setup.callers, minutes });
        saveProgress();
      }
      score.bonus(fresh.size * 20);
      const end = after({ qsos, score: total, log: sim.log });
      ending(f, { right: qsos, total: sim.log.length, missed: sim.log.filter((q) => q.status !== 'ok' && q.actual).map((q) => q.actual), pass: end.passed, headline: goal ? `${qsos} / ${goal}` : `${qsos} ${qsos === 1 ? 'contact' : 'contacts'}` },
        score, end, [...fresh.keys()].slice(0, 6).map((c) => news('New country', c)));
    }
    practiced();
    paint();
    if (fine()) queueMicrotask(() => call.focus());
  }

  if (touched()) start();
  else {
    f.lcd.ask();
    f.body.append(bigPlay(start));
  }
  return { el: f.el, leave: () => close() };
}

// ---- picking a run

const CLEAR = { qrm: false, qrn: false, qsb: false, flutter: false, lids: false };
type Band_ = Omit<ContestSetup, 'myCall' | 'myName' | 'myRegion' | 'style'>;
const LEVELS: [name: string, callers: number, setup: Band_][] = [
  ['Quiet', 1, { ...CLEAR, wpm: 18, minutes: 5, callers: 1, noise: 0.15 }],
  ['Busy', 3, { ...CLEAR, qsb: true, wpm: 22, minutes: 10, callers: 2, noise: 0.3 }],
  ['Pileup', 6, { ...CLEAR, qsb: true, wpm: 25, minutes: 10, callers: 5, noise: 0.3 }],
  ['Mayhem', 9, { qrm: true, qrn: true, qsb: true, flutter: true, lids: true, wpm: 28, minutes: 10, callers: 7, noise: 0.45 }],
];
let level = 0;
let style: Style = 'serial';
let band: Band_ = { ...LEVELS[0][2] };

export function contest(): View {
  const holder = h('div');
  let leave = () => {};
  const view: View = { title: 'Contest', el: holder, full: true, leave: () => leave() };

  const pickOne = <T>(name: string, kind: string, options: readonly (readonly [T, string, Node | string])[], is: () => T | undefined, set: (v: T) => void) => h('fieldset', { class: kind }, h('legend', { class: 'sr-only' }, name),
    ...options.map(([value, text, face]) => {
      const box = h('input', { type: 'radio', name: kind, onchange: () => set(value) });
      box.checked = is() === value;
      return h('label', {}, box, face, h('small', {}, text));
    }));

  function setup() {
    leave();
    leave = () => {};
    const field = (id: string, name: string, value: string, max: number) => {
      const input = h('input', { id, type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: max });
      input.value = value;
      return [input, h('div', {}, h('label', { for: id }, name), input)] as const;
    };
    const [call, callBox] = field('mycall', 'Your call', settings.myCall, 12);
    const [who, whoBox] = field('myname', 'Name', settings.myName, 10);
    const [where, whereBox] = field('myregion', 'State or province', settings.myRegion, 2);
    const bad = h('p', { class: 'bad', role: 'alert' });
    const more = h('details', { class: 'more' });
    const tick = (key: 'qrm' | 'qrn' | 'qsb' | 'flutter' | 'lids', name: string) => {
      const box = h('input', { type: 'checkbox', onchange: () => (band[key] = box.checked) });
      box.checked = band[key];
      return h('label', { class: 'tick' }, box, name);
    };
    const fillMore = () => more.replaceChildren(h('summary', {}, 'Fine tune'),
      h('div', { class: 'dials' },
        slider('Speed', band.wpm, [10, 45], 'wpm', (v) => (band.wpm = v)), slider('Callers', band.callers, [1, 9], 'at once', (v) => (band.callers = v)),
        slider('Length', band.minutes, [2, 60], 'min', (v) => (band.minutes = v)), slider('Noise', Math.round(band.noise * 100), [0, 100], '%', (v) => (band.noise = v / 100))),
      h('div', { class: 'ticks' }, tick('qsb', 'Fading'), tick('qrm', 'Other stations'), tick('qrn', 'Static'), tick('flutter', 'Flutter'), tick('lids', 'Rude callers')),
      h('div', { class: 'fields' }, callBox, whoBox, whereBox), bad);
    fillMore();

    const form = h('form', { class: 'page setup' },
      h('header', {}, iconButton('close', 'Leave', go('#/play')), h('h1', {}, 'Contest')),
      pickOne('How busy', 'levels', LEVELS.map(([name, n], i) => [i, name, h('span', { class: 'crowd' }, ...Array.from({ length: n }, (_, x) => h('i', { style: `--h:${35 + ((x * 37 + n * 13) % 60)}%` })))] as const), () => level, (v) => {
        level = v;
        band = { ...LEVELS[v][2] };
        fillMore();
      }),
      pickOne('What you trade', 'styles', [['serial', 'Numbers', h('b', {}, '5NN 001')], ['pota', 'Parks', h('b', {}, `5NN ${settings.myRegion}`)], ['names', 'Names', h('b', {}, `${settings.myName} ${settings.myRegion}`)]] as [Style, string, Node][], () => style, (v) => (style = v)),
      h('div', { class: 'row center' }, h('button', { type: 'submit', class: 'primary big' }, icon('play'), 'Start')), more);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const tidy = (x: HTMLInputElement) => x.value.trim().toUpperCase();
      const wrong = !CALL.test(tidy(call)) ? [call, 'That call doesn\'t look right. Something like VE7ABC.'] as const
        : !/^[A-Z]{2,10}$/.test(tidy(who)) ? [who, 'Name is letters only.'] as const
        : !/^[A-Z]{2}$/.test(tidy(where)) ? [where, 'State or province is two letters, like BC.'] as const : undefined;
      if (wrong) {
        more.open = true;
        bad.textContent = wrong[1];
        return wrong[0].focus();
      }
      Object.assign(settings, { myCall: tidy(call), myName: tidy(who), myRegion: tidy(where) });
      saveSettings();
      begin();
    });
    holder.replaceChildren(form);
  }
  function begin() {
    leave();
    const run = contestRun({
      setup: { ...band, style, myCall: settings.myCall, myName: settings.myName, myRegion: settings.myRegion }, exit: '#/play', coach: !progress.contests.length && band.callers === 1,
      after: (end) => ({ passed: end.qsos > 0, buttons: [button('Again', begin, 'primary big', 'again'), button('Change it', setup, '', 'settings')] }),
    });
    leave = run.leave;
    holder.replaceChildren(run.el);
  }
  setup();
  return view;
}
