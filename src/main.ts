import '@fontsource/poppins/latin-400.css';
import '@fontsource/poppins/latin-500.css';
import '@fontsource/poppins/latin-600.css';
import './style.css';
import { applySettings } from './app';
import type { View } from './ui/dom';
import { arcade } from './ui/arcade';
import { check, contest, course, lesson, practice, practiceRun, progressPage, settingsPage } from './ui/pages';

const main = document.querySelector('main')!;
const links = [...document.querySelectorAll<HTMLAnchorElement>('nav div a')];
let current: View | undefined;

function open(hash: string): View {
  const [page = '', id = '', step = ''] = hash.replace(/^#\/?/, '').split('/');
  switch (page) {
    case 'lesson': return lesson(id, step ? Number(step) - 1 : undefined) ?? course();
    case 'check': return check();
    case 'practice': return (id && practiceRun(id)) || practice();
    case 'arcade': return arcade(id);
    case 'contest': return contest();
    case 'progress': return progressPage();
    case 'settings': return settingsPage();
    default: return course();
  }
}

function show(): void {
  current?.leave?.();
  current = open(location.hash);
  main.replaceChildren(current.el);
  document.title = `${current.title} | CW Trainer`;
  const page = location.hash.split('/')[1] ?? '';
  const tab = page === 'lesson' || page === 'check' ? '' : page;
  links.forEach((a) => (a.hash.replace(/^#\/?/, '') === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  current.el.querySelector('[aria-current="step"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  window.scrollTo(0, 0);
}

applySettings();
window.addEventListener('hashchange', show);
show();

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
