import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  parseSrt, parseVtt, tokenize, alignWords, wordErrorRate, graphemeCount,
  checkCaptions, parseNumericToken, formatEqual, MESSAGES, PROFILES,
} from '../src/index.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const srt = (text, start = '00:00:00,000', end = '00:00:03,000') =>
  `1\n${start} --> ${end}\n${text}\n`;
const align = (a, b) => alignWords(tokenize(a), tokenize(b));

// --- Parsing ---------------------------------------------------------------

test('parses SRT cues with timestamps and lines', () => {
  const cues = parseSrt(srt('Hello <i>world</i>\nsecond line'));
  assert.equal(cues.length, 1);
  assert.equal(cues[0].start, 0);
  assert.equal(cues[0].end, 3);
  assert.deepEqual(cues[0].lines, ['Hello world', 'second line']);
});

test('parses WebVTT, skipping header, NOTE blocks and cue settings', () => {
  const cues = parseVtt(
    'WEBVTT\n\nNOTE a comment\n\ncue-1\n00:00.500 --> 00:02.500 align:center\nनमस्ते\n',
  );
  assert.equal(cues.length, 1);
  assert.equal(cues[0].start, 0.5);
  assert.equal(cues[0].text, 'नमस्ते');
});

// --- Graphemes (known values, verified against Intl.Segmenter) -------------

test('grapheme known values: Devanagari conjuncts count as seen', () => {
  assert.equal(graphemeCount('नमस्ते'), 3); // न म स्ते — 6 code points
  assert.equal(graphemeCount('हिंदी'), 2); // हिं दी
  assert.equal(graphemeCount('श्री'), 1);
  assert.equal(graphemeCount('hello'), 5);
  assert.equal(graphemeCount(''), 0);
});

// --- WER known values -------------------------------------------------------

test('WER: identical text is 0', () => {
  const { counts } = align('the quick brown fox', 'the quick brown fox');
  assert.equal(wordErrorRate(counts, 4), 0);
});

test('WER: one substitution in four words is 0.25', () => {
  const { counts } = align('the quick brown fox', 'the quick red fox');
  assert.deepEqual(counts, { match: 3, sub: 1, del: 0, ins: 0 });
  assert.equal(wordErrorRate(counts, 4), 0.25);
});

test('WER: deletion and insertion counted separately', () => {
  const del = align('one two three four', 'one two four').counts;
  assert.equal(del.del, 1);
  const ins = align('one two four', 'one two three four').counts;
  assert.equal(ins.ins, 1);
  assert.equal(wordErrorRate({ sub: 1, del: 1, ins: 1 }, 10), 0.3);
});

test('normalization v1 folds case, punctuation and contractions', () => {
  const { counts } = align("She did not pay, Priya!", 'she didn\'t pay priya');
  assert.equal(counts.sub + counts.del + counts.ins, 0);
});

// --- Alignment property test (seeded, deterministic) ------------------------

test('property: alignment invariants hold for seeded random word lists', () => {
  let seed = 42;
  const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const vocab = ['a', 'b', 'c', 'd', 'e'];
  for (let trial = 0; trial < 200; trial++) {
    const n = Math.floor(rand() * 12);
    const m = Math.floor(rand() * 12);
    const script = Array.from({ length: n }, () => ({ norm: vocab[Math.floor(rand() * vocab.length)] }));
    const caption = Array.from({ length: m }, () => ({ norm: vocab[Math.floor(rand() * vocab.length)] }));
    const { ops, counts, cost } = alignWords(script, caption);
    assert.equal(counts.del - counts.ins, n - m, `D-I invariant, trial ${trial}`);
    assert.equal(cost, counts.sub + counts.del + counts.ins);
    assert.equal(counts.match + counts.sub + counts.del, n);
    assert.equal(counts.match + counts.sub + counts.ins, m);
    assert.equal(ops.length, counts.match + counts.sub + counts.del + counts.ins);
  }
});

test('normalization keeps Devanagari combining marks (नहीं stays नहीं)', () => {
  assert.deepEqual(tokenize('यह सही नहीं है।').map((t) => t.norm),
    ['यह', 'सही', 'नहीं', 'है']);
});

// --- Critical tokens --------------------------------------------------------

test('malformed grouping $12,00 is NUMBER MISMATCH, not a format note', () => {
  const report = checkCaptions('Priya saved $1,200 today.', srt('Priya saved $12,00 today.'));
  assert.equal(report.ok, false);
  assert.equal(report.critical.length, 1);
  assert.equal(report.critical[0].kind, 'number');
  assert.equal(report.critical[0].cue, 1);
  assert.equal(report.formatNotes.length, 0);
});

test('provably equal formats are notes, not critical: 1200 vs 1,200, twelve vs 12', () => {
  const a = checkCaptions('It costs 1200 rupees.', srt('It costs 1,200 rupees.'));
  assert.equal(a.critical.length, 0);
  assert.equal(a.formatNotes.length, 1);
  const b = checkCaptions('She is twelve years old.', srt('She is 12 years old.'));
  assert.equal(b.critical.length, 0);
  assert.equal(b.formatNotes.length, 1);
  // Indian grouping is valid too.
  const c = checkCaptions('Price 100000 rupees.', srt('Price 1,00,000 rupees.'));
  assert.equal(c.critical.length, 0);
});

test('different values and different currencies are critical', () => {
  assert.equal(checkCaptions('Pay $50 now.', srt('Pay $15 now.')).critical.length, 1);
  assert.equal(checkCaptions('Pay $50 now.', srt('Pay €50 now.')).critical.length, 1);
  assert.equal(checkCaptions('Rate is 5% today.', srt('Rate is 5 today.')).critical.length, 1);
});

test('dropped negation is critical in English, Hindi and Marathi', () => {
  assert.equal(checkCaptions('She did not pay.', srt('She did pay.')).critical[0].kind, 'negation');
  assert.equal(checkCaptions('यह सही नहीं है।', srt('यह सही है।')).critical[0].kind, 'negation');
  assert.equal(checkCaptions('हे बरोबर नाही.', srt('हे बरोबर.')).critical[0].kind, 'negation');
  // An inserted negation flips meaning too.
  assert.equal(checkCaptions('She did pay.', srt('She did not pay.')).critical[0].kind, 'negation');
});

test('proper noun from capitalisation, and glossary word and phrase', () => {
  const name = checkCaptions('We met Priya yesterday.', srt('We met Priyaa yesterday.'));
  assert.equal(name.critical[0].kind, 'name');
  const gloss = checkCaptions('Use caption-verity daily.', srt('Use captionverity daily.'), { glossary: ['caption-verity'] });
  assert.equal(gloss.critical.length, 1);
  const phrase = checkCaptions('Welcome to Mira Road today.', srt('Welcome to Mira today.'), { glossary: ['Mira Road'] });
  assert.ok(phrase.critical.some((c) => c.kind === 'glossary'));
  // Sentence-initial capital is not treated as a name.
  const initial = checkCaptions('Cats sleep all day.', srt('Dogs sleep all day.'));
  assert.equal(initial.critical.length, 0);
});

test('dates and months are critical', () => {
  assert.equal(checkCaptions('Exam on 2026-12-18 ok.', srt('Exam on 2026-12-19 ok.')).critical[0].kind, 'date');
  assert.equal(checkCaptions('It ends in December.', srt('It ends in November.')).critical[0].kind, 'date');
});

test('parseNumericToken grouping validation', () => {
  assert.equal(parseNumericToken('$1,200').groupingValid, true);
  assert.equal(parseNumericToken('$12,00').groupingValid, false);
  assert.equal(parseNumericToken('1,00,000').groupingValid, true);
  assert.equal(parseNumericToken('१,२००').value, 1200); // Devanagari digits
  assert.equal(parseNumericToken('hello'), null);
  assert.equal(formatEqual(tokenize('1200')[0], tokenize('1,200')[0]), true);
});

// --- Profiles ---------------------------------------------------------------

test('profile: CPS uses graphemes, so readable Hindi is not falsely failed', () => {
  // 10 graphemes over 1s = 10 CPS (pass); code points would be ~20 (fail).
  const report = checkCaptions('नमस्ते हिंदी श्री', srt('नमस्ते हिंदी श्री', '00:00:00,000', '00:00:01,000'));
  assert.equal(report.profileIssues.filter((i) => i.type === 'cps').length, 0);
});

test('profile: line length, lines, duration, overlap, wpm', () => {
  const long = checkCaptions('x', srt('this line is far too long for vertical video'));
  assert.ok(long.profileIssues.some((i) => i.type === 'line-length'));
  const manyLines = checkCaptions('x', srt('a\nb\nc\nd'));
  assert.ok(manyLines.profileIssues.some((i) => i.type === 'lines'));
  const short = checkCaptions('x', srt('hi', '00:00:00,000', '00:00:00,200'));
  assert.ok(short.profileIssues.some((i) => i.type === 'duration'));
  const overlap = checkCaptions('a b', '1\n00:00:00,000 --> 00:00:03,000\na\n\n2\n00:00:02,000 --> 00:00:04,000\nb\n');
  assert.ok(overlap.profileIssues.some((i) => i.type === 'overlap'));
  const fast = checkCaptions('x', srt('one two three four five six seven eight nine ten', '00:00:00,000', '00:00:02,000'), { profile: 'bbc' });
  assert.ok(fast.profileIssues.some((i) => i.type === 'wpm'));
  assert.deepEqual(Object.keys(PROFILES).sort(), ['bbc', 'netflix-en', 'vertical']);
});

test('maxWer gate fails only when set', () => {
  const captions = srt('the quick red fox jumps');
  assert.equal(checkCaptions('the quick brown fox jumps', captions).ok, true);
  assert.equal(checkCaptions('the quick brown fox jumps', captions, { maxWer: 0.1 }).ok, false);
});

// --- i18n -------------------------------------------------------------------

test('i18n parity: en/hi/mr carry identical keys, all non-empty', () => {
  const enKeys = Object.keys(MESSAGES.en).sort();
  for (const lang of ['hi', 'mr']) {
    assert.deepEqual(Object.keys(MESSAGES[lang]).sort(), enKeys, lang);
  }
  for (const [lang, table] of Object.entries(MESSAGES)) {
    for (const [key, value] of Object.entries(table)) {
      assert.ok(typeof value === 'string' && value.length > 0, `${lang}.${key}`);
    }
  }
});

// --- CLI exit codes ----------------------------------------------------------

function cli(args) {
  return spawnSync(process.execPath, ['bin/caption-verity.js', ...args], { cwd: root, encoding: 'utf8' });
}

test('CLI: pass example exits 0, CRITICAL MISMATCH example exits 1', () => {
  const pass = cli(['examples/script.txt', 'examples/captions-pass.srt', '--glossary', 'examples/names.txt']);
  assert.equal(pass.status, 0, pass.stderr);
  assert.match(pass.stdout, /CAPTION VERIFIED/);
  const failRun = cli(['examples/script.txt', 'examples/captions.srt', '--glossary', 'examples/names.txt']);
  assert.equal(failRun.status, 1);
  assert.match(failRun.stdout, /NUMBER MISMATCH/);
  assert.match(failRun.stdout, /NEGATION MISMATCH/);
});

test('CLI: --json is parseable and carries segmenter versions', () => {
  const run = cli(['examples/script.txt', 'examples/captions.srt', '--json']);
  assert.equal(run.status, 1);
  const report = JSON.parse(run.stdout);
  assert.equal(report.ok, false);
  assert.equal(report.normalization, 'v1');
  assert.ok(report.segmenter.icu);
  assert.equal(report.critical.length, 2);
});

test('CLI: usage and IO errors exit 2', () => {
  assert.equal(cli([]).status, 2);
  assert.equal(cli(['nope.txt', 'examples/captions.srt']).status, 2);
  assert.equal(cli(['examples/script.txt', 'examples/captions.srt', '--profile', 'nope']).status, 2);
  assert.equal(cli(['examples/script.txt', 'examples/captions.srt', '--lang', 'fr']).status, 2);
  assert.equal(cli(['--help']).status, 0);
});
