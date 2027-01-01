import { compose, hush, progress, say, settings } from '../app';
import { ALL_COUNTRIES } from '../core/content';
import { ALL_CHARS } from '../core/course';
import { BADGES, rank } from '../core/game';
import { encode } from '../core/morse';
import { dayKey, streak, strength } from '../core/progress';
import { h, label, marks, type View } from './dom';
import { icon } from './icons';

/** Everything as pictures: days, letters filling up, badges. */
export function stats(): View {
  const now = new Date();
  const r = rank(progress.xp);
  const run = streak(progress, now);
  const days = Array.from({ length: 28 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 27 + i, 12);
    const xp = progress.xpDays[dayKey(d)] ?? 0;
    return h('li', { style: `--part:${Math.min(1, xp / settings.goal)}`, class: xp >= settings.goal ? 'full' : false, title: `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${xp} XP` }, h('span', { class: 'sr-only' }, `${dayKey(d)}, ${xp} XP`));
  });
  const letter = (c: string) => {
    const s = progress.chars[c];
    const ear = strength(s?.heard);
    const key = strength(s?.sent);
    return h('button', { type: 'button', class: `stat${s ? '' : ' new'}`, 'aria-label': `${label(c)}, ${Math.round(ear * 100)}% by ear, ${Math.round(key * 100)}% by key. Press to hear it.`, onclick: () => void say(compose(c, { charWpm: settings.charWpm, overallWpm: settings.charWpm })) },
      h('b', {}, label(c)), marks(encode(c).words[0][0].code), h('i', { class: 'ear', style: `--part:${ear}` }), h('i', { class: 'hand', style: `--part:${key}` }));
  };
  const countries = ALL_COUNTRIES.filter((c) => progress.countries[c]);
  const runs = progress.contests.slice(-8).reverse();
  const most = Math.max(1, ...runs.map((c) => c.qsos));
  return {
    title: 'Stats', leave: hush,
    el: h('div', { class: 'page' },
      h('h1', { class: 'sr-only' }, 'Stats'),
      h('section', { class: 'lcd rank' },
        h('div', {}, h('b', {}, r.name), h('span', {}, `${progress.xp} XP`)),
        h('i', { class: 'meter', style: `--part:${r.part}` }),
        h('div', {}, h('span', {}, icon('streak'), ` ${run} ${run === 1 ? 'day' : 'days'}`), h('span', {}, r.next ? `${r.left} to ${r.next}` : '')),
        h('ol', { class: 'days' }, ...days)),
      h('section', { class: 'stage' }, h('h2', {}, 'Letters', h('span', { class: 'legend' }, icon('ear'), h('i', { class: 'ear' }), icon('key'), h('i', { class: 'hand' }))),
        h('div', { class: 'stats' }, ...ALL_CHARS.map(letter))),
      h('section', { class: 'stage' }, h('h2', {}, 'Badges', h('small', {}, `${Object.keys(progress.badges).length} / ${BADGES.length}`)),
        h('ul', { class: 'badges' }, ...[...BADGES].sort((a, b) => Number(!!progress.badges[b.id]) - Number(!!progress.badges[a.id])).map((b) => h('li', { class: progress.badges[b.id] ? 'got' : false }, icon(progress.badges[b.id] ? 'check' : 'next'), h('div', {}, h('b', {}, b.name), h('small', {}, b.how)))))),
      countries.length ? h('section', { class: 'stage' }, h('h2', {}, 'Countries', h('small', {}, `${countries.length} / ${ALL_COUNTRIES.length}`)),
        h('ul', { class: 'countries' }, ...countries.map((c) => h('li', {}, h('b', {}, progress.countries[c]), h('small', {}, c))))) : '',
      runs.length ? h('section', { class: 'stage' }, h('h2', {}, 'Contests'),
        h('ol', { class: 'runs' }, ...runs.map((c) => h('li', {}, h('small', {}, new Date(c.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })), h('i', { style: `--part:${c.qsos / most}` }), h('b', {}, String(c.qsos)), h('small', {}, `${c.wpm} wpm`))))) : ''),
  };
}
