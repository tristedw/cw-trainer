import '@fontsource/poppins/latin-400.css';
import '@fontsource/poppins/latin-500.css';
import '@fontsource/poppins/latin-600.css';
import './style.css';
import { applySettings } from './app';
import { isKind } from './core/custom';
import { contest } from './ui/contest';
import { custom } from './ui/custom';
import { h, type View } from './ui/dom';
import { icon, type IconName } from './ui/icons';
import { check, course, lesson } from './ui/learn';
import { arcade, play, practice } from './ui/play';
import { settingsPage } from './ui/settings';
import { stats } from './ui/stats';

const main = document.querySelector('main')!;
const MENU: [page: string, name: string, icon: IconName][] = [['', 'Learn', 'learn'], ['play', 'Play', 'play'], ['stats', 'Stats', 'stats'], ['settings', 'Settings', 'settings']];
const links = MENU.map(([page, name, pic]) => h('a', { href: `#/${page}` }, icon(pic), name));
document.querySelector('nav')!.append(...links);
let current: View | undefined;

function open(hash: string): View {
  const [page = '', id = '', step = ''] = hash.replace(/^#\/?/, '').split('/');
  switch (page) {
    case 'lesson': return lesson(id, step ? Number(step) - 1 : undefined) ?? course();
    case 'check': return check();
    case 'play': return play();
    case 'practice': return practice(id);
    case 'arcade': return arcade(id);
    case 'contest': return contest();
    case 'custom': return isKind(id) ? custom(id, step) : play();
    case 'stats': return stats();
    case 'settings': return settingsPage();
    default: return course();
  }
}

function show(): void {
  current?.leave?.();
  current = open(location.hash);
  main.replaceChildren(current.el);
  document.title = `${current.title} | CW Trainer`;
  document.body.classList.toggle('full', !!current.full);
  const page = location.hash.split('/')[1] ?? '';
  links.forEach((a, i) => (MENU[i][0] === page ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  window.scrollTo(0, 0);
}

applySettings();
window.addEventListener('hashchange', show);
show();

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
