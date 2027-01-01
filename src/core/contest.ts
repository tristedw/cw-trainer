import { callsign, cut, prefixOf, regionFor, someName, uncut } from './content';
import { encode } from './morse';
import { between, pick, type Random } from './random';
import { schedule, timing } from './timing';

/** What gets traded: a serial number, POTA style report and state, or name and state */
export type Style = 'serial' | 'pota' | 'names';

export interface ContestSetup {
  myCall: string;
  style: Style;
  /** Our side for the styles that aren't numbers */
  myName: string;
  myRegion: string;
  wpm: number;
  minutes: number;
  /** About how many answer each CQ */
  callers: number;
  /** Band noise, 0 to 1 */
  noise: number;
  qrm: boolean;
  qrn: boolean;
  qsb: boolean;
  flutter: boolean;
  lids: boolean;
}

/** Something to put on the air */
export interface Transmission {
  text: string;
  start: number;
  wpm: number;
  /** Hz above or below the sidetone */
  offset: number;
  level: number;
}

type State =
  | 'calling' // wants in
  | 'working' // knows we mean them
  | 'worked' // got our exchange and sent theirs
  | 'done'
  | 'gone';

interface Station {
  call: string;
  nr: number;
  name: string;
  region: string;
  cuts: boolean;
  lid: boolean;
  /** Will ask for our number again once */
  deaf: boolean;
  wpm: number;
  offset: number;
  level: number;
  state: State;
  patience: number;
  /** When it next says something, and what */
  at: number;
  says: string;
  busyUntil: number;
}

export interface LogEntry {
  call: string;
  nr: string;
  at: number;
  status: 'ok' | 'dupe' | 'call' | 'number';
  /** What it should have been */
  actual: string;
}

/** What a message from us means to whoever is listening. */
export function parseMessage(text: string, mine: readonly string[] = []) {
  const words = text.toUpperCase().trim().split(/\s+/).filter(Boolean);
  const open = words.some((w) => w === 'CQ' || w === 'TEST' || w === 'QRZ' || w === 'QRZ?');
  const thanks = words.includes('TU') || words.includes('EE');
  const rst = words.findIndex((w) => /^5[9N][9N]/.test(w));
  const given = mine.length ? words.findIndex((w) => w === mine[0]) : -1;
  const exchange = given >= 0 || rst >= 0 && (/^5[9N][9N].+/.test(words[rst]) || /^[0-9TNOA]+$/.test(words[rst + 1] ?? ''));
  const again = words.some((w) => ['?', 'AGN', 'AGN?', 'NR', 'NR?', 'CL?'].includes(w));
  const drop = words.includes('NIL') || words.includes('B4');
  const skip = new Set(['CQ', 'TEST', 'QRZ', 'QRZ?', 'TU', 'EE', 'DE', 'K', 'R', 'AGN', 'AGN?', 'NR', 'NR?', 'CL?', '?', 'NIL', 'B4', 'QSO', '5NN', '599', '73']);
  const calls = words.filter((w, i) => !skip.has(w) && !(rst >= 0 && i >= rst) && !(given >= 0 && i >= given) && w !== '<AR>' && w !== '<BK>');
  return { open, thanks, exchange, again, drop, calls };
}

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** Does a station think we mean them? VE7, 7TX? and VE7TXX are all close to VE7TXK. */
export function matchCall(sent: string, call: string): 'exact' | 'close' | 'no' {
  if (sent === call) return 'exact';
  const part = sent.replace(/\?/g, '');
  if (!part) return 'no';
  if (sent.includes('?') && sent.indexOf('?') > 0 && sent.indexOf('?') < sent.length - 1) {
    const [head, tail] = sent.split('?');
    if (call.startsWith(head) && call.endsWith(tail)) return 'close';
  }
  if (part.length >= 2 && call.includes(part)) return 'close';
  if (part.length === 1 && sent.includes('?') && call.includes(part)) return 'close';
  return part.length >= 4 && distance(part, call) <= 1 ? 'close' : 'no';
}

const airTime = (text: string, wpm: number) => schedule(encode(text).words, timing({ charWpm: wpm, overallWpm: wpm })).duration;

/**
 * The other end of a contest. Knows nothing about sound or buttons: feed it
 * the time and what we sent, and it hands back what comes out of the speaker.
 */
export class Contest {
  readonly log: LogEntry[] = [];
  serial = 1;
  private stations: Station[] = [];
  private nextQrm: number;
  private sending = false;
  private used = new Set<string>();

  constructor(readonly setup: ContestSetup, private r: Random) {
    this.nextQrm = between(r, 10, 25);
  }

  /** What we send after their call. */
  mine(): string {
    const { style, myName, myRegion } = this.setup;
    if (style === 'names') return `${myName} ${myRegion}`;
    return style === 'pota' ? `5NN ${myRegion}` : `5NN ${cut(String(this.serial).padStart(3, '0'))}`;
  }

  private copied(s: Station, text: string): boolean {
    const tidy = (t: string) => t.toUpperCase().replace(/^(5NN|599)(?=\D)/, '').replace(/\s+/g, '');
    switch (this.setup.style) {
      case 'serial': return Number(uncut(tidy(text))) === s.nr;
      case 'pota': return tidy(text) === s.region;
      case 'names': return tidy(text) === s.name + s.region;
    }
  }

  get score() {
    const good = this.log.filter((q) => q.status === 'ok');
    const multipliers = new Set(good.map((q) => prefixOf(q.call))).size;
    return { qsos: good.length, multipliers, total: good.length * multipliers, raw: this.log.length };
  }

  /** Key down on our side. Nobody starts a call while we are sending. */
  startSending(): void {
    this.sending = true;
  }

  /** Our message just ended. */
  sent(text: string, now: number): void {
    this.sending = false;
    const m = parseMessage(text, this.setup.style === 'serial' ? [] : this.mine().split(' ').slice(-2));
    if (m.calls.length && m.calls.every((c) => c === this.setup.myCall)) m.calls = [];
    const aimed = m.calls.filter((c) => c !== this.setup.myCall);

    if (aimed.length) this.hearCall(aimed[aimed.length - 1], m.exchange, now);
    else if (m.drop) this.active().forEach((s) => (s.state = 'gone'));
    else if (m.exchange) this.active().forEach((s) => this.hearExchange(s, now));
    else if (m.again && !m.thanks) {
      const active = this.active();
      if (active.length) active.forEach((s) => this.say(s, s.state === 'worked' ? this.exchange(s) : s.call, now));
      else this.everyoneCalls(now);
    }

    if (m.thanks) this.stations.filter((s) => s.state === 'worked').forEach((s) => (s.state = 'done'));
    if (m.open || m.thanks) {
      this.active().forEach((s) => (s.state = 'gone'));
      this.arrive();
      this.everyoneCalls(now);
    }
  }

  /** Writes a contact down and checks it against what really happened. */
  logQso(call: string, nr: string, now: number): LogEntry {
    call = call.toUpperCase();
    nr = nr.toUpperCase().trim();
    const station = this.stations.find((s) => s.call === call && (s.state === 'worked' || s.state === 'done'));
    const meant = station ?? this.stations.find((s) => (s.state === 'worked' || s.state === 'working') && matchCall(call, s.call) !== 'no');
    const dupe = this.log.some((q) => q.call === call && q.status !== 'call');
    const right = station && this.copied(station, nr);
    const entry: LogEntry = {
      call,
      nr,
      at: now,
      status: !station ? 'call' : dupe ? 'dupe' : right ? 'ok' : 'number',
      actual: meant ? `${meant.call} ${this.exchange(meant).replace('5NN ', '')}` : '',
    };
    this.log.push(entry);
    this.serial++;
    return entry;
  }

  /** Anything that starts by now. Call a few times a second. */
  tick(now: number): Transmission[] {
    const out: Transmission[] = [];
    if (!this.sending) {
      for (const s of this.stations) {
        if (s.state === 'done' || s.state === 'gone' || now < s.at) continue;
        if (s.patience-- <= 0) {
          s.state = 'gone';
          continue;
        }
        out.push({ text: s.says, start: now, wpm: s.wpm, offset: s.offset, level: s.level });
        s.busyUntil = now + airTime(s.says, s.wpm);
        // say it again if nothing comes back
        s.at = s.busyUntil + between(this.r, 4, 7);
        if (s.state === 'calling') s.says = s.call;
      }
    }
    if (this.setup.qrm && now > this.nextQrm) {
      const wpm = this.setup.wpm + between(this.r, -4, 4);
      const call = callsign(this.r);
      const text = pick(this.r, [`CQ CQ DE ${call} ${call} K`, 'QRL?', `CQ TEST ${call} ${call}`, `TU ${call} TEST`]);
      out.push({ text, start: now, wpm, offset: between(this.r, 150, 450) * (this.r() < 0.5 ? -1 : 1), level: between(this.r, 0.25, 0.6) });
      this.nextQrm = now + airTime(text, wpm) + between(this.r, 12, 30);
    }
    this.stations = this.stations.filter((s) => s.state !== 'gone');
    return out;
  }

  private active(): Station[] {
    return this.stations.filter((s) => s.state === 'working' || s.state === 'worked');
  }

  private exchange(s: Station): string {
    if (this.setup.style === 'names') return `${s.name} ${s.region}`;
    if (this.setup.style === 'pota') return `5NN ${s.region}`;
    const nr = String(s.nr).padStart(3, '0');
    return `5NN ${s.cuts ? cut(nr) : nr}`;
  }

  private say(s: Station, text: string, now: number, delay = between(this.r, 0.15, 0.5)): void {
    s.says = text;
    s.at = now + delay;
    s.patience = Math.max(s.patience, 2);
  }

  private hearCall(sent: string, withExchange: boolean, now: number): void {
    const live = this.stations.filter((s) => s.state !== 'done' && s.state !== 'gone');
    const matches = live.map((s) => matchCall(sent, s.call));
    const someoneExact = matches.includes('exact');
    live.forEach((s, i) => {
      const match = matches[i];
      if (match === 'exact' || (match === 'close' && !someoneExact)) {
        if (s.state === 'calling') s.state = 'working';
        if (match === 'exact') {
          if (withExchange) this.hearExchange(s, now);
          else this.say(s, s.state === 'worked' ? this.exchange(s) : `R ${s.call}`, now);
        } else if (withExchange) {
          // busted call, they fix it and carry on
          s.state = 'worked';
          this.say(s, `${s.call} ${s.call} ${this.exchange(s)}`, now);
        } else this.say(s, s.call, now);
      } else if (s.state !== 'calling') s.state = 'calling';
      else if (s.lid && this.r() < 0.5) this.say(s, s.call, now, between(this.r, 0.1, 2));
      else s.at = Infinity; // polite, waits for the next CQ
    });
    this.stations.forEach((s) => {
      if (s.state === 'calling' && s.at <= now) s.at = Infinity;
    });
  }

  private hearExchange(s: Station, now: number): void {
    if (s.deaf) {
      s.deaf = false;
      this.say(s, pick(this.r, [this.setup.style === 'serial' ? 'NR?' : '?', 'AGN?']), now);
      return;
    }
    s.state = 'worked';
    this.say(s, this.r() < 0.4 ? `R ${this.exchange(s)}` : this.exchange(s), now);
  }

  private arrive(): void {
    const { callers, wpm, lids } = this.setup;
    const waiting = this.stations.filter((s) => s.state === 'calling').length;
    const target = callers <= 1 ? 1 : Math.max(1, Math.round(between(this.r, callers * 0.5, callers * 1.5)));
    for (let i = waiting; i < target; i++) {
      let call = callsign(this.r);
      while (this.used.has(call) || call === this.setup.myCall) call = callsign(this.r);
      this.used.add(call);
      this.stations.push({
        call,
        name: someName(this.r),
        region: regionFor(call, this.r),
        nr: Math.floor(between(this.r, 1, 1 + this.r() * 1200)),
        cuts: this.r() < 0.5,
        lid: lids && this.r() < 0.25,
        deaf: this.r() < (lids ? 0.2 : 0.06),
        wpm: wpm * between(this.r, 0.88, 1.12),
        offset: callers <= 1 ? between(this.r, -60, 60) : between(this.r, -250, 250),
        level: callers <= 1 ? between(this.r, 0.7, 1) : between(this.r, 0.3, 1),
        state: 'calling',
        patience: 3 + Math.floor(this.r() * 3),
        at: Infinity,
        says: call,
        busyUntil: 0,
      });
    }
  }

  private everyoneCalls(now: number): void {
    const spread = this.setup.callers <= 1 ? 0.5 : 1.3;
    for (const s of this.stations) {
      if (s.state !== 'calling') continue;
      s.says = s.call;
      s.at = now + between(this.r, 0.15, spread);
    }
  }
}
