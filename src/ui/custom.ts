import { progress, saveProgress, settings } from '../app';
import { Band } from '../audio/band';
import { makeText, wordsFrom } from '../core/content';
import { ALL_CHARS, LESSONS } from '../core/course';
import { FIELDS, readSetup, sampleOf, tidyWords, type ContestChoice, type Field, type GameSetup, type Kind, type ListenSetup, type Mode, type SendSetup, type Setups, type What } from '../core/custom';
import { seen } from '../core/progress';
import { pick } from '../core/random';
import { pickOne, runChoice, station } from './contest';
import { desk, type Drill, type Ending, type Result } from './desk';
import { button, go, h, iconButton, label, slider, type View } from './dom';
import { climb, copy, hear, meet, qso, send, sendText } from './drills';
import { falling, sprint, word } from './games';
import { icon } from './icons';
import { catchIt, echo, oddOne, pairs, pickOut, square } from './minigames';

const TITLES: Record<Kind, string> = { listen: 'Custom listening', send: 'Custom sending', game: 'Custom game', contest: 'Custom contest' };
const random = Math.random;
const SIGNS = ALL_CHARS.filter((c) => c.length === 1 && !/[A-Z0-9]/.test(c));

interface Texting { what: What; chars: string[]; own: string; group: number }
const group = (chars: string[], length: number) => Array.from({ length }, () => pick(random, chars)).join('');

/** Where the next text comes from, and the keys it takes to type it. */
function source(c: Texting): { make: () => string; chars?: string[] } {
  const plain = c.chars.filter((x) => x.length === 1);
  switch (c.what) {
    case 'groups': return { make: () => group(plain, c.group), chars: plain };
    case 'words': {
      const words = wordsFrom(plain);
      return { make: () => pick(random, words), chars: plain };
    }
    case 'own': {
      const words = tidyWords(c.own);
      return { make: () => pick(random, words), chars: ALL_CHARS.filter((x) => x.length === 1 && words.some((w) => w.includes(x))) };
    }
    case 'calls': case 'exchanges': case 'numbers': case 'shorthand': case 'phrases': case 'prefixes': case 'names': case 'towns': {
      const kind = c.what;
      return { make: () => makeText(kind, random) };
    }
    default: return { make: () => pick(random, c.chars) };
  }
}

/** What stops it from starting, if anything. */
function trouble(kind: Kind, setup: Setups[Kind]): string {
  if (kind === 'contest') return '';
  if (kind === 'game') {
    const c = setup as GameSetup;
    const uses = FIELDS.game.find((f) => f.type === 'chars')?.when?.(c);
    return !uses || c.chars.filter((x) => c.game !== 'square' || x.length === 1).length > 1 ? '' : 'Pick at least two letters.';
  }
  const c = setup as ListenSetup | SendSetup;
  if (c.what === 'own' && !tidyWords(c.own).length) return 'Type a few words first.';
  if ((c.what === 'chars' || c.what === 'groups') && c.chars.filter((x) => c.what === 'chars' || x.length === 1).length < 2) return 'Pick at least two letters.';
  if (c.what === 'words' && !wordsFrom(c.chars).length) return 'No words with just those letters. Add a few more.';
  return '';
}

/** Runs a drill with the band open behind it. */
const onAir = (c: ListenSetup, drill: Drill): Drill => (d) => {
  const band = new Band({ noise: c.noise / 100, qrn: c.crashes, qsb: false, flutter: false }, settings.pitch);
  band.start();
  const stop = drill(d);
  return () => (band.stop(), stop());
};

function listening(c: ListenSetup): Drill {
  const drill = c.what === 'contacts' ? qso(c.count)
    : c.what === 'chars' ? hear({ pool: c.chars, mode: c.until, count: c.count, hints: c.hints })
    : copy({ kind: 'copy', text: c.what === 'groups' || c.what === 'own' ? 'words' : c.what, count: c.count }, { ...source(c), blind: c.blind });
  return c.noise || c.crashes ? onAir(c, drill) : drill;
}

const sending = (c: SendSetup): Drill => c.what === 'chars' ? send(c.chars, [], c.count, c.codes)
  : sendText({ kind: 'sendText', text: c.what === 'groups' || c.what === 'own' || c.what === 'contacts' ? 'words' : c.what, count: c.count }, { ...source(c), codes: c.codes });

type Running = Pick<View, 'el' | 'leave'>;

function start(kind: Kind, setup: Setups[Kind], change: () => void, again: () => void): Running {
  const after = (r: Result, more: () => void): Ending => ({ passed: r.pass, buttons: [button('Again', more, 'primary big', 'again'), button('Change it', change, '', 'settings')] });
  switch (kind) {
    case 'listen': {
      const c = setup as ListenSetup;
      let met = !(c.meet && c.what === 'chars');
      const d = desk({
        exit: '#/play', wpm: c.wpm, charWpm: c.charWpm, gap: c.gap, pace: true,
        drill: (x) => (met ? listening(c) : meet(c.chars))(x),
        after(r, more) {
          if (met) return after(r, more);
          met = true;
          return void more();
        },
      });
      return d;
    }
    case 'send': {
      const c = setup as SendSetup;
      return desk({ exit: '#/play', wpm: settings.sendWpm, drill: sending(c), after });
    }
    case 'game': {
      const c = setup as GameSetup;
      switch (c.game) {
        case 'fall': case 'fall-key': return falling(c.game === 'fall-key', c, change);
        case 'sprint': return sprint(c, change);
        case 'word': return word(c, again, change);
        case 'pairs': return pairs(c, change);
        case 'echo': return echo(c, change);
        case 'square': return square(c, change);
        case 'catch': return catchIt(c, change);
        case 'odd': return oddOne(c, change);
        case 'pick': return pickOut({ ...c, make: source({ what: c.climbs, chars: c.climbs === 'groups' ? c.chars : ALL_CHARS, own: '', group: 5 }).make }, change);
        case 'climb': {
          const { make, chars } = source({ what: c.climbs, chars: c.climbs === 'groups' ? c.chars : ALL_CHARS, own: '', group: 5 });
          const abc = ALL_CHARS.filter((x) => /^[A-Z]$/.test(x));
          return desk({ exit: '#/play', wpm: c.start, charWpm: 10, drill: climb(c.count, { step: c.step, make, chars: c.climbs === 'words' ? abc : chars }), after });
        }
      }
    }
    case 'contest': return runChoice(setup as ContestChoice, change, again);
  }
}

/** The letters as keys you switch on and off, with a few sets to start from. */
function letters(value: string[], set: (v: string[]) => void): HTMLElement {
  const on = new Set(value);
  const keys = ALL_CHARS.slice().sort((a, b) => order(a) - order(b) || (a < b ? -1 : 1)).map((c) => {
    const key = h('button', { type: 'button', onclick: () => ((on.has(c) ? on.delete(c) : on.add(c)), done()) }, label(c));
    return [c, key] as const;
  });
  function done() {
    keys.forEach(([c, key]) => key.setAttribute('aria-pressed', String(on.has(c))));
    set(ALL_CHARS.filter((c) => on.has(c)));
  }
  const mine = seen(progress);
  const sets: [string, string[]][] = [
    ['Mine', mine.length > 1 ? mine : LESSONS[0].chars], ['A-Z', ALL_CHARS.filter((c) => /^[A-Z]$/.test(c))], ['0-9', ALL_CHARS.filter((c) => /^\d$/.test(c))], ['? / ,', SIGNS],
  ];
  const all = (chars: string[]) => chars.length > 0 && chars.every((c) => on.has(c));
  done();
  return h('div', { class: 'picker' },
    h('div', { class: 'row' }, ...sets.map(([name, chars]) => button(name, () => {
      const drop = all(chars);
      chars.forEach((c) => (drop ? on.delete(c) : on.add(c)));
      done();
    })), button('None', () => (on.clear(), done()))),
    h('div', { class: 'letters', role: 'group', 'aria-label': 'Letters' }, ...keys.map(([, k]) => k)));
}
const order = (c: string) => (/^[A-Z]$/.test(c) ? 0 : /^\d$/.test(c) ? 1 : c.length === 1 ? 2 : 3);

/** Draws whatever the list of fields says, and keeps the setup in step. */
function fields<K extends Kind>(kind: K, setup: Setups[K]): HTMLElement[] {
  const c = setup as unknown as Record<string, unknown>;
  const list = FIELDS[kind] as Field<Setups[K]>[];
  const shown: [Field<Setups[K]>, HTMLElement][] = [];
  const check = () => shown.forEach(([f, el]) => (el.hidden = !!f.when && !f.when(setup)));
  const put = (f: Field<Setups[K]>, el: HTMLElement) => (shown.push([f, el]), el);
  const big: HTMLElement[] = [];
  const dials = h('div', { class: 'dials' });
  const ticks = h('div', { class: 'ticks' });
  for (const f of list) {
    const set = (v: unknown) => ((c[f.key] = v), check());
    switch (f.type) {
      case 'number': dials.append(put(f, slider(f.name, c[f.key] as number, [f.min, f.max], (v) => (v === 0 && f.zero) || `${v} ${f.unit}`, set, f.step))); break;
      case 'tick': {
        const box = h('input', { type: 'checkbox', onchange: () => set(box.checked) });
        box.checked = c[f.key] as boolean;
        ticks.append(put(f, h('label', { class: 'tick' }, box, f.name)));
        break;
      }
      case 'choice': big.push(put(f, h('div', { class: 'ask' }, h('h2', { 'aria-hidden': 'true' }, f.name), pickOne(f.name, 'styles', f.options.map(([v, name, sample]) => [v, name, h('b', {}, sample)] as const), () => c[f.key] as string, set)))); break;
      case 'chars': big.push(put(f, letters(c[f.key] as string[], set))); break;
      case 'text': {
        const input = h('input', { id: `f-${f.key}`, type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 2000, placeholder: 'CQ TEST QRZ', oninput: () => set(input.value) });
        input.value = c[f.key] as string;
        big.push(put(f, h('div', {}, h('label', { for: `f-${f.key}` }, f.name), input)));
      }
    }
  }
  check();
  return [...big, dials, ticks];
}

export const savedModes = (): Mode[] => progress.custom.modes;
export const modeSample = (m: Mode) => sampleOf(m.kind, m.setup);

/** Set anything up, try it, keep it. A saved one starts right away. */
export function custom(kind: Kind, id?: string): View {
  const holder = h('div');
  let leave = () => {};
  const mode = savedModes().find((m) => m.id === id && m.kind === kind);
  const setup = readSetup(kind, mode?.setup ?? progress.custom.last[kind]);

  function run() {
    leave();
    const r = start(kind, setup, form, run);
    leave = () => r.leave?.();
    holder.replaceChildren(r.el);
  }

  function form() {
    leave();
    leave = () => {};
    const bad = h('p', { class: 'bad', role: 'alert' });
    const me = kind === 'contest' ? station() : undefined;
    const name = h('input', { id: 'mode-name', type: 'text', autocomplete: 'off', maxlength: 24, placeholder: 'Morning warmup' });
    name.value = mode?.name ?? '';
    const ready = () => {
      bad.textContent = trouble(kind, setup);
      return !bad.textContent && (me?.save() ?? true);
    };
    const remember = () => {
      progress.custom.last = { ...progress.custom.last, [kind]: structuredClone(setup) };
    };
    function save() {
      if (!ready()) return;
      const text = name.value.trim();
      if (!text) {
        bad.textContent = 'Give it a name to save it.';
        return name.focus();
      }
      const modes = progress.custom.modes;
      const old = modes.find((m) => m.kind === kind && (m.id === mode?.id || m.name === text));
      const entry = { id: old?.id ?? Date.now().toString(36), name: text, kind, setup: structuredClone(setup) } as Mode;
      if (old) modes[modes.indexOf(old)] = entry;
      else modes.push(entry);
      remember();
      saveProgress();
      location.hash = '#/play';
    }
    const el = h('form', { class: 'page setup custom' },
      h('header', {}, iconButton('close', 'Leave', go('#/play')), h('h1', {}, mode?.name ?? TITLES[kind])),
      me?.el ?? '',
      ...fields(kind, setup),
      h('div', { class: 'keep' }, h('div', {}, h('label', { for: 'mode-name' }, 'Save it as'), name), button('Save', save, '', 'check'),
        mode && button('Delete', () => {
          progress.custom.modes = progress.custom.modes.filter((m) => m !== mode && m.id !== mode.id);
          saveProgress();
          location.hash = '#/play';
        }, '', 'close')),
      h('div', { class: 'start' }, bad, h('button', { type: 'submit', class: 'primary big' }, icon('play'), 'Start')));
    el.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!ready()) return;
      if (!mode) {
        remember();
        saveProgress();
      }
      run();
    });
    holder.replaceChildren(el);
    window.scrollTo(0, 0);
  }

  if (mode && !trouble(kind, setup)) run();
  else form();
  return { title: mode?.name ?? TITLES[kind], full: true, el: holder, leave: () => leave() };
}
