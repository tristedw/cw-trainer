# CW Trainer

[![CI](https://github.com/tristedw/cw-trainer/actions/workflows/ci.yml/badge.svg)](https://github.com/tristedw/cw-trainer/actions/workflows/ci.yml)

A morse code (CW) trainer that plays like a game and runs in the browser. It starts with four letters and ends with you running a contest pileup, sending and receiving.

**[Try it at tristedw.ca/cw-trainer](https://tristedw.ca/cw-trainer/)**

![Home page with the next lesson on the display and the whole course below](docs/screenshot.png)

Made by Tristan Edwards, VE7TXK. I built it to learn CW myself.

## What's in it

**Course.** 32 lessons in three stages.

| Stage | What you do |
| --- | --- |
| Beginner | Every letter, number and the punctuation you need. The first lessons are only listening, then you start sending |
| Intermediate | Words, abbreviations, callsigns and whole contacts, 12 to 18 wpm |
| Advanced | Exchanges, fast callsigns, a park activation, pileups and a ten minute contest at 28 wpm |

**Progress.** Every letter has a meter to fill, and quick answers fill it faster. Stars for clean runs, challenges that start over after three misses, XP, ranks, a daily goal, a streak, badges and countries to collect.

**Drills.** Weak letters, weak numbers, letter and number groups, words, callsigns, prefixes, names, shorthand and your own text. What you miss comes back more often.

**Games.** Falling letters, the same by key, a one minute sprint, a callsign climb and a word of the day that gets faster each time you get it. Match pairs by ear, repeat a growing string, pick the right call out of four close ones, find the square, spot the odd one out, or hit the button when your letter goes by.

**Contest.** Call CQ and work whoever answers, or tune around and answer theirs. Watch one contact first if it's all new. A strip shows which part you're on. One big button always says what it's about to send, and the first two contacts are captioned. Trade numbers, zones, states, power, names or just calls. Get a call or number wrong and it shows yours next to theirs with the difference marked. Press enter on half a call and keep typing, the rest goes out as you type it. Set the speed, callers, signals, filter, noise, fading and interference. Stations only send what they need to, get impatient, and repeat when asked. Trade serial numbers, parks reports or names, from the keyboard or by sending it yourself.

**Your own.** Listening, sending, games and contests all have a custom page with every setting on it. Pick the letters, type your own words, set the speeds and lengths, then save it under a name.

**Sending.** One key for dit and one for dah. That's the left and right arrows on a keyboard and two big buttons on a phone. Tap for one, hold to keep them coming like an electronic keyer, squeeze both to alternate. The speed slider sits right under them. It sends exactly what you key and checks the letter after. Plug in the [remote keyer](https://github.com/tristedw/remote-cw-keyer) and a real paddle works everywhere the two keys do. Nothing is graded on timing, the first two slips on a letter are free, and in a word you can just send the letter again.

**Settings.** Volume for the band and your own sidetone, pitch, letter and overall speed, light, dark and high contrast colours, text size, extra answer time, and a lamp or vibration that follows the tone.

Progress stays in your browser, with export and import. There is no account or server, and it works offline after the first visit.

## How it works

```
text -> encode -> schedule -> audio clock -> tone
                          \-> display
```

**Timing.** Speed is measured with the word PARIS, which is 50 units long: 31 inside the letters and 19 in the gaps between letters and words. Slowing everything down teaches you to count dits, which falls apart once you speed up. So the letters keep their own speed and only those 19 units stretch. This is Farnsworth timing, and the gap works out to:

```
dit = 1.2 / letter wpm
gap = (60 / overall wpm - 31 * dit) / 19
```

Letters get 3 gaps between them and words get 7. The tests send PARIS at a range of speed pairs and check that it lands on the overall speed.

**Audio.** JavaScript timers drift by more than a fast dit can take, so none are used for keying. The whole message goes onto the Web Audio clock before the first dit and the browser's audio thread does the rest. Each edge is a 5 ms raised cosine, since switching a tone on instantly makes a click.

**Reading your sending.** The key never waits for the right dit or dah, it sends what you press. Knowing which letter was asked for only helps to find where one ends, so letters can run together or drag without being misread. In a contest by hand, the other station answers what you really sent.

**Paddle.** The remote keyer sends key down and up over USB serial, which Chrome and Edge can read after you press Connect paddle once. Without that, its keyboard codes still get read in any browser, just with no tone from the page. The port is let go when the tab is hidden, and the keyer goes back to keying the radio as soon as another window is in front.

**Contest.** The simulator has no audio or page code in it. It takes text and the time, and gives back who sends what and when. Random choices come from a seeded generator, so a whole run can be replayed in a test.

**Display.** The dits and dahs light up from that same audio clock, so what you see can't drift away from what you hear.

## Layout

| Path | What it is |
| --- | --- |
| `src/core` | Morse table, timing, course, sending, contest, XP and progress. No browser code in it, so the tests run in node |
| `src/audio` | Tone playback, sidetone, band noise and game sounds |
| `src/ui` | Pages, drills, games and the display |
| `public/sw.js` | Keeps it working offline |
| `src/settings.ts` | Saved settings, checked on the way in |
| `test` | Tests for the core and settings |

TypeScript and Vite, with nothing at runtime but the Poppins font, which is bundled.

## Run it

```
npm install
npm run dev
```

```
npm test         # tests
npm run build    # type check and build to dist/
```

## Related

- [cw-decoder](https://github.com/tristedw/cw-decoder) decodes CW off the air in the browser
- [remote-cw-keyer](https://github.com/tristedw/remote-cw-keyer) sends CW to a remote station from a paddle, and plugs in here too

## Thanks

The contest owes a lot to [Morse Runner](https://github.com/VE3NEA/MorseRunner) by VE3NEA, and the meters to Morse Mania. None of their code is used here.

## License

MIT
