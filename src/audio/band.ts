import type { ContestSetup, Transmission } from '../core/contest';
import { encode } from '../core/morse';
import { schedule, timing } from '../core/timing';
import { audio, speaker } from './context';
import { EDGE, fall, rise } from './player';

export type Conditions = Pick<ContestSetup, 'noise' | 'qrn' | 'qsb' | 'flutter' | 'filter'>;

/** Everything a receiver would hear: callers, noise, static and fading. */
export class Band {
  private out: GainNode;
  private noise?: AudioBufferSourceNode;
  private crackle = 0;
  private live = new Set<OscillatorNode>();

  constructor(private setup: Conditions, private pitch: number) {
    const ctx = audio();
    // keeps a loud pileup from clipping
    const limiter = new DynamicsCompressorNode(ctx, { threshold: -12, ratio: 8, attack: 0.002, release: 0.1 });
    this.out = new GainNode(ctx, { gain: 1 });
    this.out.connect(limiter).connect(speaker());
  }

  private get width() {
    return this.setup.filter ?? 500;
  }

  start(): void {
    const ctx = audio();
    void ctx.resume();
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noise = new AudioBufferSourceNode(ctx, { buffer, loop: true });
    // a CW filter centred on the sidetone
    const filter = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: this.pitch, Q: this.pitch / this.width });
    const level = new GainNode(ctx, { gain: this.setup.noise * 0.9 });
    this.noise.connect(filter).connect(level).connect(this.out);
    this.noise.start();
    if (this.setup.qrn) this.static(buffer);
  }

  play(t: Transmission): void {
    const ctx = audio();
    const at = ctx.currentTime + 0.03;
    const message = schedule(encode(t.text).words, timing({ charWpm: t.wpm, overallWpm: t.wpm }));
    const tone = new OscillatorNode(ctx, { frequency: Math.max(150, this.pitch + t.offset) });
    const key = new GainNode(ctx, { gain: 0 });
    // anyone off to the side of the filter comes through quieter
    const inside = 1 / Math.hypot(1, ((2 * t.offset) / this.width) ** 2);
    const level = new GainNode(ctx, { gain: t.level * 0.7 * inside });
    for (const { start, end } of message.marks) {
      key.gain.setValueCurveAtTime(rise, at + start, EDGE);
      key.gain.setValueCurveAtTime(fall, at + end, EDGE);
    }
    let last: AudioNode = tone.connect(key).connect(level);
    if (this.setup.qsb) last = last.connect(this.wobble(0.1 + Math.random() * 0.3, 0.38, at, message.duration));
    if (this.setup.flutter && Math.random() < 0.3) last = last.connect(this.wobble(9 + Math.random() * 12, 0.35, at, message.duration));
    last.connect(this.out);
    tone.start(at);
    tone.stop(at + message.duration + 0.05);
    this.live.add(tone);
    tone.onended = () => {
      this.live.delete(tone);
      last.disconnect();
    };
  }

  /** Turns the receiver down while we send. */
  mute(on: boolean): void {
    this.out.gain.setTargetAtTime(on ? 0.04 : 1, audio().currentTime, 0.02);
  }

  stop(): void {
    clearTimeout(this.crackle);
    this.noise?.stop();
    this.live.forEach((tone) => tone.stop());
    this.out.disconnect();
  }

  private wobble(hz: number, depth: number, at: number, seconds: number): GainNode {
    const ctx = audio();
    const gain = new GainNode(ctx, { gain: 1 - depth });
    const lfo = new OscillatorNode(ctx, { frequency: hz });
    lfo.connect(new GainNode(ctx, { gain: depth })).connect(gain.gain);
    lfo.start(at - Math.random() * 0.02);
    lfo.stop(at + seconds + 0.1);
    return gain;
  }

  private static(buffer: AudioBuffer): void {
    const ctx = audio();
    const t = ctx.currentTime;
    const crash = new AudioBufferSourceNode(ctx, { buffer });
    const filter = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: this.pitch, Q: 0.8 });
    const gain = new GainNode(ctx, { gain: 0 });
    const length = 0.03 + Math.random() ** 3 * 0.5;
    gain.gain.setValueAtTime((0.4 + Math.random() * 0.8), t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    crash.connect(filter).connect(gain).connect(this.out);
    crash.start(t, Math.random() * 3, length);
    this.crackle = window.setTimeout(() => this.static(buffer), 200 + Math.random() * 2500);
  }
}
