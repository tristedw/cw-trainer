import { progress, saveProgress, settings } from '../app';
import { fx } from '../audio/fx';
import { collect, earn, points, rank } from '../core/game';
import { dayKey } from '../core/progress';
import { h } from './dom';
import { icon } from './icons';

export interface Scorer {
  el: HTMLElement;
  /** XP so far */
  total: () => number;
  /** Count an answer. Returns the XP it was worth. */
  add: (right: boolean, how?: { seconds?: number; helped?: boolean }) => number;
  /** XP that isn't for one answer */
  bonus: (xp: number) => void;
  /** Ranks, goals and badges earned on the way */
  wrapUp: () => HTMLElement;
}

export const news = (what: string, name: string) => h('li', {}, h('span', {}, what), h('b', {}, name));

export function scorer(): Scorer {
  const before = progress.xp;
  const goalBefore = progress.xpDays[dayKey(new Date())] ?? 0;
  let combo = 0;
  let total = 0;
  const run = h('span', { class: 'combo', hidden: true });
  const xp = h('span', { class: 'xp' }, '0 XP');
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
    total: () => total,
    add(right, { seconds, helped = false } = {}) {
      fx(right ? 'right' : 'wrong');
      combo = right ? (helped ? combo : combo + 1) : 0;
      progress.combo = Math.max(progress.combo, combo);
      const worth = right ? points(combo, seconds, helped) : 0;
      bonus(worth);
      run.replaceChildren(icon('streak'), String(combo));
      run.title = `${combo} in a row`;
      run.hidden = combo < 3;
      return worth;
    },
    wrapUp() {
      const now = new Date();
      const badges = collect(progress, now);
      saveProgress();
      const r = rank(progress.xp);
      const today = progress.xpDays[dayKey(now)] ?? 0;
      const list = h('ul', { class: 'news' });
      if (rank(before).name !== r.name) list.append(news('New rank', r.name));
      if (goalBefore < settings.goal && today >= settings.goal) list.append(news('Daily goal', `${settings.goal} XP`));
      badges.forEach((b) => list.append(news('New badge', b.name)));
      return list;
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
