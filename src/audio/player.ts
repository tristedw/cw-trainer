import { timing, type Schedule } from '../core/timing';
import { audio, speaker } from './context';

// A tone switched on and off instantly clicks. Each edge gets a 5 ms raised
// cosine instead, the same shape a clean transmitter uses.
export const EDGE = 0.005;
const STEPS = 32;
export const rise = Float32Array.from({ length: STEPS }, (_, i) => (1 - Math.cos((Math.PI * i) / (STEPS - 1))) / 2);
export const fall = rise.slice().reverse();

const LEAD_IN = 0.15;
/** How long before a letter is due its dits and dahs get lined up. */
const ASK = 0.04;

export class Player {
  private tone?: OscillatorNode;
  private poll = 0;
  private startedAt = 0;

  get playing(): boolean {
    return this.tone !== undefined;
  }

  /** Seconds into the message. Negative during the lead in. */
  get position(): number {
    return audio().currentTime - this.startedAt;
  }

  async play(message: Schedule, pitch: number, onEnd: () => void): Promise<void> {
    this.stop();
    const ctx = audio();

    const tone = new OscillatorNode(ctx, { frequency: pitch });
    const key = new GainNode(ctx, { gain: 0 });
    tone.connect(key).connect(speaker());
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

  /**
   * Sends letters nobody knows yet. Asks for the next one just before it is
   * due: a code, ' ' between words, undefined to hold on, null when that was all.
   */
  async live(next: () => string | undefined | null, wpm: number, pitch: number, onEnd: () => void): Promise<void> {
    this.stop();
    const ctx = audio();
    const tone = new OscillatorNode(ctx, { frequency: pitch });
    const key = new GainNode(ctx, { gain: 0 });
    tone.connect(key).connect(speaker());
    this.tone = tone;
    await ctx.resume();
    if (this.tone !== tone) return;
    tone.start();
    const t = timing({ charWpm: wpm, overallWpm: wpm });
    let due = ctx.currentTime + LEAD_IN;
    this.poll = window.setInterval(() => {
      while (ctx.currentTime > due - ASK) {
        const code = next();
        if (code === undefined) return;
        if (code === null) {
          // only the gap after the last letter is left
          this.stop();
          return onEnd();
        }
        if (code === ' ') {
          due += t.wordGap - t.charGap;
          continue;
        }
        let at = Math.max(due, ctx.currentTime + 0.01);
        for (const mark of code) {
          const end = at + (mark === '-' ? t.dah : t.dit);
          key.gain.setValueCurveAtTime(rise, at, EDGE);
          key.gain.setValueCurveAtTime(fall, end, EDGE);
          at = end + t.elementGap;
        }
        due = at - t.elementGap + t.charGap;
      }
    }, 10);
  }

  stop(): void {
    clearInterval(this.poll);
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
