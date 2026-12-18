# Contributing to CaptionVerity

Thanks for helping creators ship captions that match their approved script.

## Ground rules

- **Zero dependencies.** Node >= 18 standard library only. This is a feature:
  the tool must run offline in any CI.
- **No network, no telemetry, no auto-rewrite.** CaptionVerity reports; the creator
  decides. Pull requests that upload user files or silently "fix" words will
  not be merged.
- **Normalization changes are breaking.** WER depends on normalization, so any
  change bumps `NORMALIZATION_VERSION`, updates the README, and lands with
  known-value tests.
- **Every locale stays complete.** Report strings live in `src/i18n.js`; the
  parity test fails unless `en`, `hi` and `mr` (and any new language) carry
  identical, non-empty keys.

## Development

```sh
npm test          # node:test suite
npm run demo      # CRITICAL MISMATCH example (expects exit 1)
npm run demo:pass # passing example (expects exit 0)
```

Add tests for every behaviour change: known-value cases for WER/graphemes,
and a regression test naming the real-world caption that motivated the fix.

## Especially welcome

- New report languages and negation/number-word lists (with a native-speaker
  review note in the PR).
- Caption formats (ASS/SSA, TTML) as parsers in `src/parse.js`.
- Reading-speed profiles backed by a published guideline you can link.

## Pull requests

Keep PRs focused, describe the user-visible change, and note any exit-code or
JSON-schema impact. CI (Node 20 and 22) must pass.
