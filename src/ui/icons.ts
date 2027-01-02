// drawn on a 24 grid, one stroke weight
const PATHS = {
  learn: 'M4 19V5h6l2 2 2-2h6v14h-6l-2 2-2-2z M12 7v13',
  play: 'M7 4.5v15l12-7.5z',
  stats: 'M5 20v-7 M12 20V4 M19 20v-11',
  settings: 'M4 7h9 M17 7h3 M4 17h3 M11 17h9 M15 4.5v5 M9 14.5v5',
  close: 'M5 5l14 14 M19 5L5 19',
  sound: 'M4 9.5v5h4l5 4v-13l-5 4z M16.5 9a4.5 4.5 0 0 1 0 6 M19 6.5a8 8 0 0 1 0 11',
  again: 'M19.5 12a7.5 7.5 0 1 1-2.4-5.5 M19.5 3.5v4.2h-4.2',
  hint: 'M9 17.5h6 M10 21h4 M8.6 14.5a6 6 0 1 1 6.8 0V17H8.6z',
  back: 'M9 5h11v14H9l-6-7z M12 9.5l5 5 M17 9.5l-5 5',
  check: 'M4.5 12.5l5 5 10-11',
  key: 'M3 19h18 M6 19v-3 M5 12.5l13-3 M18 9.5v6.5 M15.5 7.5h5',
  ear: 'M7 9.5a5.5 5.5 0 1 1 9.5 3.7c-1.4 1.5-2 2.3-2 4a3 3 0 0 1-5.6 1.4 M10 10a2.4 2.4 0 1 1 3.6 2c-1 .6-1.5 1.2-1.5 2.2',
  captions: 'M3 5.5h18v13H3z M10.5 10.3a2 2 0 1 0 0 3.4 M17 10.3a2 2 0 1 0 0 3.4',
  streak: 'M12 3c.5 4 5.5 5.5 5.5 11a5.5 5.5 0 0 1-11 0c0-2 1-3.5 2-4.5.3 1.5 1 2 1.7 2.2C10 9 10.5 5.5 12 3z',
  next: 'M5 12h13 M13 6l6 6-6 6',
  me: 'M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8z M4.5 20a7.5 7.5 0 0 1 15 0',
  stop: 'M6 6h12v12H6z',
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName): SVGElement {
  const box = document.createElement('div');
  box.innerHTML = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[name]}"/></svg>`;
  return box.firstElementChild as SVGElement;
}
