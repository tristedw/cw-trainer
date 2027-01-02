import { callsign, cut, letterGroup, prefixOf, regionFor, someName, uncut, zoneOf, type Places } from './content';
import { encode } from './morse';
import { between, pick, type Random } from './random';
import { schedule, timing } from './timing';

/** What gets traded after the call */
export const STYLES = ['serial', 'pota', 'names', 'zone', 'power', 'call', 'group'] as const;
export type Style = (typeof STYLES)[number];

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
  /** run: you call CQ. hunt: they do, and you go from one to the next. */
  work?: 'run' | 'hunt';
  /** What we send as our power */
  myPower?: string;
  /** How far callers stray from the set speed, in percent */
  spread?: number;
  /** How far apart the tones are, in Hz either way */
  tones?: number;
  /** Weakest caller, as a percentage of the loudest */
  weakest?: number;
  /** Percent of stations sending T for 0 and N for 9 */
  cuts?: number;
  /** Percent that ask you to send it again */
  repeats?: number;
  /** About how many times they call before giving up */
  patience?: number;
  /** Highest serial number */
  serials?: number;
  places?: Places;
  /** Some calls have /P, /M or /QRP on the end */
  portable?: boolean;
  /** Speeds up after a good contact and backs off after a bad one */
  ramp?: boolean;
  /** Receiver filter, in Hz */
  filter?: number;
  /** Points out a busted call as soon as it is sent */
  reveal?: boolean;
}

/** Fills in whatever a setup leaves out. */
export function complete(s: ContestSetup): Required<ContestSetup> {
  const single = s.callers <= 1;
  return {
    work: 'run', myPower: '100', spread: 12, tones: single ? 60 : 250, weakest: single ? 70 : 30, cuts: 50, repeats: s.lids ? 20 : 6,
    patience: 4, serials: 1200, places: 'all', portable: false, ramp: false, filter: 500, reveal: true, ...s,
  };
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
  power: string;
  group: string;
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

const SUFFIXES = ['/P', '/P', '/M', '/QRP'];

/** What the screen needs, whichever side you are on. */
export interface Game {
  readonly setup: Required<ContestSetup>;
  readonly log: LogEntry[];
  readonly score: { qsos: number; multipliers: number; total: number; raw: number };
  readonly wpm: number;
  /** Is anyone still there to talk to? */
  readonly anyone: boolean;
  mine(): string;
  startSending(): void;
  sent(text: string, now: number): void;
  logQso(call: string, nr: string, now: number): LogEntry;
  tick(now: number): Transmission[];
  /** The real call, if this looks like a bad copy of one that is on the air */
  meant(call: string): string | undefined;
}

/** What running and hunting share: making up stations, the log and the score. */
abstract class Base implements Game {
  readonly setup: Required<ContestSetup>;
  readonly log: LogEntry[] = [];
  serial = 1;
  /** Moves when the speed follows how well it's going */
  wpm: number;
  protected stations: Station[] = [];
  protected sending = false;
  private used = new Set<string>();
  private nextQrm: number;
  private myGroup: string;

  constructor(setup: ContestSetup, protected r: Random) {
    this.setup = complete(setup);
    this.wpm = setup.wpm;
    this.nextQrm = between(r, 10, 25);
    this.myGroup = letterGroup(3, r);
  }

  abstract get anyone(): boolean;
  abstract sent(text: string, now: number): void;
  abstract tick(now: number): Transmission[];

  /** What we send after their call. */
  mine(): string {
    const { style, myName, myRegion, myCall, myPower } = this.setup;
    switch (style) {
      case 'serial': return `5NN ${cut(String(this.serial).padStart(3, '0'))}`;
      case 'pota': return `5NN ${myRegion}`;
      case 'names': return `${myName} ${myRegion}`;
      case 'zone': return `5NN ${zoneOf(myCall)}`;
      case 'power': return `5NN ${myPower}`;
      case 'group': return `5NN ${this.myGroup}`;
      case 'call': return '5NN';
    }
  }

  /** Key down on our side. Nobody starts a call while we are sending. */
  startSending(): void {
    this.sending = true;
  }

  protected exchange(s: Station): string {
    switch (this.setup.style) {
      case 'serial': {
        const nr = String(s.nr).padStart(3, '0');
        return `5NN ${s.cuts ? cut(nr) : nr}`;
      }
      case 'pota': return `5NN ${s.region}`;
      case 'names': return `${s.name} ${s.region}`;
      case 'zone': return `5NN ${zoneOf(s.call)}`;
      case 'power': return `5NN ${s.cuts ? cut(s.power) : s.power}`;
      case 'group': return `5NN ${s.group}`;
      case 'call': return '5NN';
    }
  }

  private copied(s: Station, text: string): boolean {
    const tidy = (t: string) => t.toUpperCase().replace(/^(5NN|599)(?=\D)/, '').replace(/\s+/g, '');
    const got = tidy(text);
    switch (this.setup.style) {
      case 'serial': return Number(uncut(got)) === s.nr;
      case 'pota': return got === s.region;
      case 'names': return got === s.name + s.region;
      case 'zone': return Number(got) === zoneOf(s.call);
      case 'power': return got === s.power || uncut(got) === s.power;
      case 'group': return got === s.group;
      case 'call': return true;
    }
  }

  get score() {
    const good = this.log.filter((q) => q.status === 'ok');
    const multipliers = new Set(good.map((q) => prefixOf(q.call))).size;
    return { qsos: good.length, multipliers, total: good.length * multipliers, raw: this.log.length };
  }

  meant(call: string): string | undefined {
    const on = this.stations.filter((s) => (s.state === 'calling' && s.at < Infinity) || s.state === 'working' || s.state === 'worked').map((s) => s.call);
    if (!call || on.includes(call)) return undefined;
    const [best] = on.map((c) => [distance(call, c), c] as const).sort((a, b) => a[0] - b[0]);
    return best && best[0] <= Math.ceil(best[1].length / 2) ? best[1] : undefined;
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
      actual: meant ? `${meant.call} ${this.exchange(meant).replace(/5NN ?/, '')}`.trim() : '',
    };
    this.log.push(entry);
    this.serial++;
    this.myGroup = letterGroup(3, this.r);
    if (this.setup.ramp) this.wpm = Math.min(50, Math.max(10, this.wpm + (entry.status === 'ok' ? 1 : -1)));
    return entry;
  }

  /** Somebody on another frequency, every so often. */
  protected neighbours(now: number): Transmission[] {
    if (!this.setup.qrm || now <= this.nextQrm) return [];
    const wpm = this.wpm + between(this.r, -4, 4);
    const call = callsign(this.r);
    const text = pick(this.r, [`CQ CQ DE ${call} ${call} K`, 'QRL?', `CQ TEST ${call} ${call}`, `TU ${call} TEST`]);
    this.nextQrm = now + airTime(text, wpm) + between(this.r, 12, 30);
    return [{ text, start: now, wpm, offset: between(this.r, 150, 450) * (this.r() < 0.5 ? -1 : 1), level: between(this.r, 0.25, 0.6) }];
  }

  protected newCall(): string {
    const { places, portable, myCall } = this.setup;
    const make = () => callsign(this.r, places) + (portable && this.r() < 0.15 ? pick(this.r, SUFFIXES) : '');
    let call = make();
    while (this.used.has(call) || call === myCall) call = make();
    this.used.add(call);
    return call;
  }

  protected newStation(): Station {
    const { lids, spread, tones, weakest, cuts, repeats, patience, serials } = this.setup;
    const call = this.newCall();
    return {
      call,
      name: someName(this.r),
      region: regionFor(call, this.r),
      power: pick(this.r, ['5', '100', '100', '100', '200', '400', '500', '599', '1000', 'KW']),
      group: letterGroup(3, this.r),
      nr: Math.min(serials, Math.floor(between(this.r, 1, 1 + this.r() * serials))),
      cuts: this.r() < cuts / 100,
      lid: lids && this.r() < 0.25,
      deaf: this.r() < repeats / 100,
      wpm: this.wpm * between(this.r, 1 - spread / 100, 1 + spread / 100),
      offset: between(this.r, -tones, tones),
      level: between(this.r, weakest / 100, 1),
      state: 'calling',
      patience: Math.max(1, patience - 1 + Math.floor(this.r() * 3)),
      at: Infinity,
      says: call,
      busyUntil: 0,
    };
  }
}

/**
 * The other end of a contest while you hold a frequency. Knows nothing about
 * sound or buttons: feed it the time and what we sent, and it hands back what
 * comes out of the speaker.
 */
export class Contest extends Base {
  get anyone(): boolean {
    return this.sending || this.stations.some((s) => s.state === 'working' || s.state === 'worked' || (s.state === 'calling' && s.at < Infinity));
  }

  /** Our message just ended. */
  sent(text: string, now: number): void {
    this.sending = false;
    const m = parseMessage(text, this.mine().split(' ').slice(-2));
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

  /** Anything that starts by now. Call a few times a second. */
  tick(now: number): Transmission[] {
    const out = this.neighbours(now);
    if (!this.sending) {
      for (const s of this.stations) {
        if (s.state === 'done' || s.state === 'gone' || now < s.at) continue;
        if (s.patience-- <= 0) {
          // they have our exchange, so as far as they know it's in the log
          s.state = s.state === 'worked' ? 'done' : 'gone';
          continue;
        }
        out.push({ text: s.says, start: now, wpm: s.wpm, offset: s.offset, level: s.level });
        s.busyUntil = now + airTime(s.says, s.wpm);
        // say it again if nothing comes back
        s.at = s.busyUntil + between(this.r, 4, 7);
        if (s.state === 'calling') s.says = s.call;
      }
    }
    this.stations = this.stations.filter((s) => s.state !== 'gone');
    return out;
  }

  private active(): Station[] {
    return this.stations.filter((s) => s.state === 'working' || s.state === 'worked');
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
    const { callers } = this.setup;
    const waiting = this.stations.filter((s) => s.state === 'calling').length;
    const target = callers <= 1 ? 1 : Math.max(1, Math.round(between(this.r, callers * 0.5, callers * 1.5)));
    for (let i = waiting; i < target; i++) this.stations.push(this.newStation());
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

/**
 * The other half of contesting: somebody else calls CQ, you drop your call in,
 * trade numbers and move on to the next one.
 */
export class Hunt extends Base {
  private him?: Station;
  private answered = false;

  /** Where things stand with the station on the dial. */
  get stage(): 'calling' | 'answered' | 'done' {
    return !this.him || this.him.state === 'done' ? 'done' : this.answered ? 'answered' : 'calling';
  }

  get anyone(): boolean {
    return !!this.him && this.him.state !== 'gone';
  }

  /** Turns the dial to the next station calling CQ. */
  tune(now: number): void {
    if (this.him && this.him.state !== 'done') this.him.state = 'gone';
    this.him = this.newStation();
    this.him.says = this.cq(this.him);
    this.him.at = now + between(this.r, 0.3, 0.9);
    this.him.patience = 99;
    this.answered = false;
    this.next = '';
    this.stations = [...this.stations.slice(-4), this.him];
  }

  private cq = (s: Station) => pick(this.r, [`CQ TEST ${s.call}`, `TEST ${s.call} ${s.call}`, `CQ ${s.call} TEST`]);
  private say(text: string, now: number, delay = between(this.r, 0.2, 0.5)) {
    this.him!.says = text;
    this.him!.at = now + delay;
  }

  sent(text: string, now: number): void {
    this.sending = false;
    const s = this.him;
    if (!s || s.state === 'done') return;
    this.next = '';
    const words = text.toUpperCase().split(/\s+/);
    const reply = `${this.setup.myCall} ${this.exchange(s)}`;
    if (words.some((w) => ['?', 'AGN?', 'NR?'].includes(w))) return this.say(s.state === 'calling' ? this.cq(s) : this.exchange(s), now);
    if (parseMessage(text, this.mine().split(' ').slice(-2)).exchange && s.state !== 'calling') {
      if (s.deaf) {
        s.deaf = false;
        return this.say('AGN?', now);
      }
      s.state = 'done';
      return this.say(`TU ${s.call} TEST`, now);
    }
    if (!words.includes(this.setup.myCall)) return;
    // the more callers, the more often somebody else gets in first
    if (!this.answered && this.r() < (this.setup.callers - 1) / (this.setup.callers + 1)) return this.beaten(now);
    this.answered = true;
    s.state = 'worked';
    this.say(reply, now);
  }

  /** He comes back to another station. Wait for the TU and call again. */
  private beaten(now: number) {
    const s = this.him!;
    this.say(`${callsign(this.r, this.setup.places)} ${this.exchange(s)}`, now);
    this.next = `TU ${s.call} TEST`;
  }
  private next = '';

  tick(now: number): Transmission[] {
    const out = this.neighbours(now);
    const s = this.him;
    if (!s || this.sending || now < s.at || s.state === 'gone') return out;
    out.push({ text: s.says, start: now, wpm: s.wpm, offset: s.offset, level: s.level });
    const end = now + airTime(s.says, s.wpm);
    if (this.next) {
      s.says = this.next;
      this.next = '';
      s.at = end + between(this.r, 2.5, 3.5);
    } else if (s.state === 'done') s.at = Infinity;
    else {
      if (s.state === 'calling') s.says = this.cq(s);
      s.at = end + (s.state === 'calling' ? between(this.r, 3, 5) : between(this.r, 5, 8));
    }
    return out;
  }
}
