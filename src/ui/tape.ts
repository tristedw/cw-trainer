import type { Schedule } from '../core/timing';

const PX_PER_SECOND = 120;
const PAD = 28;

/**
 * Draws keying the way an undulator did: one ink line that steps up while the
 * key is down. With a position it only inks what has been sent so far, so the
 * tape never gives away the next letter.
 */
export function drawTape(canvas: HTMLCanvasElement, message: Schedule, position?: number): void {
  const ctx = canvas.getContext('2d')!;
  const ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const w = Math.round(width * ratio);
  const h = Math.round(height * ratio);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const style = getComputedStyle(canvas);
  const sent = position ?? Infinity;
  const pen = width * 0.7;
  const scroll = position === undefined ? 0 : Math.max(0, PAD + position * PX_PER_SECOND - pen);
  const x = (t: number) => PAD + t * PX_PER_SECOND - scroll;
  const low = height * 0.56;
  const high = height * 0.24;

  ctx.strokeStyle = style.color;
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(0, low);
  for (const { start, end } of message.marks) {
    if (start > sent) break;
    ctx.lineTo(x(start), low);
    ctx.lineTo(x(start), high);
    ctx.lineTo(x(Math.min(end, sent)), high);
    if (end <= sent) ctx.lineTo(x(end), low);
  }
  const keyDown = message.marks.some((m) => m.start <= sent && sent < m.end);
  const tip = position === undefined ? width : x(position);
  ctx.lineTo(tip, keyDown ? high : low);
  ctx.stroke();

  ctx.fillStyle = style.color;
  ctx.font = `500 17px ${style.fontFamily}`;
  ctx.textAlign = 'center';
  for (const { text, start, end } of message.symbols) {
    if (end > sent) break;
    ctx.fillText(text, x((start + end) / 2), height * 0.84);
  }

  if (position !== undefined) {
    ctx.fillStyle = style.getPropertyValue('--pen');
    ctx.beginPath();
    ctx.arc(tip, keyDown ? high : low, 5, 0, Math.PI * 2);
    ctx.fill();
  }
}
