export const THEMES = ['auto', 'light', 'dark', 'contrast'] as const;
export type Theme = (typeof THEMES)[number];

export interface Settings {
  text: string;
  charWpm: number;
  overallWpm: number;
  pitch: number;
  /** Speed of the paddles, and what the tap key expects at first */
  sendWpm: number;
  /** Everything, 0 to 100 */
  volume: number;
  /** Your own key, next to everything else */
  keyVolume: number;
  /** Seconds to breathe between questions */
  gap: number;
  /** Percent */
  textSize: number;
  theme: Theme;
  /** A light that follows the tone */
  lamp: boolean;
  /** Buzz the tone on phones that can */
  buzz: boolean;
  key: 'straight' | 'paddle';
  myCall: string;
  myName: string;
  myRegion: string;
  /** XP a day */
  goal: number;
  /** Clicks and thumps for right and wrong */
  fx: boolean;
}

export const DEFAULTS: Settings = { text: 'CQ CQ DE VE7TXK K', charWpm: 25, overallWpm: 10, pitch: 600, sendWpm: 15, volume: 50, keyVolume: 80, gap: 0, textSize: 100, theme: 'auto', lamp: false, buzz: false, key: 'straight', myCall: 'VE7TXK', myName: 'TRISTAN', myRegion: 'BC', goal: 200, fx: true };

export const LIMITS = {
  charWpm: [15, 50],
  overallWpm: [5, 50],
  pitch: [300, 1000],
  sendWpm: [5, 40],
  volume: [0, 100],
  keyVolume: [0, 100],
  gap: [0, 5],
  textSize: [100, 175],
  goal: [50, 1000],
} as const;

export const CALL = /^[A-Z0-9]{1,3}[0-9][A-Z]{1,4}(\/[A-Z0-9]{1,4})?$/;

/** Reads saved settings, falling back field by field on anything broken. */
export function parseSettings(json: string | null): Settings {
  let saved: Record<string, unknown> = {};
  try {
    const value: unknown = JSON.parse(json ?? '{}');
    if (value && typeof value === 'object') saved = value as Record<string, unknown>;
  } catch {
    // not JSON, use the defaults
  }
  const number = (key: keyof typeof LIMITS): number => {
    const value = saved[key];
    const [min, max] = LIMITS[key];
    return typeof value === 'number' && value >= min && value <= max ? value : DEFAULTS[key];
  };
  const charWpm = number('charWpm');
  return {
    text: typeof saved.text === 'string' ? saved.text : DEFAULTS.text,
    charWpm,
    overallWpm: Math.min(number('overallWpm'), charWpm),
    pitch: number('pitch'),
    sendWpm: number('sendWpm'),
    volume: number('volume'),
    keyVolume: number('keyVolume'),
    gap: number('gap'),
    textSize: number('textSize'),
    theme: THEMES.find((t) => t === saved.theme) ?? DEFAULTS.theme,
    myName: typeof saved.myName === 'string' && /^[A-Z]{2,10}$/.test(saved.myName) ? saved.myName : DEFAULTS.myName,
    myRegion: typeof saved.myRegion === 'string' && /^[A-Z]{2}$/.test(saved.myRegion) ? saved.myRegion : DEFAULTS.myRegion,
    goal: number('goal'),
    fx: saved.fx !== false,
    lamp: saved.lamp === true,
    buzz: saved.buzz === true,
    key: saved.key === 'paddle' ? 'paddle' : 'straight',
    myCall: typeof saved.myCall === 'string' && CALL.test(saved.myCall) ? saved.myCall : DEFAULTS.myCall,
  };
}
