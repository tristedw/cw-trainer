import { compose, practiced, progress, saveProgress, saveSettings, settings } from '../app';
import { Band } from '../audio/band';
import { audio } from '../audio/context';
import { fx } from '../audio/fx';
import { Player } from '../audio/player';
import { lineUp } from '../core/compare';
import { Contest, Hunt, type ContestSetup, type Game, type LogEntry, type Style, type Transmission } from '../core/contest';
import { countryOf, uncut } from '../core/content';
import { contestSetup, readSetup, TRADES, type ContestChoice } from '../core/custom';
import { Copybook, readCode } from '../core/key';
import { encode } from '../core/morse';
import { CALL } from '../settings';
import { bigPlay, ending, frame, touched, type Ending } from './desk';
import { button, go, h, iconButton, marks, type View } from './dom';
import { icon } from './icons';
import { keypad, type Keyed } from './keypad';
import { news, scorer } from './score';

export interface ContestEnd { qsos: number; score: number; log: LogEntry[] }

interface Run {
  setup: ContestSetup;
  exit: string;
  steps?: number;
  at?: number;
  /** Ends early once this many are in the log */
  goal?: number;
  /** Writes out what the other station sends: for the first couple of contacts, or all of them */
  captions?: 'off' | 'start' | 'on';
  /** Starts with somebody else showing how it goes */
  demo?: boolean;
  byKey?: boolean;
  after: (end: ContestEnd) => Ending;
}

/** What each part of a contact is called, in order. */
const PARTS = { run: ['CQ', 'Their call', 'Number', 'Log it'], hunt: ['Listen', 'Your call', 'Number', 'Log it'] };
export const BOXES: Record<Style, string> = { serial: 'Number', pota: 'State', names: 'Name, state', zone: 'Zone', power: 'Power', call: '', group: 'Group' };

/** What you had over what it was, with the letters that differ standing out. */
export function versus(got: string, want: string): HTMLElement {
  const fits = lineUp(got, want);
  const row = (text: string, ok: boolean[], tag: 'del' | 'ins') => h('b', {}, ...[...text].map((c, i) => (ok[i] || c === ' ' ? c : h(tag, {}, c))));
  return h('span', { class: 'versus' }, h('small', {}, 'You'), row(got, fits.got, 'del'), h('small', {}, 'Them'), row(want, fits.want, 'ins'));
}

const clockText = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const COACHED = 2;
/** How long to wait for the next letter of a call that is still being typed, in ms */
const TYPING = 700;
const fine = () => matchMedia('(pointer: fine)').matches;

/** Running a frequency. Whatever comes next is always the big button, and
 * it says exactly what it will send. */
export function contestRun({ setup, exit, steps, at, goal, captions: written = 'off', demo = false, byKey = false, after }: Run) {
  const f = frame({ exit, steps, at });
  let close = () => {};
  const coach = written === 'start';
  const hunting = setup.work === 'hunt';
  const bare = setup.style === 'call';

  function start(showing = false) {
    close();
    const here: ContestSetup = showing ? { ...setup, callers: 1, repeats: 0, noise: Math.min(setup.noise, 0.1), qrm: false, qrn: false, qsb: false, lids: false, portable: false } : setup;
    const hunt = hunting ? new Hunt(here, Math.random) : undefined;
    const sim: Game = hunt ?? new Contest(here, Math.random);
    const band = new Band(here, settings.pitch);
    const voice = new Player();
    band.start();
    const zero = audio().currentTime;
    const now = () => audio().currentTime - zero;
    const limit = setup.minutes * 60;
    const timers = new Set<number>();
    let captions = showing || written !== 'off';
    let sending = false;
    let called = ''; // the call we last sent an exchange to
    let sentLast = ''; // our last exchange, in case they want it again
    let outgoing = '';
    let asking = false; // they just asked for it
    let heard: (text: string) => void = () => {};
    let over = false;
    /** Real contact to what went in the log */
    const wrote: Record<string, string> = {};

    // ---- the conversation, on the display
    const lines = h('ol', { class: 'talk' });
    f.lcd.put(lines);
    f.lcd.el.classList.add('list', 'top');
    const line = (who: 'me' | 'them', ...what: (Node | string)[]) => {
      const el = h('li', { class: who }, ...what);
      lines.append(el);
      while (lines.children.length > 5 || (lines.children.length > 1 && f.lcd.el.scrollHeight > f.lcd.el.clientHeight)) lines.firstElementChild!.remove();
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
        asking = /^(NR|AGN)?\?$/.test(t.text) && !!sentLast;
        // TT7 is 007, which nobody can guess the first time
        const nr = t.text.split(' ').pop()!;
        if (captions && ['serial', 'power'].includes(setup.style) && /\d|5NN/.test(t.text) && /^[\dTN]*[TN][\dTN]*$/.test(nr) && nr !== '5NN') el.append(h('small', {}, `= ${uncut(nr)}`));
        paint();
        heard(t.text);
      });
    }

    // ---- controls
    const call = h('input', { id: 'hiscall', type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
    const nr = h('input', { id: 'hisnr', type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
    const hisCall = () => call.value.trim().toUpperCase();
    const again = setup.style === 'serial' ? 'NR?' : 'AGN?';
    const main = h('button', { type: 'submit', class: 'primary big' });
    const mine = button('Mine again', () => !sending && giveMine(), '');
    const time = h('b', {}, clockText(limit));
    const count = h('b', {}, '0');
    f.lcd.corner.replaceChildren(h('span', {}, icon('check'), count, goal ? ` / ${goal}` : ''), time);

    const parts = h('ol', { class: 'parts' }, ...PARTS[hunting ? 'hunt' : 'run'].filter((_, i) => !bare || i !== 2).map((t) => h('li', {}, t)));

    interface Step { does: string; text: string; go: () => void; part: 0 | 1 | 2 | 3 }
    /** What the big button does right now. */
    function step(): Step {
      const his = hisCall();
      const resend = { does: 'They missed yours. Send it again', text: sentLast, go: () => void transmit(sentLast, 2), part: 2 } as const;
      if (hunt) {
        if (hunt.stage === 'done') return { does: 'Find another CQ', text: 'Next', go: next, part: 0 };
        if (asking) return resend;
        if (hunt.stage === 'calling') return { does: 'Give them your call', text: setup.myCall, go: () => {
          const show = checkCall(his);
          void transmit(setup.myCall, 1);
          show?.();
        }, part: 1 };
        if (his && (bare || nr.value.trim())) return { does: 'Send yours and log it', text: sim.mine(), go: swap, part: 3 };
        return { does: 'Ask them to repeat', text: again, go: () => void transmit(again, 2), part: 2 };
      }
      if (asking && his) return resend;
      const waiting = sim.anyone;
      if (!his) return waiting
        ? { does: 'Type their call, or ask for it again', text: '?', go: () => void transmit('?'), part: 1 }
        : { does: sim.log.length || lines.children.length ? 'Nobody there. Call again' : 'Call for anyone', text: `CQ TEST ${setup.myCall}`, go: cq, part: 0 };
      if (nr.value.trim() || (bare && called === his)) return { does: 'Thank them and log it', text: `TU ${setup.myCall}`, go: thank, part: 3 };
      if (!waiting && !sending) return { does: 'They gave up. Call again', text: `CQ TEST ${setup.myCall}`, go: cq, part: 0 };
      if (called === his) return { does: 'Ask them to repeat', text: again, go: () => void transmit(again, 2), part: 2 };
      if (!CALL.test(his)) return { does: 'Ask for the rest', text: `${his.replace(/\?+$/, '')}?`, go: answer, part: 1 };
      return { does: 'Answer them', text: `${his} ${sim.mine()}`, go: answer, part: 1 };
    }
    /** Points at what to do next while they are still learning it. */
    function ready(now: Step) {
      const on = showing || (coach && sim.score.qsos < COACHED);
      const theirTurn = lines.lastElementChild?.className.includes('live') === true;
      const empty = now.part === 1 && !hisCall() ? call : now.part === 2 && !asking ? (hisCall() ? nr : call) : undefined;
      // on the hunt their call is there for the taking from the first CQ on
      const box = hunt && now.part === 1 && !hisCall() ? call : hunt && now.part === 1 ? undefined : empty;
      call.classList.toggle('show', on && box === call);
      nr.classList.toggle('show', on && box === nr);
      main.classList.toggle('show', on && !sending && !theirTurn && !box);
    }
    let painted = '';
    let part: Step['part'] = 0;
    /** What is going out, or what could go out next. */
    const current = (): Step => (sending ? { does: 'Sending', text: outgoing, go: () => {}, part } : step());
    function paint() {
      const now = current();
      painted = now.does + now.text + sending;
      main.replaceChildren(now.does ? h('small', {}, now.does) : '', now.text);
      main.disabled = sending;
      [...parts.children].forEach((li, i) => {
        const on = i === (bare && now.part === 3 ? 2 : now.part === 2 && bare ? 1 : now.part);
        if (on) li.setAttribute('aria-current', 'step');
        else li.removeAttribute('aria-current');
      });
      mine.disabled = !sentLast;
      ready(now);
    }

    async function transmit(text: string, at: Step['part'] = 1, asTyped?: (el: HTMLElement, end: (sent: string) => void) => void) {
      if (over) return;
      outgoing = text;
      part = at;
      sending = true;
      asking = false;
      sim.startSending();
      band.mute(true);
      paint();
      const el = line('me', text);
      el.classList.add('live');
      const said = await new Promise<string>((end) => pad ? byHand(el, text, end) : asTyped ? asTyped(el, end) : void voice.play(compose(text, { charWpm: sim.wpm, overallWpm: sim.wpm }), settings.pitch, () => end(text)));
      if (over) return;
      el.classList.remove('live');
      sending = false;
      band.mute(false);
      // they only know what they heard
      if (said !== text && called && !said.includes(called)) called = sentLast = '';
      sim.sent(said, now());
      paint();
    }
    // Their call goes out straight from the box, so you can hit enter on the
    // first half and type the rest while it is being sent.
    let typed = (_: boolean) => {};
    function sendCall() {
      const exchange = sim.mine();
      let last = performance.now();
      let more = false;
      let before = ''; // went out, but got changed since
      let out = '';
      let rest: string[] | undefined;
      const box = () => hisCall().replace(/\?+$/, '');
      const ending = (his: string) => (CALL.test(his) ? ` ${exchange}` : '?');
      let show = () => {};

      const first = box();
      void transmit(first + ending(first), 1, (el, end) => {
        show = () => {
          const his = rest ? out : box();
          outgoing = his + ending(his);
          el.textContent = before + outgoing;
        };
        void voice.live(() => {
          if (rest) return rest.shift() ?? null;
          const his = box();
          if (!his.startsWith(out)) {
            before += `${out} `;
            out = '';
            return ' ';
          }
          if (his.length > out.length) {
            out += his[out.length];
            return encode(out.slice(-1)).words[0]?.[0]?.code ?? ' ';
          }
          const waiting = more || !CALL.test(out);
          if (waiting && performance.now() - last < TYPING) return undefined;
          const text = ending(out);
          rest = encode(text).words.flatMap((w) => [...(text[0] === ' ' ? [' '] : []), ...w.map((s) => s.code)]);
          show();
          if (CALL.test(out)) settle(out, exchange);
          return rest.shift() ?? null;
        }, sim.wpm, settings.pitch, () => {
          typed = () => {};
          end(out + ending(out));
        });
      });
      typed = (enter) => {
        if (enter) return void (last = 0);
        last = performance.now();
        more = true;
        if (!rest) show();
      };
    }
    /** That is the call we answered, for better or worse. */
    function settle(his: string, exchange: string) {
      called = his;
      sentLast = exchange;
      if (fine() && !bare && !showing) nr.focus();
      checkCall(his)?.();
    }
    // By hand, the message on the display is only a suggestion. A few slips don't matter,
    // but send something else and that is what goes out.
    let book: Copybook | undefined;
    let keyedOne: (c: Keyed) => void = () => {};
    let keyedSpace = () => {};
    let quiet = 0;
    function byHand(el: HTMLElement, text: string, end: (sent: string) => void) {
      const words = encode(text).words;
      const letters = words.flat();
      const spots = letters.map((s) => h('span', {}, s.text));
      const help = h('span', { class: 'help' });
      const sent = (book = new Copybook(letters.map((s) => s.code)));
      let raw = '';
      let n = 0;
      el.classList.add('by-hand');
      el.replaceChildren(h('span', {}, ...words.flatMap((w, i) => [i ? ' ' : '', ...w.map(() => spots[n++])])), help);
      const paintSpots = () => spots.forEach((s, i) => (s.className = i < sent.at ? (sent.right(i) ? 'sent' : 'slip') : i === sent.at ? 'next' : ''));
      const over = (said: string) => {
        clearTimeout(quiet);
        book = undefined;
        if (said !== text) el.replaceChildren(said);
        end(said);
      };
      const lost = () => sent.wrong > Math.floor(letters.length / 4);
      keyedOne = (c) => {
        const { index, good } = sent.take(c.code);
        raw += c.text.replace(/[<>]/g, '');
        help.replaceChildren(good ? '' : marks(letters[index].code));
        paintSpots();
        clearTimeout(quiet);
        if (!sent.done) return void (quiet = window.setTimeout(() => over(raw.trim()), 8000));
        let k = 0;
        over(lost() ? words.map((w) => w.map(() => readCode(sent.got[k++])).join('')).join(' ') : text);
      };
      keyedSpace = () => {
        if (!book) return;
        raw += ' ';
        // mostly something else, and it reads as something: that was on purpose
        const said = raw.trim();
        if (sent.wrong * 2 > sent.at && !said.includes('*') && (said.length > 1 || said === '?')) over(said);
      };
      paintSpots();
    }
    function cutOff() {
      if (!sending || pad) return;
      voice.stop();
      typed = () => {};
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
      if (!showing) practiced();
      if (ok && !showing) score.bonus(30);
      fx(ok ? 'right' : 'wrong');
      // 12, 012 and T12 are all the same number
      const plain = (t: string) => t.replace(/ (\S+)$/, (all, n: string) => (setup.style === 'serial' || setup.style === 'power' ? ` ${uncut(n).padStart(3, '0')}` : all));
      const got = plain(`${entry.call} ${entry.nr}`.trim());
      const real = plain(entry.actual);
      const wrong = !ok && !!entry.actual && entry.status !== 'dupe';
      if (wrong) wrote[entry.actual] = `${entry.call} ${entry.nr}`.trim();
      const el = line('them', icon(ok ? 'check' : 'close'), wrong ? versus(got, real) : h('b', {}, `${entry.call} ${entry.nr}`), entry.status === 'dupe' ? h('small', {}, 'Worked before') : !ok && !entry.actual ? h('small', {}, 'Not on the air') : '');
      el.classList.add(ok ? 'ok' : 'slip');
      f.tell(ok ? `${entry.call} logged.` : entry.status === 'dupe' ? `${entry.call} was already in the log.` : `Wrong. It was ${entry.actual}.`, true);
      call.value = nr.value = called = '';
      if (fine() && !showing) call.focus();
      if (coach && sim.score.qsos >= COACHED) captions = showing;
      count.textContent = String(sim.score.qsos);
      if (goal && !showing) f.fill(Math.min(1, sim.score.qsos / goal));
      cc.setAttribute('aria-pressed', String(captions));
      paint();
      if (!showing && goal && sim.score.qsos >= goal) timers.add(window.setTimeout(finish, 2500));
    }
    const cq = () => ((called = sentLast = call.value = nr.value = ''), void transmit(`CQ TEST ${setup.myCall}`, 0));
    function answer() {
      if (!hisCall()) return call.focus();
      if (!pad) {
        if (fine() && !showing) call.focus();
        return sendCall();
      }
      const his = hisCall().replace(/\?+$/, '');
      if (!CALL.test(his)) return void transmit(`${his}?`);
      void transmit(`${his} ${sim.mine()}`);
      settle(his, sim.mine());
    }
    /** A busted call shows up right away, while there is still time to fix it. */
    function checkCall(his: string) {
      const real = sim.setup.reveal && CALL.test(his) ? sim.meant(his) : undefined;
      return real ? () => {
        line('them', versus(his, real)).classList.add('slip');
        f.tell(`You sent ${his}. It is ${real}.`, true);
      } : undefined;
    }
    /** On the hunt ours goes out last, so it goes in the log at the same time. */
    function swap() {
      sentLast = sim.mine();
      write();
      void transmit(sentLast, 3);
    }
    function next() {
      call.value = nr.value = called = sentLast = '';
      lines.replaceChildren();
      hunt!.tune(now());
      if (fine() && !showing) call.focus();
      paint();
    }
    function thank() {
      if (!hisCall() || (!bare && !nr.value.trim())) return (hisCall() ? nr : call).focus();
      const fixed = called && called !== hisCall() ? `${hisCall()} ` : '';
      sentLast = '';
      write();
      void transmit(`${fixed}TU ${setup.myCall}`, 3);
    }
    const repeat = () => void transmit(called || hunt?.stage === 'answered' ? again : hisCall() ? `${hisCall()}?` : '?');
    const skip = () => (hunt ? next() : (void transmit('NIL'), (call.value = nr.value = called = sentLast = ''), paint()));
    // the keys every contest logger uses
    const giveMine = () => void transmit(sentLast || sim.mine());
    const keys: Record<string, () => void> = hunt
      ? { F2: () => step().go(), F4: repeat, F5: giveMine, F8: next }
      : { F1: cq, F2: answer, F3: thank, F4: repeat, F5: giveMine, F8: skip };

    const pad = byKey && !showing ? keypad({
      onDown: () => !sending && step().go(),
      wanted: () => (book ? [book.wanted[book.at]] : []),
      upcoming: () => book?.wanted.slice(book.at + 1, book.at + 2) ?? [],
      onChar: (c) => keyedOne(c),
      onSpace: () => keyedSpace(),
    }) : undefined;

    const cc = iconButton('captions', 'Show what they send', () => {
      captions = !captions;
      cc.setAttribute('aria-pressed', String(captions));
    });
    cc.setAttribute('aria-pressed', String(captions));
    const hand = iconButton('key', 'Send by hand', () => ((byKey = !byKey), start()));
    hand.setAttribute('aria-pressed', String(byKey));
    const form = h('form', { class: bare ? 'entry bare' : 'entry' },
      h('div', {}, h('label', { for: 'hiscall' }, 'Call'), call),
      !bare && h('div', {}, h('label', { for: 'hisnr' }, BOXES[setup.style]), nr),
      main);
    form.addEventListener('submit', (e) => (e.preventDefault(), sending ? typed(true) : step().go()));
    form.addEventListener('input', (e) => (e.target === call && sending && typed(false), paint()));
    // space hops between the two boxes, like logging software does
    for (const [from, to] of bare ? [] : [[call, nr], [nr, call]]) {
      from.addEventListener('keydown', (e) => {
        // name and state has a space of its own in it
        if (e.key === ' ' && !(from === nr && setup.style === 'names')) {
          e.preventDefault();
          to.focus();
        }
      });
    }
    const tools = showing ? h('div', { class: 'row center tools' }, button('Skip this', () => start(), '', 'next')) : h('div', { class: 'row center tools' },
      button('Again?', () => !sending && repeat(), '', 'again'), mine, button(hunt ? 'Next' : 'Skip them', () => !sending && skip(), '', hunt ? 'next' : 'close'), cc, hand,
      coach && !sim.log.length && iconButton('hint', 'Watch one', () => start(true)), button('Finish', () => finish(), '', 'stop'));
    f.body.replaceChildren(parts, form, pad?.el ?? '', tools);
    form.inert = showing;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return cutOff();
      if (!keys[e.key] || pad || showing) return;
      e.preventDefault();
      if (!sending) keys[e.key]();
    };
    window.addEventListener('keydown', onKey);
    const ticker = window.setInterval(() => {
      sim.tick(now()).forEach((t) => (band.play(t), theirs(t)));
      // callers come and go while nobody touches anything
      const s = current();
      if (s.does + s.text + sending !== painted) paint();
      if (showing) return;
      time.textContent = clockText(Math.max(0, limit - now()));
      if (!goal) f.fill(Math.min(1, now() / limit));
      if (now() >= limit) finish();
    }, 50);

    close = () => {
      over = true;
      clearInterval(ticker);
      timers.forEach((id) => clearTimeout(id));
      clearTimeout(quiet);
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
      const { qsos, total, multipliers } = sim.score;
      const worked = sim.log.filter((q) => q.status === 'ok').map((q) => [countryOf(q.call), q.call] as const).filter(([c]) => !progress.countries[c]);
      const fresh = new Map(worked.reverse());
      fresh.forEach((c, country) => (progress.countries[country] = c));
      if (sim.log.length) {
        progress.contests.push({ at: Date.now(), qsos, score: total, wpm: setup.wpm, callers: setup.callers, minutes });
        saveProgress();
      }
      score.bonus(fresh.size * 20);
      const end = after({ qsos, score: total, log: sim.log });
      ending(f, { right: qsos, total: sim.log.length, missed: sim.log.filter((q) => q.status !== 'ok' && q.actual).map((q) => q.actual), wrote, pass: end.passed, headline: goal ? `${qsos} / ${goal}` : `${qsos} ${qsos === 1 ? 'contact' : 'contacts'}` },
        score, end, [...(qsos ? [news(`${qsos} ${qsos === 1 ? 'contact' : 'contacts'} x ${multipliers} ${multipliers === 1 ? 'prefix' : 'prefixes'}`, String(total))] : []), ...[...fresh.keys()].slice(0, 6).map((c) => news('New country', c))]);
    }
    if (hunt) next();
    else paint();
    if (showing) return void show();
    practiced();
    if (fine()) queueMicrotask(() => call.focus());

    /** Works one station by itself, pressing the same buttons you would. */
    async function show() {
      const wait = (ms: number) => new Promise<void>((end) => timers.add(window.setTimeout(end, ms)));
      const reply = () => new Promise<string>((end) => (heard = end));
      const press = async () => {
        await wait(700);
        main.classList.add('down');
        await wait(260);
        main.classList.remove('down');
        const back = reply();
        step().go();
        return back;
      };
      const type = async (box: HTMLInputElement, text: string) => {
        await wait(600);
        for (const c of text) {
          box.value += c;
          await wait(130);
        }
        paint();
      };
      const first = hunt ? await reply() : await press();
      await type(call, first.split(' ').find((w) => CALL.test(w))!);
      const words = (await press()).split(' ').filter((w) => w !== 'R' && w !== '5NN' && w !== setup.myCall);
      if (!bare) await type(nr, setup.style === 'serial' || setup.style === 'power' && /\d/.test(words.join('')) ? uncut(words.join('')) : words.join(' '));
      await press();
      await wait(600);
      close();
      f.tell('That was one contact. Your turn.', true);
      f.body.replaceChildren(h('div', { class: 'row center' }, button('Your turn', () => start(), 'primary big', 'play'), button('Watch again', () => start(true), '', 'again')));
      f.body.querySelector('button')!.focus({ preventScroll: true });
    }
  }

  if (touched()) start(demo);
  else {
    f.lcd.ask();
    f.body.append(bigPlay(() => start(demo)));
  }
  return { el: f.el, leave: () => close() };
}

// ---- picking a run

const CLEAR = { qrm: false, qrn: false, qsb: false, flutter: false, lids: false };
const LEVELS: [name: string, people: number, setup: Partial<ContestChoice>][] = [
  ['Quiet', 1, { wpm: 18, minutes: 5, callers: 1, noise: 15, tones: 60, weakest: 70 }],
  ['Busy', 3, { qsb: true, wpm: 22, callers: 2, noise: 30, tones: 250, weakest: 30 }],
  ['Pileup', 6, { qsb: true, wpm: 25, callers: 5, noise: 30, tones: 250, weakest: 30 }],
  ['Mayhem', 9, { qrm: true, qrn: true, qsb: true, flutter: true, lids: true, wpm: 28, callers: 7, noise: 45, tones: 250, weakest: 30, repeats: 20 }],
];
let level = 0;
let style: Style = 'serial';
let work: 'run' | 'hunt' = 'run';

export const pickOne = <T>(name: string, kind: string, options: readonly (readonly [T, string, Node | string])[], is: () => T | undefined, set: (v: T) => void) => h('fieldset', { class: kind }, h('legend', { class: 'sr-only' }, name),
  ...options.map(([value, text, face]) => {
    const box = h('input', { type: 'radio', name: `${kind}-${name}`, onchange: () => set(value) });
    box.checked = is() === value;
    return h('label', {}, box, face, h('small', {}, text));
  }));

/** Your call, name and state. Comes with the check that they can be sent. */
export function station(onSaved?: () => void) {
  const field = (id: string, name: string, value: string, max: number) => {
    const input = h('input', { id, type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: max });
    input.value = value;
    return [input, h('div', {}, h('label', { for: id }, name), input)] as const;
  };
  const [call, callBox] = field('mycall', 'Your call', settings.myCall, 12);
  const [who, whoBox] = field('myname', 'Name', settings.myName, 10);
  const [where, whereBox] = field('myregion', 'State or province', settings.myRegion, 2);
  const bad = h('p', { class: 'bad', role: 'alert' });
  const save = (): boolean => {
    const tidy = (x: HTMLInputElement) => x.value.trim().toUpperCase();
    const wrong = !CALL.test(tidy(call)) ? [call, 'That call doesn\'t look right. Something like VE7ABC.'] as const
      : !/^[A-Z]{2,10}$/.test(tidy(who)) ? [who, 'Name is letters only.'] as const
      : !/^[A-Z]{2}$/.test(tidy(where)) ? [where, 'State or province is two letters, like BC.'] as const : undefined;
    bad.textContent = wrong?.[1] ?? '';
    if (wrong) return false;
    Object.assign(settings, { myCall: tidy(call), myName: tidy(who), myRegion: tidy(where) });
    saveSettings();
    onSaved?.();
    return true;
  };
  const el = h('div', { class: 'me' }, callBox, whoBox, whereBox, bad);
  el.addEventListener('change', save);
  return {
    el,
    save: () => save() || (bad.scrollIntoView({ block: 'center' }), false),
  };
}

/** Runs a picked or custom setup, with a way back to change it. */
export function runChoice(choice: ContestChoice, change: () => void, again: () => void, demo = false) {
  return contestRun({
    setup: contestSetup(choice, settings), exit: '#/play', captions: choice.captions, byKey: choice.byKey, goal: choice.goal || undefined, demo,
    after: (end) => ({ passed: end.qsos > 0, buttons: [button('Again', again, 'primary big', 'again'), button('Change it', change, '', 'settings')] }),
  });
}

export function contest(): View {
  const holder = h('div');
  let leave = () => {};
  const view: View = { title: 'Contest', el: holder, full: true, leave: () => leave() };

  function setup() {
    leave();
    leave = () => {};
    const hunted = h('b');
    const state = h('b');
    const named = h('b');
    const mine = () => {
      hunted.textContent = settings.myCall;
      state.textContent = `5NN ${settings.myRegion}`;
      named.textContent = `${settings.myName} ${settings.myRegion}`;
    };
    mine();
    const me = station(mine);
    const crowd = (n: number) => h('span', { class: 'crowd' }, ...Array.from({ length: n }, (_, x) => h('i', { style: `--h:${35 + ((x * 37 + n * 13) % 60)}%` })));
    const begin = (demo: boolean) => me.save() && run(demo);
    const form = h('form', { class: 'page setup' },
      h('header', {}, iconButton('close', 'Leave', go('#/play')), h('h1', {}, 'Contest')),
      me.el,
      pickOne('Your side', 'sides', [['run', 'You call, they answer', h('b', {}, 'CQ')], ['hunt', 'They call, you answer', hunted]] as const, () => work, (v) => (work = v)),
      pickOne('How busy', 'levels', LEVELS.map(([name, n], i) => [i, name, crowd(n)] as const), () => level, (v) => (level = v)),
      pickOne('What you trade', 'styles', TRADES.map(([id, name, sample]) => [id, name, id === 'pota' ? state : id === 'names' ? named : h('b', {}, sample)] as const), () => style, (v) => (style = v)),
      h('div', { class: 'row center' }, button('Custom', () => me.save() && go('#/custom/contest')(), '', 'settings')),
      h('div', { class: 'start' }, h('button', { type: 'submit', class: 'primary big' }, icon('play'), 'Start'), button('Watch one', () => begin(true), 'big', 'hint')));
    form.addEventListener('submit', (e) => (e.preventDefault(), begin(false)));
    holder.replaceChildren(form);
  }
  function run(demo = false) {
    leave();
    const choice: ContestChoice = { ...readSetup('contest', {}), ...CLEAR, ...LEVELS[level][2], work, style, captions: !progress.contests.length && level === 0 ? 'start' : 'off' };
    const r = runChoice(choice, setup, () => run(), demo);
    leave = r.leave;
    holder.replaceChildren(r.el);
  }
  setup();
  return view;
}
