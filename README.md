# CW Trainer

[![CI](https://github.com/tristedw/cw-trainer/actions/workflows/ci.yml/badge.svg)](https://github.com/tristedw/cw-trainer/actions/workflows/ci.yml)

A morse code (CW) trainer that runs in the browser. The goal is one app that takes you from no CW at all to working contest pileups, sending and receiving.

![CW Trainer with a CQ drawn as an ink line on paper tape](docs/screenshot.png)

Made by Tristan Edwards, VE7TXK. I'm building it to learn CW myself.

**Early days.** The morse engine works and is tested. The lessons are next.

## What works now

- **Hear any text in CW.** Letters, numbers, punctuation and prosigns. Put a prosign in angle brackets, like `<SK>`, and it gets sent as one run together character.
- **Two speeds.** One for the letters and one for the whole message, so letters can go by at 25 wpm while the gaps give you time to think.
- **Paper tape.** The keying is drawn as it plays, like an old undulator. Letters print after they are sent, so the tape never gives away the next one.
- **Remembers your settings** in browser storage. No account and no server.

## Where it's going

- [ ] **Beginner.** Letters added a few at a time, sending from day one, and the ones you miss coming back more often
- [ ] **Intermediate.** Words, abbreviations, callsigns and full QSOs, with your sending decoded and graded on its timing
- [ ] **Advanced.** A contest simulator in the spirit of [Morse Runner](https://github.com/VE3NEA/MorseRunner), from single callers up to pileups, with noise, fading and interference
- [ ] **Progress** saved in the browser, with export and import

## How it works

```
text -> encode -> schedule -> audio clock -> tone
                          \-> tape
```

**Timing.** Speed is measured with the word PARIS, which is 50 units long: 31 inside the letters and 19 in the gaps between letters and words. Slowing everything down teaches you to count dits, which falls apart once you speed up. So the letters keep their own speed and only those 19 units stretch. This is Farnsworth timing, and the gap works out to:

```
dit = 1.2 / letter wpm
gap = (60 / overall wpm - 31 * dit) / 19
```

Letters get 3 gaps between them and words get 7. The tests send PARIS at a range of speed pairs and check that it lands on the overall speed.

**Audio.** JavaScript timers drift by more than a fast dit can take, so none are used for keying. The whole message goes onto the Web Audio clock before the first dit and the browser's audio thread does the rest. Each edge is a 5 ms raised cosine, since switching a tone on instantly makes a click.

**Tape.** It reads its position from that same audio clock, so what you see can't drift away from what you hear.

## Layout

| Path | What it is |
| --- | --- |
| `src/core` | Morse table, encoder and timing. No browser code in it, so the tests run in node |
| `src/audio` | Plays a schedule through Web Audio |
| `src/ui` | Draws the tape |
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
- [remote-cw-keyer](https://github.com/tristedw/remote-cw-keyer) sends CW to a remote station from a paddle

## License

MIT
