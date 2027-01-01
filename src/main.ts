import '@fontsource/poppins/latin-400.css';
import '@fontsource/poppins/latin-500.css';
import '@fontsource/poppins/latin-600.css';
import './style.css';
import { Player } from './audio/player';
import { encode } from './core/morse';
import { schedule, timing } from './core/timing';
import { LIMITS, parseSettings } from './settings';
import { drawTape } from './ui/tape';

const KEY = 'cw-trainer:settings';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const text = $<HTMLInputElement>('text');
const play = $<HTMLButtonElement>('play');
const tape = $<HTMLCanvasElement>('tape');
const note = $('note');
const sliders = {
  charWpm: $<HTMLInputElement>('charWpm'),
  overallWpm: $<HTMLInputElement>('overallWpm'),
  pitch: $<HTMLInputElement>('pitch'),
};
const names = Object.keys(sliders) as (keyof typeof sliders)[];

function load(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null; // storage is blocked
  }
}

function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // storage is blocked or full, settings last until the tab closes
  }
}

const settings = parseSettings(load());
const player = new Player();
let message = build();

function build() {
  const { words, skipped } = encode(settings.text);
  const built = schedule(words, timing(settings));
  note.textContent = !built.marks.length
    ? 'Type some letters or numbers to hear them.'
    : skipped.length
      ? `No morse code for ${skipped.join(' ')}, so it gets skipped.`
      : '';
  play.disabled = !built.marks.length;
  return built;
}

function show(): void {
  for (const name of names) {
    sliders[name].value = String(settings[name]);
    $(`${name}Out`).textContent = `${settings[name]} ${name === 'pitch' ? 'Hz' : 'wpm'}`;
  }
}

function idle(): void {
  play.textContent = 'Play';
  drawTape(tape, message);
}

function change(): void {
  player.stop();
  message = build();
  save();
  show();
  idle();
}

function frame(): void {
  if (!player.playing) return;
  drawTape(tape, message, Math.max(0, player.position));
  requestAnimationFrame(frame);
}

async function toggle(): Promise<void> {
  if (player.playing) {
    player.stop();
    idle();
    return;
  }
  play.textContent = 'Stop';
  await player.play(message, settings.pitch, idle);
  frame();
}

text.value = settings.text;
text.addEventListener('input', () => {
  settings.text = text.value;
  change();
});

for (const name of names) {
  const [min, max] = LIMITS[name];
  sliders[name].min = String(min);
  sliders[name].max = String(max);
  sliders[name].addEventListener('input', () => {
    settings[name] = Number(sliders[name].value);
    // overall speed can't be faster than the letters
    if (name === 'charWpm') settings.overallWpm = Math.min(settings.overallWpm, settings.charWpm);
    if (name === 'overallWpm') settings.charWpm = Math.max(settings.charWpm, settings.overallWpm);
    change();
  });
}

$('form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!play.disabled) void toggle();
});

new ResizeObserver(() => {
  if (!player.playing) drawTape(tape, message);
}).observe(tape);

show();
void document.fonts.load('500 17px Poppins').then(() => {
  if (!player.playing) idle();
});
