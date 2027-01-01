import { applySettings, compose, hush, progress, replaceProgress, saveSettings, saving, say, settings } from '../app';
import { fx } from '../audio/fx';
import { dayKey, empty, parseProgress } from '../core/progress';
import { LIMITS, type Theme } from '../settings';
import { button, h, label, slider, volumeDial, type View } from './dom';
import { icon } from './icons';
import { keypad } from './keypad';
import { lcd } from './lcd';

/** Every sound setting plays itself when you let go of it. */
export function settingsPage(): View {
  const saved = () => (saveSettings(), applySettings());
  const demo = () => void say(compose('CQ', settings));
  const holder = h('div');
  const screen = lcd();
  let pad: ReturnType<typeof keypad> | undefined;
  let read = '';
  const showPad = () => {
    pad?.close();
    pad = keypad({ live: screen.keyed, onChar: (c) => {
      read = (read + (c.text === '*' ? '?' : label(c.text))).slice(-6);
      screen.show(read, { codes: false });
    } });
    holder.replaceChildren(pad.el);
  };
  showPad();

  const choices = <T extends string>(legend: string, name: string, options: [T, string, Node][], is: T, set: (v: T) => void) => h('fieldset', { class: name }, h('legend', { class: 'sr-only' }, legend), ...options.map(([value, text, face]) => {
    const box = h('input', { type: 'radio', name, value, onchange: () => set(value) });
    box.checked = value === is;
    return h('label', {}, box, face, h('small', {}, text));
  }));
  const swatch = (theme: string) => h('span', { class: 'swatch', 'data-look': theme }, h('i'), h('b'), h('b'));
  const tick = (key: 'lamp' | 'buzz' | 'fx', name: string, then: () => void) => {
    const box = h('input', { type: 'checkbox', onchange: () => ((settings[key] = box.checked), saved(), box.checked && then()) });
    box.checked = settings[key];
    return h('label', { class: 'tick' }, box, name);
  };

  const pitch = slider('Pitch', settings.pitch, LIMITS.pitch, 'Hz', (v) => ((settings.pitch = v), saveSettings()), 10, () => (demo(), showPad()));
  const speeds = h('div', { class: 'dials' });
  const paintSpeeds = () => speeds.replaceChildren(
    volumeDial(demo), pitch,
    slider('Letter speed', settings.charWpm, LIMITS.charWpm, 'wpm', (v) => ((settings.charWpm = v), (settings.overallWpm = Math.min(v, settings.overallWpm)), saveSettings()), 1, () => (paintSpeeds(), demo())),
    slider('Practice speed', settings.overallWpm, LIMITS.overallWpm, 'wpm', (v) => ((settings.overallWpm = v), (settings.charWpm = Math.max(v, settings.charWpm)), saveSettings()), 1, () => (paintSpeeds(), demo())));
  paintSpeeds();

  // ---- backup
  const said = h('p', { role: 'status' }, saving ? '' : 'This browser is not letting the page save. Export your progress before you close the tab.');
  let asked = '';
  // pressing twice is the confirmation
  const sure = (what: string, warning: string) => {
    if (asked === what) return (asked = ''), true;
    asked = what;
    said.textContent = warning;
    return false;
  };
  const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: async () => {
    const picked = file.files?.[0];
    if (!picked) return;
    const next = parseProgress(await picked.text());
    file.value = '';
    if (!next) return void (said.textContent = "That file isn't CW Trainer progress. Nothing was changed.");
    if (!sure('import', 'This replaces what is here. Pick the file again to go ahead.')) return;
    replaceProgress(next);
    said.textContent = 'Progress loaded.';
  } });
  const save = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(progress)], { type: 'application/json' }));
    h('a', { href: url, download: `cw-trainer-${dayKey(new Date())}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    said.textContent = 'Exported.';
  };

  return {
    title: 'Settings',
    leave: () => (pad?.close(), hush()),
    el: h('div', { class: 'page settings' },
      h('h1', { class: 'sr-only' }, 'Settings'),
      h('section', { class: 'stage' }, h('h2', {}, icon('sound'), 'Sound'), speeds,
        h('div', { class: 'ticks' }, tick('fx', 'Game sounds', () => fx('right')), tick('lamp', 'Flash a light', demo), tick('buzz', 'Vibrate (Android)', demo))),
      h('section', { class: 'stage' }, h('h2', {}, icon('key'), 'Key'),
        choices('Kind of key', 'pads', [['straight', 'Tap key', h('span', { class: 'pad1' }, h('i'))], ['paddle', 'Paddles', h('span', { class: 'pad1' }, h('i'), h('i'))]], settings.key, (v) => ((settings.key = v), saveSettings(), showPad())),
        h('div', { class: 'dials' }, slider('Sending speed', settings.sendWpm, LIMITS.sendWpm, 'wpm', (v) => ((settings.sendWpm = v), saveSettings()), 1, showPad), slider('Key volume', settings.keyVolume, LIMITS.keyVolume, '%', (v) => ((settings.keyVolume = v), saveSettings()), 5, showPad)),
        h('div', { class: 'tryit' }, screen.el, holder)),
      h('section', { class: 'stage' }, h('h2', {}, icon('settings'), 'Look and pace'),
        choices<Theme>('Colours', 'looks', [['auto', 'Auto', swatch('auto')], ['light', 'Light', swatch('light')], ['dark', 'Dark', swatch('dark')], ['contrast', 'High contrast', swatch('contrast')]], settings.theme, (v) => ((settings.theme = v), saved())),
        h('div', { class: 'dials' },
          slider('Text size', settings.textSize, LIMITS.textSize, '%', (v) => ((settings.textSize = v), saved()), 5),
          slider('Extra time between questions', settings.gap, LIMITS.gap, 's', (v) => ((settings.gap = v), saved()), 0.5),
          slider('Daily goal', settings.goal, LIMITS.goal, 'XP', (v) => ((settings.goal = v), saved()), 50))),
      h('section', { class: 'stage' }, h('h2', {}, icon('stats'), 'Your progress'),
        h('p', {}, 'Saved in this browser only.'),
        h('div', { class: 'row' }, button('Export', save), button('Import', () => file.click()), button('Erase', () => {
          if (!sure('erase', 'This wipes every lesson and score. Press Erase again to go ahead.')) return;
          replaceProgress(empty());
          said.textContent = 'Progress erased.';
        }), file), said),
      h('footer', {}, 'Made by ', h('a', { href: 'https://www.qrz.com/db/VE7TXK' }, 'VE7TXK'), '. ', h('a', { href: 'https://github.com/tristedw/cw-trainer' }, 'Source on GitHub'), '.')),
  };
}
