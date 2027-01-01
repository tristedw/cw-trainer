export interface Settings {
  text: string;
  charWpm: number;
  overallWpm: number;
  pitch: number;
}

export const DEFAULTS: Settings = { text: 'CQ CQ DE VE7TXK K', charWpm: 25, overallWpm: 10, pitch: 600 };

export const LIMITS = {
  charWpm: [15, 50],
  overallWpm: [5, 50],
  pitch: [300, 1000],
} as const;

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
  };
}
