import { player, say } from '../app';
import { encode } from '../core/morse';
import type { Schedule } from '../core/timing';
import { h, label } from './dom';

export type Tone = '' | 'good' | 'bad';

const segment = (element: string) => h('i', { class: element === '.' ? 'dit' : 'dah' });
const units = (code: string) => [...code].reduce((n, e) => n + (e === '.' ? 1 : 3) + 1, -1);

/**
 * The display. Everything that can be shown instead of said goes here: the
 * letter, its dits and dahs lighting up as they sound, and what you keyed.
 */
export function lcd() {
  const glyphs = h('div', { class: 'glyphs' });
  const wave = h('div', { class: 'wave' }, ...Array.from({ length: 9 }, () => h('i')));
  const mine = h('div', { class: 'mine' });
  const corner = h('div', { class: 'corner' });
  const note = h('p', { class: 'note' });
  const el = h('div', { class: 'lcd', 'aria-hidden': 'true' }, corner, wave, glyphs, mine, note);
  let segments: HTMLElement[] = [];
  let run = 0;

  const size = (n: number) => el.style.setProperty('--n', String(Math.max(n, 1)));
  function reset(tone: Tone = '') {
    run++;
    segments = [];
    el.dataset.tone = tone;
    el.classList.remove('asking', 'hearing');
    note.textContent = '';
    glyphs.replaceChildren();
    mine.replaceChildren();
  }

  return {
    el,
    corner,
    clear: () => reset(),

    /** Text with its code under each letter. */
    show(text: string, { tone = '', codes = true, hide = false, slips = [] }: { tone?: Tone; codes?: boolean; hide?: boolean; slips?: number[] } = {}) {
      reset(tone);
      const { words } = encode(text);
      const long = words.flat().length > 12;
      let n = 0;
      let at = 0;
      words.forEach((word, w) => {
        if (w) n += 0.5;
        glyphs.append(h('span', { class: 'word' }, ...word.map((s) => {
          const code = h('span', { class: 'code' }, ...(codes && !long ? [...s.code].map(segment) : []));
          segments.push(...(code.children as unknown as HTMLElement[]));
          n += Math.max(0.78, codes && !long ? units(s.code) * 0.09 : 0) + 0.22;
          return h('span', { class: `col${slips.includes(at++) ? ' slip' : ''}`, 'data-code': s.code }, h('b', {}, hide ? '?' : label(s.text)), code);
        })));
      });
      // an answer is all lit, a question lights up as it plays
      if (tone) segments.forEach((s) => s.classList.add('done'));
      size(long ? Math.min(n, 13) : n);
    },

    /** Something is about to play and we are not saying what. */
    ask() {
      reset();
      el.classList.add('asking');
    },

    /** Letters as they get typed. Given the word lengths, the empty spots show too. */
    typed(text: string, shape: number[] = [text.length + 1]) {
      let i = 0;
      glyphs.replaceChildren(...shape.map((length) => h('span', { class: 'word' }, ...Array.from({ length }, () => {
        const at = i++;
        return h('span', { class: `col slot${at === text.length ? ' next' : ''}` }, h('b', {}, text[at] ?? ''));
      }))));
      size(i > 12 ? 12 : Math.max(i + shape.length / 2, 4));
    },

    /** Plays a message and lights up whatever code is showing along with it. */
    async play(message: Schedule): Promise<boolean> {
      const id = ++run;
      const lit = segments;
      lit.forEach((s) => (s.className = s.className.replace(/ (on|done)/g, '')));
      el.classList.add('hearing');
      const frame = () => {
        if (id !== run) return;
        const t = player.playing ? player.position : -1;
        lit.forEach((s, i) => {
          const m = message.marks[i];
          if (!m) return;
          s.classList.toggle('on', t >= m.start && t < m.end);
          s.classList.toggle('done', t >= m.end);
        });
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
      const ended = await say(message);
      if (id === run) {
        run++;
        lit.forEach((s) => (s.classList.remove('on'), s.classList.add('done')));
        el.classList.remove('hearing');
      }
      return ended;
    },

    /** What is being keyed right now, drawn to the same scale as the code above it. */
    keyed(code: string) {
      mine.replaceChildren(...[...code].map(segment));
    },

    /** Puts the code under one letter that went up without it. */
    reveal(i: number) {
      const { dataset: { code = '' }, lastElementChild: under } = glyphs.querySelectorAll<HTMLElement>('.col')[i];
      under!.replaceChildren(...[...code].map(segment));
    },

    mark(i: number, as: 'sent' | 'slip' | 'next') {
      const cols = [...glyphs.querySelectorAll('.col')];
      if (as === 'next') cols.forEach((c, n) => c.classList.toggle('next', n === i));
      else {
        cols[i]?.classList.remove('sent', 'slip');
        cols[i]?.classList.add(as);
      }
    },
    tone(t: Tone) {
      el.dataset.tone = t;
    },
    note(text: string) {
      note.textContent = text;
    },
    put(...nodes: Node[]) {
      reset();
      size(4);
      glyphs.append(...nodes);
    },
  };
}
export type Lcd = ReturnType<typeof lcd>;
