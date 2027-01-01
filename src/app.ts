import { Player } from './audio/player';
import { encode } from './core/morse';
import { dayKey, empty, parseProgress, type Progress } from './core/progress';
import { schedule, timing, type Schedule, type Speed } from './core/timing';
import { parseSettings } from './settings';
import { follow, unfollow } from './ui/lamp';
import { setVolume } from './audio/context';

const SETTINGS = 'cw-trainer:settings';
const PROGRESS = 'cw-trainer:progress';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage is blocked
  }
}

/** False when nothing can be saved, so the page can say so. */
export let saving = true;

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    saving = true;
  } catch {
    saving = false; // blocked or full, it lasts until the tab closes
  }
}

export const settings = parseSettings(read(SETTINGS));
export const saveSettings = () => write(SETTINGS, settings);

/** Puts the look and volume settings into effect. */
export function applySettings(): void {
  const root = document.documentElement;
  root.style.fontSize = `${settings.textSize}%`;
  root.dataset.theme = settings.theme;
  setVolume(settings.volume);
}

export let progress: Progress = parseProgress(read(PROGRESS)) ?? empty();
export const saveProgress = () => write(PROGRESS, progress);
export function replaceProgress(next: Progress): void {
  progress = next;
  saveProgress();
}

// another tab saved something newer, don't write over it
window.addEventListener('storage', (e) => {
  if (e.key === PROGRESS) progress = parseProgress(e.newValue) ?? empty();
});

let lastActive = 0;
/** Counts practice time. Long gaps between answers don't count as practice. */
export function practiced(): void {
  const now = Date.now();
  const seconds = Math.min((now - lastActive) / 1000, 30);
  lastActive = now;
  const day = dayKey(new Date());
  progress.days[day] = Math.round((progress.days[day] ?? 0) + (seconds < 30 ? seconds : 2));
  saveProgress();
}

export const player = new Player();

export const compose = (text: string, speed: Speed): Schedule => schedule(encode(text).words, timing(speed));

/** Plays a message and resolves when it ends. False if something cut it off. */
export function say(message: Schedule): Promise<boolean> {
  return new Promise((done) => {
    cutOff?.();
    cutOff = () => done(false);
    void player.play(message, settings.pitch, () => done(true)).then(() => player.playing && follow(message));
  });
}
let cutOff: (() => void) | undefined;

export function hush(): void {
  player.stop();
  unfollow();
  cutOff?.();
}
