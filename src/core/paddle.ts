/**
 * Reads what the remote keyer sends (github.com/tristedw/remote-cw-keyer).
 * It talks two ways: key down and up over USB serial, and one burst of
 * keyboard codes per dit or dah for when nothing has the port open.
 */
export type Mark = '.' | '-';

export type Signal = { kind: 'down' } | { kind: 'up' } | { kind: 'report'; wpm: number };

/** The serial side. Letters it decodes come down the same wire and get skipped. */
export class Wire {
  private report: string | undefined;

  take(bytes: Iterable<number>): Signal[] {
    const out: Signal[] = [];
    for (const b of bytes) {
      if (b === 0x1e) this.report = '';
      else if (b === 0x1f) {
        const wpm = /\bW(\d+)/.exec(this.report ?? '');
        this.report = undefined;
        if (wpm) out.push({ kind: 'report', wpm: Number(wpm[1]) });
      } else if (b === 0x01) out.push({ kind: 'down' });
      else if (b === 0x02) out.push({ kind: 'up' });
      else if (this.report !== undefined) this.report += String.fromCharCode(b);
    }
    return out;
  }
}

/** Only dits and dahs come out of a keyer, so anything past two dits is a dah. */
export const markOf = (ms: number, wpm: number): Mark => (ms > 2 * (1200 / wpm) ? '-' : '.');

export interface Burst {
  /** Belongs to the keyer, so nothing else should see it */
  ours: boolean;
  mark?: Mark;
  /** Rest before it, in dits */
  quiet?: number;
  wpm?: number;
}

const HOLD = ['F16', 'F17', 'F18'];

/** The keyboard side: F17 held around a or b and two base 36 digits, F18 around a speed. */
export class Bursts {
  private held = '';
  private text = '';
  private wpm = 0;
  private gaps: number[] = [];

  key(code: string, down: boolean, repeat = false): Burst {
    if (HOLD.includes(code)) {
      if (down) {
        if (this.held !== code) this.text = '';
        this.held = code;
        return { ours: true };
      }
      const was = this.held;
      this.held = '';
      return { ours: true, ...(was === code ? this.read(code) : {}) };
    }
    if (!this.held) return { ours: false };
    if (down && !repeat) this.text += code.replace(/^(Key|Digit)/, '').toLowerCase();
    return { ours: true };
  }

  reset(): void {
    this.held = '';
  }

  private read(code: string): Partial<Burst> {
    if (code === 'F18' && /^\d{1,2}$/.test(this.text)) return { wpm: (this.wpm = Number(this.text)) };
    if (code !== 'F17' || !/^[ab][0-9a-z]{2}$/.test(this.text)) return {};
    const gap = parseInt(this.text.slice(1), 36) * 10;
    this.gaps = [...this.gaps, gap].slice(-12);
    // the speed only comes when it changes. without it, the shortest rest lately is one dit
    const dit = this.wpm ? 1200 / this.wpm : Math.max(20, Math.min(...this.gaps));
    return { mark: this.text[0] === 'a' ? '.' : '-', quiet: gap / dit };
  }
}
