import { audio, speaker } from './context';
import { EDGE, fall, rise } from './player';

/** The tone you hear from your own key. */
export class Sidetone {
  private out?: GainNode;
  private free = 0;

  constructor(private pitch: number, private volume: number) {}

  /** One dit or dah, 1 or 3 dits long. Presses that come faster than the tone line up behind it.
   * Gives back how many seconds of tone are still to come. */
  add(dits: number, wpm: number): number {
    const dit = 1.2 / wpm;
    const seconds = dits * dit;
    const ctx = audio();
    void ctx.resume();
    if (!this.out) {
      this.out = new GainNode(ctx, { gain: this.volume });
      this.out.connect(speaker());
    }
    const t = Math.max(ctx.currentTime, this.free);
    this.free = t + seconds + dit;
    const gain = new GainNode(ctx, { gain: 0 });
    const tone = new OscillatorNode(ctx, { frequency: this.pitch });
    tone.connect(gain).connect(this.out);
    gain.gain.setValueCurveAtTime(rise, t, EDGE);
    gain.gain.setValueCurveAtTime(fall, t + seconds, EDGE);
    tone.start(t);
    tone.stop(t + seconds + 0.02);
    return t + seconds - ctx.currentTime;
  }

  close(): void {
    this.out?.disconnect();
    this.out = undefined;
  }
}
