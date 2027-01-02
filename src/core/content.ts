import { between, pick, pickWeighted, type Random } from './random';

// Short words first, since those are what the early lessons can spell.
const WORDS = `
TEA EAT ATE TEN NET ANT TAN NEAT ANTENNA TENT NEAT EATEN TAT NAN
IS IT IN ON NO SO TO AS AT AN SIT SET SEA SON ONE TOE NOT NOTE STONE STATION SEASON TONE NOISE NINE SEEN SENT EAST INTO
THE HE HER HAD HAND HEAR HEARD READ READS RED ROAD RADIO TRADE HARD HEAD THERE THIS THAT THEN THESE THOSE OTHER SHORT SHORE STORE START STAR STORM RAIN TRAIN TREE THREE EAR EARTH HEART HOT OR ARE OUR SEND SENDS DID DONE SAND SIDE IDEA DOOR ORDER
ALL CALL CALLS CAN COLD COULD CLEAR CLUB COAST COUNT CLOUD SOUND LOUD LAST LATE LINE LONE LOCAL SCHOOL SUN US USE USUAL OUT CODE COIL COAT LAND ISLAND HILL HOLD HOUSE HOUR TOUCH LUNCH LETTER CIRCLE
ME MY MAN MOST MORE MAST TIME HOME FROM FOR FOUR FIRST FULL FIELD FAR WE WAS WAY WILL WITH WIND WIRE WARM WATER WATTS WEST WEATHER WHO WHEN WHAT WHERE WHICH WORK WORD WORDS WORLD WINTER SUMMER SLOW FAST FAR SNOW FOREST FIRE FARM FLOOR FILTER METER
YOU YOUR YES YEAR DAY DAYS MANY ANY PLAY PEOPLE POWER PART PLACE PLEASE PAPER COPY CITY PARTY HAPPY GO GOOD GET GIVE GREAT GROUND GROUP GIRL AGE NIGHT LIGHT RIGHT HIGH SIGNAL SPRING LONG LARGE ENGLISH THING THINGS STRONG AGAIN PHONE UP TYPE
BE BY BUT BIG BACK BAND BEST BEAM BOTH BOOK BOAT BOY BETWEEN BLACK BLUE VERY VOICE VALLEY HAVE EVERY EVEN EVER OVER RIVER RECEIVE SEVEN FIVE GIVE LIVE LEAVE KEY KEYER KNOW KIND KEEP TAKE MAKE LIKE LOOK BREAK WEEK WALK THINK THANK THANKS ASK NUMBER BEFORE BUILD ABOUT ABOVE NEVER
JUST JOB JULY JUNE JOIN SIX MIX NEXT BOX EXTRA EXAM FOX TAX QUICK QUIET QUITE QUAD QUESTION ZERO ZONE ZOO SIZE PRIZE FREEZE
`.trim().split(/\s+/);
const ALL_WORDS = [...new Set(WORDS)];

/** What an abbreviation means, shown after it has been copied. */
export const SHORTHAND: Readonly<Record<string, string>> = {
  CQ: 'calling anyone', DE: 'from', K: 'go ahead', R: 'received', TU: 'thank you', TNX: 'thanks',
  FB: 'fine business, great', UR: 'your, or you are', RST: 'signal report', '5NN': '599 with the nines cut short',
  HW: 'how do you copy', CPY: 'copy', NAME: 'name', QTH: 'location', WX: 'weather', RIG: 'radio', ANT: 'antenna',
  PWR: 'power', GM: 'good morning', GA: 'good afternoon', GE: 'good evening', OM: 'old man, any operator',
  YL: 'woman operator', HR: 'here', ES: 'and', AGN: 'again', PSE: 'please', BK: 'break, back to you',
  CUL: 'see you later', '73': 'best regards', QRL: 'is this frequency busy', QRM: 'interference from other stations',
  QRN: 'static', QSB: 'fading', QRP: 'low power', QRO: 'high power', QRS: 'send slower', QRQ: 'send faster',
  QRT: 'closing down', QRZ: 'who is calling me', QSL: 'confirmed', QSO: 'a contact', QSY: 'change frequency',
  TEST: 'contest', NR: 'number', DX: 'distance, far away station', CL: 'closing', GL: 'good luck', VY: 'very',
  ABT: 'about', NW: 'now', SRI: 'sorry', GUD: 'good', SIG: 'signal',
};

const NAMES = 'BOB TOM JIM AL ED JOE DAVE MIKE STEVE ANN SUE LEE RON DAN KEN PAUL MARK BILL RICK GREG PETE JOHN JACK ERIC HANS OLAF YURI MARIA CARL FRED'.split(' ');
const TOWNS = 'DENVER BOSTON DALLAS MIAMI TORONTO CALGARY HALIFAX VICTORIA KELOWNA VERNON REGINA TUCSON SEATTLE BOISE RENO OSLO TOKYO LONDON PARIS PRAGUE ATHENS MADRID'.split(' ');
const RIGS = ['K3', 'K4', 'KX2', 'KX3', 'IC7300', 'IC705', 'FT450', 'FT991', 'TS590', 'QMX'];
const ANTENNAS = ['DIPOLE', 'VERTICAL', 'YAGI', 'LOOP', 'EFHW', 'LONG WIRE', 'HEXBEAM'];
const WEATHER = ['SUNNY', 'RAIN', 'SNOW', 'CLOUDY', 'WINDY', 'FOG', 'CLEAR'];

// prefix and roughly how often it turns up in a contest heard from here
const PREFIXES: [string, number][] = [
  ['K', 9], ['W', 9], ['N', 8], ['AA', 2], ['AB', 1], ['AC', 1], ['KA', 1], ['KB', 2], ['KC', 2], ['KD', 2],
  ['KE', 1], ['NA', 1], ['NN', 1], ['WA', 2], ['WB', 2], ['VE', 6], ['VA', 3], ['VY', 1], ['XE', 1],
  ['JA', 4], ['JH', 2], ['JR', 1], ['DL', 4], ['DK', 2], ['DJ', 1], ['G', 2], ['M', 1], ['GM', 1], ['F', 2],
  ['I', 1], ['IK', 2], ['EA', 2], ['CT', 1], ['ON', 1], ['PA', 2], ['SM', 2], ['LA', 1], ['OH', 2], ['OZ', 1],
  ['SP', 2], ['OK', 2], ['OM', 1], ['HA', 2], ['YO', 1], ['LZ', 1], ['S5', 2], ['9A', 1], ['YT', 1], ['UR', 1],
  ['UA', 2], ['LY', 1], ['ES', 1], ['PY', 2], ['LU', 1], ['CE', 1], ['VK', 2], ['ZL', 1], ['KH6', 1], ['KL7', 1],
  ['ZS', 1], ['HL', 1], ['BY', 1], ['9V', 1], ['4X', 1],
];
const COUNTRIES: Record<string, string> = {
  VE: 'Canada', VA: 'Canada', VY: 'Canada', XE: 'Mexico', JA: 'Japan', JH: 'Japan', JR: 'Japan', DL: 'Germany', DK: 'Germany', DJ: 'Germany',
  G: 'England', M: 'England', GM: 'Scotland', F: 'France', I: 'Italy', IK: 'Italy', EA: 'Spain', CT: 'Portugal', ON: 'Belgium', PA: 'Netherlands',
  SM: 'Sweden', LA: 'Norway', OH: 'Finland', OZ: 'Denmark', SP: 'Poland', OK: 'Czechia', OM: 'Slovakia', HA: 'Hungary', YO: 'Romania', LZ: 'Bulgaria',
  S5: 'Slovenia', '9A': 'Croatia', YT: 'Serbia', UR: 'Ukraine', UA: 'Russia', LY: 'Lithuania', ES: 'Estonia', PY: 'Brazil', LU: 'Argentina', CE: 'Chile',
  VK: 'Australia', ZL: 'New Zealand', KH6: 'Hawaii', KL7: 'Alaska', ZS: 'South Africa', HL: 'South Korea', BY: 'China', '9V': 'Singapore', '4X': 'Israel',
};
/** Everywhere a made up station can be from. */
export const ALL_COUNTRIES = [...new Set([...Object.values(COUNTRIES), 'United States'])].sort();

export function countryOf(call: string): string {
  for (let n = 3; n > 0; n--) if (COUNTRIES[call.slice(0, n)]) return COUNTRIES[call.slice(0, n)];
  return 'United States';
}

const STATES = 'AL AZ AR CA CO CT DE FL GA ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ');
const PROVINCES = 'BC AB SK MB ON QC NB NS PE NL'.split(' ');
/** State or province, or DX from anywhere else. */
export function regionFor(call: string, r: Random): string {
  const country = countryOf(call);
  if (country === 'Hawaii') return 'HI';
  if (country === 'Alaska') return 'AK';
  return country === 'United States' ? pick(r, STATES) : country === 'Canada' ? pick(r, PROVINCES) : 'DX';
}
export const someName = (r: Random) => pick(r, NAMES);

/** Any word this long. */
export const wordOf = (length: number, r: Random): string => pick(r, ALL_WORDS.filter((w) => w.length === length));

/** One word per day, the same for everybody. */
export function wordOfTheDay(r: Random): string {
  return pick(r, ALL_WORDS.filter((w) => w.length >= 4 && w.length <= 6));
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const DIGITS = '0123456789';
/** Random characters that spell nothing. */
export const randomGroup = (chars: readonly string[], length: number, r: Random): string => Array.from({ length }, () => pick(r, chars)).join('');
export const letterGroup = (length: number, r: Random): string => randomGroup([...LETTERS], length, r);

// the ones people mix up, by sound
const CLOSE = ['EISH5', 'TMO0', 'AUV4', 'NDB6', 'RLFP', 'WJ1', 'KCYQ', 'GZ7', 'X/=', '3V2U', '89'];
/** The same text with a letter or two swapped for one that sounds like it. */
export function lookalike(text: string, r: Random): string {
  const out = [...text];
  for (let n = r() < 0.6 ? 1 : 2; n > 0; n--) {
    const i = Math.floor(r() * out.length);
    const set = /\d/.test(out[i]) ? DIGITS : LETTERS;
    if (!set.includes(out[i])) continue;
    const near = CLOSE.filter((s) => s.includes(out[i])).join('');
    out[i] = pick(r, [...(r() < 0.75 ? near : set)].filter((c) => set.includes(c)).concat(out[i]));
  }
  return out.join('');
}

/** CQ zone for countries that only have one. */
const ZONES: Record<string, number> = {
  Mexico: 6, Japan: 25, 'South Korea': 25, China: 24, Singapore: 28, Israel: 20, Australia: 30, 'New Zealand': 32, Hawaii: 31, Alaska: 1, 'South Africa': 38,
  Brazil: 11, Argentina: 13, Chile: 12, Italy: 15, Finland: 15, Poland: 15, Czechia: 15, Slovakia: 15, Hungary: 15, Slovenia: 15, Croatia: 15, Serbia: 15,
  Lithuania: 15, Estonia: 15, Ukraine: 16, Russia: 16, Romania: 20, Bulgaria: 20,
};
// by call area, 0 to 9. The big states that straddle two go with most of their hams.
const US_ZONES = [4, 5, 5, 5, 5, 4, 3, 3, 4, 4];
const CANADA_ZONES = [1, 5, 5, 4, 4, 4, 4, 3, 1, 5];
export function zoneOf(call: string): number {
  const country = countryOf(call);
  const area = Number(/\d/.exec(call.slice(1))?.[0] ?? 0);
  return country === 'United States' ? US_ZONES[area] : country === 'Canada' ? CANADA_ZONES[area] : (ZONES[country] ?? 14);
}

/** Where the made up stations come from. */
export type Places = 'all' | 'na' | 'eu' | 'pacific';
const NORTH_AMERICA = ['United States', 'Canada', 'Mexico', 'Hawaii', 'Alaska'];
const PACIFIC = ['Japan', 'South Korea', 'China', 'Singapore', 'Australia', 'New Zealand', 'Hawaii', 'Alaska'];
const ELSEWHERE = ['Israel', 'South Africa', 'Brazil', 'Argentina', 'Chile'];
function isFrom(prefix: string, places: Places): boolean {
  const country = countryOf(prefix);
  if (places === 'na') return NORTH_AMERICA.includes(country);
  if (places === 'pacific') return PACIFIC.includes(country);
  return places === 'all' || ![...NORTH_AMERICA, ...PACIFIC, ...ELSEWHERE].includes(country);
}

export function callsign(r: Random, places: Places = 'all'): string {
  const [prefix] = pickWeighted(r, places === 'all' ? PREFIXES : PREFIXES.filter(([p]) => isFrom(p, places)), (p) => p[1]);
  // S5, KH6 and friends already carry their digit
  const digit = /[A-Z]\d$/.test(prefix) ? '' : String(Math.floor(r() * 10));
  const length = prefix.length === 1 ? pickWeighted(r, [1, 2, 3], (n) => [1, 4, 4][n - 1]) : pickWeighted(r, [1, 2, 3], (n) => [2, 4, 5][n - 1]);
  let suffix = '';
  for (let i = 0; i < length; i++) suffix += pick(r, [...LETTERS]);
  return prefix + digit + suffix;
}

/** The part that counts as a multiplier, like VE7 or DL1. */
export function prefixOf(call: string): string {
  return /^(.+\d)[A-Z]+$/.exec(call.split('/')[0])?.[1] ?? call;
}

/** Words that can be spelled with these letters, leaning on the new ones. */
export function wordsFrom(known: readonly string[], focus: readonly string[] = []): string[] {
  const letters = new Set(known);
  const spellable = ALL_WORDS.filter((w) => [...w].every((c) => letters.has(c)));
  const fresh = spellable.filter((w) => focus.some((c) => w.includes(c)));
  return fresh.length >= 6 ? fresh : spellable;
}

export const cut = (n: string) => n.replace(/0/g, 'T').replace(/9/g, 'N');
/** Reads cut numbers back, 5NN is 599 and TT1 is 001. */
export const uncut = (n: string) => n.toUpperCase().replace(/[TO]/g, '0').replace(/N/g, '9').replace(/A/g, '1');

const number = (r: Random) => String(Math.floor(between(r, 1, 10 ** Math.ceil(between(r, 0, 4))))).padStart(3, '0');

export type TextKind = 'words' | 'shorthand' | 'calls' | 'numbers' | 'phrases' | 'exchanges' | 'letters' | 'digits' | 'mixed' | 'prefixes' | 'names' | 'towns';

const PHRASES: ((r: Random) => string)[] = [
  (r) => `NAME HR IS ${pick(r, NAMES)}`,
  (r) => `QTH ${pick(r, TOWNS)}`,
  (r) => `UR RST 5${pick(r, ['5', '6', '7', '8', '9'])}9`,
  (r) => `RIG IS ${pick(r, RIGS)}`,
  (r) => `ANT IS ${pick(r, ANTENNAS)}`,
  (r) => `WX ${pick(r, WEATHER)} ES ${pick(r, ['COLD', 'WARM', 'HOT'])}`,
  (r) => `TNX FER CALL ${pick(r, NAMES)}`,
  (r) => `PWR ${pick(r, ['5', '10', '50', '100', '500'])} W`,
  () => 'PSE QRS',
  () => 'HW CPY?',
  (r) => `${pick(r, ['GM', 'GA', 'GE'])} OM ${pick(r, NAMES)}`,
  (r) => `CQ CQ DE ${callsign(r)} K`,
  () => 'TNX FB QSO 73',
  () => 'QRL?',
];

export function makeText(kind: TextKind, r: Random, words: readonly string[] = ALL_WORDS): string {
  switch (kind) {
    case 'words': return pick(r, words);
    case 'shorthand': return pick(r, Object.keys(SHORTHAND));
    case 'calls': return callsign(r);
    case 'numbers': return number(r);
    case 'letters': return randomGroup([...LETTERS], 5, r);
    case 'digits': return randomGroup([...DIGITS], 5, r);
    case 'mixed': return randomGroup([...LETTERS, ...DIGITS], 5, r);
    case 'prefixes': return prefixOf(callsign(r));
    case 'names': return pick(r, NAMES);
    case 'towns': return pick(r, TOWNS);
    case 'phrases': return pick(r, PHRASES)(r);
    case 'exchanges': return `5NN ${r() < 0.5 ? cut(number(r)) : number(r)}`;
  }
}

export interface Qso {
  text: string;
  answers: { call: string; report: string; name: string; town: string };
}

export function makeQso(r: Random, myCall: string): Qso {
  const call = callsign(r);
  const name = pick(r, NAMES);
  const town = pick(r, TOWNS);
  const report = `5${pick(r, ['5', '6', '7', '8', '9'])}9`;
  const extra = pick(r, [
    `RIG ${pick(r, RIGS)} ANT ${pick(r, ANTENNAS)}`,
    `WX ${pick(r, WEATHER)}`,
    `PWR ${pick(r, ['5', '50', '100'])} W`,
  ]);
  return {
    text: `${myCall} DE ${call} = ${pick(r, ['GM', 'GA', 'GE'])} TNX FER CALL = UR RST ${report} ${report} = NAME ${name} ${name} = QTH ${town} ${town} = ${extra} = HW? + ${myCall} DE ${call} K`,
    answers: { call, report, name, town },
  };
}
