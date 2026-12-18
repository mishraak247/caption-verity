# Changelog

All notable changes to CaptionVerity are documented here. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - Unreleased

First public release.

### Added

- CLI: `caption-verity <script.txt> <captions.srt|captions.vtt>` with
  `--profile vertical|netflix-en|bbc`, `--glossary`, `--lang en|hi|mr`,
  `--max-wer`, `--json`; exit codes 0 pass / 1 fail / 2 usage-IO error.
- SRT and WebVTT parsing (tags, NOTE blocks, cue settings handled).
- Wagner-Fischer word alignment; WER with substitutions/deletions/insertions
  mapped to cue numbers and timestamps.
- Critical-token verdict: numbers/money/dates (malformed digit grouping is
  critical; provably equal formats are notes), proper nouns from
  capitalisation plus glossary words/phrases, negations in English, Hindi and
  Marathi (dropped or inserted).
- Grapheme-correct CPS via `Intl.Segmenter` (UAX #29), with ICU/Unicode
  versions named in every report; line-length, lines, duration and overlap
  checks per profile.
- Normalization v1 (named and versioned): NFC, case/punctuation folding with
  combining marks preserved, contraction expansion, Devanagari digit folding.
- Report strings in English, Hindi and Marathi with key-parity tests.
- Library API (`checkCaptions`, `formatReport`, `graphemeCount`, parsers,
  alignment) for embedding in other tools.
- Examples demonstrating a NUMBER MISMATCH + NEGATION MISMATCH failure and a
  passing pair (SRT and WebVTT); zero dependencies, Node >= 18, MIT.
