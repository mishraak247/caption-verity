# CaptionVerity — caption-vs-script checker: critical numbers, names and negations must be 100% right

[![CI](https://github.com/mishraak247/caption-verity/actions/workflows/ci.yml/badge.svg)](https://github.com/mishraak247/caption-verity/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Node >=18](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](package.json)
[![Zero dependencies](https://img.shields.io/badge/dependencies-0-blue.svg)](package.json)

Auto-captions mangle proper nouns first, then numbers, dates and prices — and a
misheard digit still reads as a fluent sentence, so nothing catches it. Generic
caption QA tools check reading speed and line length; they never compare the
captions against what you actually meant to say.

**CaptionVerity checks an SRT/WebVTT caption file against your approved script.**
Overall word error rate is reported, but it is secondary: numbers/money/dates,
proper nouns and negations get a separate must-be-100% verdict.

![CaptionVerity demo output](docs/demo.svg)

## Try it in one command

```sh
git clone https://github.com/mishraak247/caption-verity.git && cd caption-verity && node bin/caption-verity.js examples/script.txt examples/captions.srt --glossary examples/names.txt
```

Real output (the example captions deliberately contain two critical errors):

```text
CaptionVerity — caption-vs-script check
CRITICAL MISMATCH ✗ — critical or profile errors found
Word error rate (WER): 11.8% (1 substitutions, 1 deletions, 0 insertions / 17 script words)
Profile: vertical · Normalization: v1 · Grapheme segmenter: ICU 78.3, Unicode 17.0
Critical errors (must be zero):
  NUMBER MISMATCH ✗ cue 1 @ 00:00:00.000: script "$1,200", caption "$12,00"
  NEGATION MISMATCH ✗ cue 2 @ 00:00:02.600: script "not", caption "(missing)"
Profile issues: none
```

Exit code `1`. The passing pair (`examples/captions-pass.srt`, also as
`.vtt`) prints `CAPTION VERIFIED ✓ — critical tokens 100% right` and exits `0`.
Note the WER above: 11.8% looks tolerable, yet the price is unreadable and a
"not" vanished, flipping the meaning. That gap is the whole point.

## Usage

```sh
node bin/caption-verity.js <script.txt> <captions.srt|captions.vtt> [options]
```

| Option | Meaning |
| --- | --- |
| `--profile vertical\|netflix-en\|bbc` | Reading-speed profile (default `vertical`) |
| `--glossary names.txt` | Names/terms that must appear exactly, one per line (`#` = comment); phrases allowed |
| `--lang en\|hi\|mr` | Report language — English, Hindi, Marathi (default `en`) |
| `--max-wer 0.05` | Also fail when word error rate exceeds this |
| `--json` | Machine-readable report for CI |
| `--help`, `--version` | Help / version |

Exit codes are CI-ready: `0` pass, `1` critical/profile/WER failure,
`2` usage or IO error.

```yaml
# GitHub Actions gate: captions must match the approved script
- run: node caption-verity/bin/caption-verity.js script.txt captions.srt --glossary names.txt --json
```

## What it checks

- **Critical tokens (must be zero errors)**
  - Numbers, money, percentages and dates — including malformed digit
    grouping (`$12,00` is critical: a reader cannot tell the value), while
    provably equal formats (`1200` vs `1,200`, `twelve` vs `12`, Indian
    grouping `1,00,000`, Devanagari digits `१,२००`) are reported as
    format-only notes, not errors.
  - Proper nouns, detected from script capitalisation plus your glossary
    (essential for scripts without letter case, e.g. Devanagari).
  - Negations in English, Hindi and Marathi (Devanagari and romanised) —
    dropped *or inserted*, since both flip the meaning.
- **Word error rate** via Wagner–Fischer word alignment, with
  substitutions/deletions/insertions mapped back to cue numbers and
  timestamps.
- **Reading-speed profiles** (below): grapheme-correct characters per
  second, line length, lines per cue, min/max duration, cue overlaps.

### Grapheme-correct CPS

Characters are counted as grapheme clusters (UAX #29, `Intl.Segmenter`) —
what a reader sees as one character. `नमस्ते` is 6 code points but 3
graphemes; counting code points overstates Hindi CPS roughly 2× and falsely
fails readable cues. Conjunct counts depend on the ICU/Unicode version, so
every report names the segmenter version it used.

### Profiles

| Profile | Max graphemes/line | Max lines | Speed limit | Duration |
| --- | --- | --- | --- | --- |
| `vertical` (9:16 Shorts/Reels) | 25 | 3 | 20 graphemes/s | 0.83–7 s |
| `netflix-en` | 42 | 2 | 20 graphemes/s | 0.83–7 s |
| `bbc` | 37 | 2 | 180 wpm | 0.83–7 s |

## Library API

```js
import { checkCaptions, formatReport, graphemeCount } from 'caption-verity';

const report = checkCaptions(scriptText, captionText, {
  profile: 'vertical',      // 'vertical' | 'netflix-en' | 'bbc'
  glossary: ['Priya', 'Mira Road'],
  lang: 'en',               // 'en' | 'hi' | 'mr'
  maxWer: 0.05,             // optional
});
console.log(report.ok, report.wer, report.critical);
console.log(formatReport(report));
graphemeCount('नमस्ते'); // 3
```

Also exported: `parseSrt`, `parseVtt`, `parseCaptions`, `tokenize`,
`alignWords`, `wordErrorRate`, `classifyToken`, `parseNumericToken`,
`formatEqual`, `PROFILES`, `MESSAGES`, `NORMALIZATION_VERSION`.

### Normalization v1

WER depends on normalization, so it is named and versioned. **v1:** Unicode
NFC, case folded, surrounding punctuation stripped (combining marks kept —
`नहीं` stays `नहीं`), a small contraction table expanded (`don't` → `do not`),
Devanagari digits folded. Digit-grouping / number-word / currency-format
differences are format-only when values are provably equal and grouping is
valid; otherwise critical.

## Honest limits

- CaptionVerity cannot hear audio. **Your script is ground truth** — if the script
  itself is wrong, or the speaker departed from it, the report reflects that.
- It suggests nothing and rewrites nothing; the creator approves every fix.
- Multi-token number phrases (`twelve hundred`) are compared token by token.
- Proper-noun detection from capitalisation misses sentence-initial names;
  the glossary covers those.
- Grapheme count is not reading difficulty; profile limits are published
  defaults, not laws. Every issue is reported per cue so you can judge.
- No upload, no network, no telemetry. Zero dependencies, Node ≥ 18.

## Development

```sh
npm test        # node:test — WER/grapheme known values, seeded property
                # tests, i18n key parity, CLI exit codes
npm run demo    # the CRITICAL MISMATCH example above (expects exit 1)
npm run demo:pass
```

## Roadmap

- [ ] ASS/SSA input, TTML input
- [ ] Multi-token number-phrase equivalence (`twelve hundred` = `1,200`)
- [ ] More report languages (contributions welcome — see below)
- [ ] Config file for custom profiles
- [ ] npm publish (`npx caption-verity …`)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). New report languages and negation
lists are especially welcome — parity tests keep every locale complete.
Please also read the [Code of Conduct](CODE_OF_CONDUCT.md) and
[Security Policy](SECURITY.md). Release history: [CHANGELOG.md](CHANGELOG.md).

## Topics

`captions` `subtitles` `srt` `webvtt` `wer` `accessibility` `video` `cli`
`hindi` `marathi` `devanagari` `qa` `shorts` `reels` `creator-tools`

## License

[MIT](LICENSE)
