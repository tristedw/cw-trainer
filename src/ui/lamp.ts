import { player, settings } from '../app';
import type { Schedule } from '../core/timing';

// A small light in the corner, never the whole screen. Fast morse flickers
// quicker than is safe to put in front of someone at full size.
const lamp = document.createElement('div');
lamp.className = 'lamp';
lamp.setAttribute('aria-hidden', 'true');

const canBuzz = 'vibrate' in navigator;

/** Shows or buzzes the tone for anyone who wants more than the sound. */
export function follow(message: Schedule): void {
  if (settings.buzz && canBuzz) {
    // the pattern is on, off, on, off in milliseconds. the first off covers the lead in
    const pattern = [0, 150];
    message.marks.forEach(({ start, end }, i) => {
      const next = message.marks[i + 1];
      pattern.push((end - start) * 1000);
      if (next) pattern.push((next.start - end) * 1000);
    });
    navigator.vibrate(pattern.map(Math.round));
  }
  if (!settings.lamp) return void lamp.remove();
  if (!lamp.isConnected) document.body.append(lamp);
  const frame = () => {
    const t = player.position;
    lamp.classList.toggle('on', player.playing && message.marks.some((m) => m.start <= t && t < m.end));
    if (player.playing) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

export function unfollow(): void {
  lamp.classList.remove('on');
  if (settings.buzz && canBuzz) navigator.vibrate(0);
}
