import { settings } from '../app';
import { audio, speaker } from './context';

let hiss: AudioBuffer | undefined;

/** Right and wrong, made of noise and thumps so they never sound like a dit. */
export function fx(kind: 'right' | 'wrong' | 'win'): void {
  if (!settings.fx) return;
  const ctx = audio();
  if (!hiss) {
    hiss = ctx.createBuffer(1, ctx.sampleRate / 4, ctx.sampleRate);
    const data = hiss.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const hit = (at: number, hz: number, length: number, level: number) => {
    const t = ctx.currentTime + at;
    const noise = new AudioBufferSourceNode(ctx, { buffer: hiss });
    const filter = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: hz, Q: 1.2 });
    const gain = new GainNode(ctx, { gain: 0 });
    gain.gain.setValueAtTime(level, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    noise.connect(filter).connect(gain).connect(speaker());
    noise.start(t, 0, length);
  };
  if (kind === 'right') hit(0, 3200, 0.05, 0.35);
  if (kind === 'wrong') hit(0, 130, 0.22, 2.2);
  if (kind === 'win') [0, 0.09, 0.18, 0.36].forEach((at, i) => hit(at, 1800 + i * 900, i === 3 ? 0.25 : 0.06, 0.45));
}
