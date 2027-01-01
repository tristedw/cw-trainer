import { progress, saveProgress } from '../app';
import { fx } from '../audio/fx';
import { collect, earn, points, rank } from '../core/game';
import { dayKey } from '../core/progress';
import { settings } from '../app';
import { h } from './dom';

export interface Scorer {
  el: HTMLElement;
  /** Count an answer. Returns the XP it was worth. */
  add: (right: boolean, how?: { seconds?: number; helped?: boolean }) => number;
  /** XP that isn't for one answer */
  bonus: (xp: number) => void;
  /** What to show for it at the end */
  wrapUp: () => HTMLElement;
}

export function scorer(): Scorer {
  const before = progress.xp;
  const goalBefore = progress.xpDays[dayKey(new Date())] ?? 0;
  let combo = 0;
  let total = 0;
  const run = h('span', { class: 'combo', hidden: true });
  const xp = h('span', {}, '0 XP');
  const el = h('p', { class: 'hud' }, run, xp);

  function bonus(amount: number) {
    total += amount;
    earn(progress, amount, new Date());
    saveProgress();
    xp.textContent = `${total} XP`;
  }

  return {
    el,
    bonus,
    add(right, { seconds, helped = false } = {}) {
      fx(right ? 'right' : 'wrong');
      combo = right ? (helped ? combo : combo + 1) : 0;
      progress.combo = Math.max(progress.combo, combo);
      const worth = right ? points(combo, seconds, helped) : 0;
      bonus(worth);
      run.textContent = `${combo} in a row`;
      run.hidden = combo < 3;
      return worth;
    },
    wrapUp() {
      const now = new Date();
      const badges = collect(progress, now);
      saveProgress();
      const r = rank(progress.xp);
      const today = progress.xpDays[dayKey(now)] ?? 0;
      const news = [
        rank(before).name !== r.name && ['New rank', r.name],
        goalBefore < settings.goal && today >= settings.goal && ['Daily goal', `${settings.goal} XP done`],
        ...badges.map((b) => ['New badge', b.name]),
      ].filter((n): n is string[] => !!n);
      return h('div', { class: 'wrap' },
        h('p', { class: 'xp' }, `+${total} XP`, h('small', {}, r.next ? ` ${r.left} more to ${r.next}` : '')),
        ...news.map(([what, name]) => h('p', { class: 'news' }, h('span', {}, what), h('b', {}, name))));
    },
  };
}

export function starRow(n: number, of = 3): HTMLElement {
  const row = h('span', { class: 'stars', role: 'img', 'aria-label': `${n} of ${of} stars` });
  for (let i = 0; i < of; i++) {
    row.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 20 20" class="${i < n ? 'on' : ''}"><path d="M10 1.8l2.5 5.3 5.8.7-4.3 4 1.1 5.7L10 14.7l-5.1 2.8L6 11.8l-4.3-4 5.8-.7z"/></svg>`);
  }
  return row;
}
