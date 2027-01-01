let ctx: AudioContext | undefined;
let out: GainNode | undefined;
let volume = 0.5;

/** One context for the whole app. Browsers only let it start from a click or key. */
export const audio = (): AudioContext => (ctx ??= new AudioContext({ latencyHint: 'interactive' }));

/** Everything that makes a sound goes through here. */
export function speaker(): GainNode {
  if (!out) {
    out = new GainNode(audio(), { gain: volume });
    out.connect(audio().destination);
  }
  return out;
}

/** 0 to 100. Works on sounds that are already playing. */
export function setVolume(percent: number): void {
  volume = percent / 100;
  out?.gain.setTargetAtTime(volume, audio().currentTime, 0.02);
}
