import { audio, speaker } from './context';
import { EDGE, fall, rise } from './player';

/** The tone you hear from your own key. */
export class Sidetone {
  private out?: GainNode;
  private free = 0;
  private held?: { gain: GainNode; tone: OscillatorNode; from: number };

  constructor(private pitch: number, private volume: number) {}

  /** One dit or dah, 1 or 3 dits long. Presses that come faster than the tone line up behind it.
   * Gives back how many seconds of tone are still to come. */
  add(dits: number, wpm: number): number {
    const dit = 1.2 / wpm;
    const seconds = dits * dit;
    const { ctx, gain, tone } = this.make();
    const t = Math.max(ctx.currentTime, this.free);
    this.free = t + seconds + dit;
    gain.gain.setValueCurveAtTime(rise, t, EDGE);
    gain.gain.setValueCurveAtTime(fall, t + seconds, EDGE);
    tone.start(t);
    tone.stop(t + seconds + 0.02);
    return t + seconds - ctx.currentTime;
  }

  /** For a real key, where nobody knows yet how long it will be. */
  on(): void {
    this.off();
    const { ctx, gain, tone } = this.make();
    const from = ctx.currentTime;
    gain.gain.setValueCurveAtTime(rise, from, EDGE);
    tone.start(from);
    this.held = { gain, tone, from };
  }

  off(): void {
    if (!this.held) return;
    const { gain, tone, from } = this.held;
    this.held = undefined;
    // the rise has to be over first, two curves can't overlap
    const t = Math.max(audio().currentTime, from + EDGE + 0.001);
    gain.gain.setValueCurveAtTime(fall, t, EDGE);
    tone.stop(t + 0.02);
  }

  private make() {
    const ctx = audio();
    void ctx.resume();
    if (!this.out) {
      this.out = new GainNode(ctx, { gain: this.volume });
      this.out.connect(speaker());
    }
    const gain = new GainNode(ctx, { gain: 0 });
    const tone = new OscillatorNode(ctx, { frequency: this.pitch });
    tone.connect(gain).connect(this.out);
    return { ctx, gain, tone };
  }

  close(): void {
    this.off();
    this.out?.disconnect();
    this.out = undefined;
  }
}
