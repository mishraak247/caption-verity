#!/usr/bin/env node
// caption-verity script.txt captions.srt [--profile vertical|netflix-en|bbc]
//          [--glossary names.txt] [--lang en|hi|mr] [--max-wer 0.05] [--json]
// Exit codes: 0 pass · 1 critical/profile/WER fail · 2 usage or IO error.
import { readFileSync } from 'node:fs';
import { checkCaptions, formatReport, PROFILES, SUPPORTED_LANGS } from '../src/index.js';

const VERSION = '0.1.0';
const USAGE = `Usage: caption-verity <script.txt> <captions.srt|captions.vtt> [options]

Checks captions against your approved script: critical numbers, names and
negations must be 100% right, plus WER and reading-speed profile checks.

Options:
  --profile <name>   ${Object.keys(PROFILES).join(' | ')} (default: vertical)
  --glossary <file>  names/terms that must appear exactly (one per line, # = comment)
  --lang <code>      report language: ${SUPPORTED_LANGS.join(' | ')} (default: en)
  --max-wer <0..1>   also fail when word error rate exceeds this
  --json             machine-readable report (for CI)
  --help             this help
  --version          print version

Exit codes: 0 pass, 1 check failed, 2 usage/IO error.`;

function fail(message) {
  console.error(`caption-verity: ${message}`);
  console.error(USAGE);
  process.exit(2);
}

const args = process.argv.slice(2);
const positional = [];
const options = {};
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--help' || arg === '-h') { console.log(USAGE); process.exit(0); }
  if (arg === '--version' || arg === '-v') { console.log(VERSION); process.exit(0); }
  if (arg === '--json') { options.json = true; continue; }
  if (['--profile', '--glossary', '--lang', '--max-wer'].includes(arg)) {
    const value = args[++i];
    if (value === undefined) fail(`${arg} needs a value`);
    options[arg.slice(2)] = value;
    continue;
  }
  if (arg.startsWith('-')) fail(`unknown option: ${arg}`);
  positional.push(arg);
}
if (positional.length !== 2) fail('expected exactly <script.txt> and <captions.srt|.vtt>');
if (options.profile && !PROFILES[options.profile]) {
  fail(`unknown profile "${options.profile}" (choose: ${Object.keys(PROFILES).join(', ')})`);
}
if (options.lang && !SUPPORTED_LANGS.includes(options.lang)) {
  fail(`unknown lang "${options.lang}" (choose: ${SUPPORTED_LANGS.join(', ')})`);
}
let maxWer = null;
if (options['max-wer'] !== undefined) {
  maxWer = Number(options['max-wer']);
  if (!Number.isFinite(maxWer) || maxWer < 0 || maxWer > 1) fail('--max-wer must be between 0 and 1');
}

function read(path, what) {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    console.error(`caption-verity: cannot read ${what} "${path}": ${error.code ?? error.message}`);
    process.exit(2);
  }
}

const [scriptPath, captionPath] = positional;
const scriptText = read(scriptPath, 'script');
const captionText = read(captionPath, 'captions');
let glossary = [];
if (options.glossary) {
  glossary = read(options.glossary, 'glossary')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
}

const report = checkCaptions(scriptText, captionText, {
  profile: options.profile,
  lang: options.lang,
  glossary,
  maxWer,
  filename: captionPath,
});
if (report.scriptWords === 0) {
  console.error('caption-verity: script contains no words');
  process.exit(2);
}
if (report.cues === 0) {
  console.error('caption-verity: no cues found — is this an SRT or WebVTT file?');
  process.exit(2);
}
console.log(options.json ? JSON.stringify(report, null, 2) : formatReport(report));
process.exit(report.ok ? 0 : 1);
