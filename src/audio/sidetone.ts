import { audio, speaker } from './context';
import { EDGE, fall, rise } from './player';

/** The tone you hear from your own key. */
export class Sidetone {
  private gain?: GainNode;
  private tone?: OscillatorNode;

  constructor(private pitch: number, private volume: number) {}

  down(): void {
    const ctx = audio();
    void ctx.resume();
    if (!this.gain) {
      this.gain = new GainNode(ctx, { gain: 0 });
      this.tone = new OscillatorNode(ctx, { frequency: this.pitch });
      this.tone.connect(this.gain).connect(speaker());
      this.tone.start();
    }
    // no schedule to follow here, just get there fast without a click
    this.gain.gain.cancelScheduledValues(ctx.currentTime);
    this.gain.gain.setTargetAtTime(this.volume, ctx.currentTime, 0.0015);
  }

  up(): void {
    const now = audio().currentTime;
    this.gain?.gain.cancelScheduledValues(now);
    this.gain?.gain.setTargetAtTime(0, now, 0.0015);
  }

  /** One element of a known length, kept on the audio clock. */
  pulse(seconds: number): void {
    const ctx = audio();
    void ctx.resume();
    const t = ctx.currentTime;
    const gain = new GainNode(ctx, { gain: 0 });
    const tone = new OscillatorNode(ctx, { frequency: this.pitch });
    const level = new GainNode(ctx, { gain: this.volume });
    tone.connect(gain).connect(level).connect(speaker());
    gain.gain.setValueCurveAtTime(rise, t, EDGE);
    gain.gain.setValueCurveAtTime(fall, t + seconds, EDGE);
    tone.start(t);
    tone.stop(t + seconds + 0.02);
  }

  close(): void {
    this.tone?.stop();
    this.tone?.disconnect();
    this.tone = this.gain = undefined;
  }
}
