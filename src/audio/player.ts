import type { Schedule } from '../core/timing';

// A tone switched on and off instantly clicks. Each edge gets a 5 ms raised
// cosine instead, the same shape a clean transmitter uses.
const EDGE = 0.005;
const STEPS = 32;
const rise = Float32Array.from({ length: STEPS }, (_, i) => (1 - Math.cos((Math.PI * i) / (STEPS - 1))) / 2);
const fall = rise.slice().reverse();

const LEAD_IN = 0.15;

export class Player {
  private ctx?: AudioContext;
  private tone?: OscillatorNode;
  private startedAt = 0;

  get playing(): boolean {
    return this.tone !== undefined;
  }

  /** Seconds into the message. Negative during the lead in. */
  get position(): number {
    return this.ctx ? this.ctx.currentTime - this.startedAt : 0;
  }

  async play(message: Schedule, pitch: number, onEnd: () => void): Promise<void> {
    this.stop();
    const ctx = (this.ctx ??= new AudioContext());

    const tone = new OscillatorNode(ctx, { frequency: pitch });
    const key = new GainNode(ctx, { gain: 0 });
    const volume = new GainNode(ctx, { gain: 0.5 });
    tone.connect(key).connect(volume).connect(ctx.destination);
    this.tone = tone;

    await ctx.resume();
    if (this.tone !== tone) return; // stopped or restarted while waiting

    // Everything goes on the audio clock up front, so a busy page can't
    // stretch a dit.
    const t0 = ctx.currentTime + LEAD_IN;
    this.startedAt = t0;
    for (const { start, end } of message.marks) {
      key.gain.setValueCurveAtTime(rise, t0 + start, EDGE);
      key.gain.setValueCurveAtTime(fall, t0 + end, EDGE);
    }
    tone.onended = () => {
      if (this.tone !== tone) return;
      this.tone = undefined;
      onEnd();
    };
    tone.start(t0);
    tone.stop(t0 + message.duration + 0.1);
  }

  stop(): void {
    const tone = this.tone;
    this.tone = undefined;
    tone?.disconnect();
    try {
      tone?.stop();
    } catch {
      // never got as far as starting
    }
  }
}
