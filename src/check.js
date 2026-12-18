import { parseCaptions, formatTimestamp } from './parse.js';
import {
  tokenize, classifyToken, formatEqual, normalizeToken, NORMALIZATION_VERSION,
} from './tokens.js';
import { alignWords, wordErrorRate } from './align.js';
import { MESSAGES } from './i18n.js';

// Reading-speed profiles. Values are the widely published defaults named in
// each profile; they are data, not locale assumptions, and every check is
// reported per cue so a creator can judge borderline cases themselves.
export const PROFILES = {
  vertical: {
    label: 'Vertical 9:16 (Shorts/Reels)',
    maxCharsPerLine: 25, maxLines: 3, maxCps: 20,
    minDuration: 5 / 6, maxDuration: 7, maxWpm: null,
  },
  'netflix-en': {
    label: 'Netflix English',
    maxCharsPerLine: 42, maxLines: 2, maxCps: 20,
    minDuration: 5 / 6, maxDuration: 7, maxWpm: null,
  },
  bbc: {
    label: 'BBC',
    maxCharsPerLine: 37, maxLines: 2, maxCps: null,
    minDuration: 5 / 6, maxDuration: 7, maxWpm: 180,
  },
};

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/**
 * Grapheme-cluster count (UAX #29 via Intl.Segmenter) — what a reader sees
 * as one character. नमस्ते is 6 code points but 3 graphemes; counting code
 * points would overstate Hindi CPS ~2x and falsely fail readable cues.
 * Conjunct counts depend on the ICU/Unicode version, so reports name it.
 */
export function graphemeCount(text) {
  let count = 0;
  for (const _ of segmenter.segment(String(text))) count++;
  return count;
}

export function segmenterInfo() {
  return {
    icu: process.versions?.icu ?? 'unknown',
    unicode: process.versions?.unicode ?? 'unknown',
  };
}

const REASON_BY_KIND = {
  number: 'reasonNumber', date: 'reasonDate', negation: 'reasonNegation',
  name: 'reasonName', glossary: 'reasonGlossary',
};

/**
 * Check captions against the approved script.
 * options: { profile='vertical', glossary=[] (strings, phrases allowed),
 *            lang='en', maxWer=null }
 * Returns a plain JSON-serialisable report. `ok` is false when any critical
 * token is wrong, any profile error occurs, or WER exceeds maxWer (if set).
 */
export function checkCaptions(scriptText, captionText, options = {}) {
  const profileName = options.profile ?? 'vertical';
  const profile = PROFILES[profileName];
  if (!profile) throw new Error(`unknown profile: ${profileName}`);
  const lang = options.lang ?? 'en';
  if (!MESSAGES[lang]) throw new Error(`unknown lang: ${lang}`);

  const glossaryPhrases = [];
  const glossaryWords = new Set();
  for (const entry of options.glossary ?? []) {
    const norm = tokenize(entry).map((t) => t.norm);
    if (norm.length === 1) glossaryWords.add(norm[0]);
    else if (norm.length > 1) glossaryPhrases.push({ raw: entry.trim(), norm });
  }

  const scriptTokens = tokenize(scriptText);
  const cues = parseCaptions(captionText, options.filename ?? '');
  const captionTokens = [];
  for (const cue of cues) {
    for (const token of tokenize(cue.text)) {
      captionTokens.push({ ...token, cueIndex: cue.index, cueStart: cue.start, cueEnd: cue.end });
    }
  }

  const { ops, counts } = alignWords(scriptTokens, captionTokens);
  const wer = wordErrorRate(counts, scriptTokens.length);

  const critical = [];
  const formatNotes = [];
  const cueForCaptionIndex = (idx) => {
    const token = captionTokens[Math.min(idx, captionTokens.length - 1)];
    return token
      ? { cue: token.cueIndex, start: token.cueStart, end: token.cueEnd }
      : { cue: null, start: null, end: null };
  };

  for (const op of ops) {
    if (op.type === 'match') continue;
    if (op.type === 'ins') {
      const cap = captionTokens[op.captionIndex];
      const kind = classifyToken(cap, glossaryWords);
      // An inserted number/negation/glossary word changes the meaning even
      // though the script never said it. Inserted capitalised words are not
      // flagged: sentence position in captions is unreliable evidence.
      if (kind && kind !== 'name') {
        critical.push({
          kind, reason: REASON_BY_KIND[kind], ...cueForCaptionIndex(op.captionIndex),
          script: null, caption: cap.raw,
        });
      }
      continue;
    }
    const scriptToken = scriptTokens[op.scriptIndex];
    const kind = classifyToken(scriptToken, glossaryWords);
    if (!kind) continue;
    const cap = op.type === 'sub' ? captionTokens[op.captionIndex] : null;
    const where = cueForCaptionIndex(op.captionIndex);
    if (cap && kind === 'number' && formatEqual(scriptToken, cap)) {
      formatNotes.push({ kind, ...where, script: scriptToken.raw, caption: cap.raw });
      continue;
    }
    critical.push({
      kind, reason: REASON_BY_KIND[kind], ...where,
      script: scriptToken.raw, caption: cap ? cap.raw : null,
    });
  }

  // Multi-word glossary phrases: must appear verbatim (normalized) in captions.
  const captionNorm = captionTokens.map((t) => t.norm).join(' ');
  for (const phrase of glossaryPhrases) {
    if (!` ${captionNorm} `.includes(` ${phrase.norm.join(' ')} `)) {
      critical.push({
        kind: 'glossary', reason: 'reasonGlossary',
        cue: null, start: null, end: null, script: phrase.raw, caption: null,
      });
    }
  }

  const profileIssues = [];
  let previous = null;
  for (const cue of cues) {
    const duration = cue.end - cue.start;
    const graphemes = graphemeCount(cue.text);
    const words = tokenize(cue.text).length;
    const push = (type, detail) => profileIssues.push({
      type, cue: cue.index, start: cue.start, end: cue.end, detail,
    });
    if (duration <= 0) push('duration', `non-positive duration ${duration.toFixed(2)}s`);
    else {
      if (duration < profile.minDuration) {
        push('duration', `${duration.toFixed(2)}s < min ${profile.minDuration.toFixed(2)}s`);
      }
      if (duration > profile.maxDuration) {
        push('duration', `${duration.toFixed(2)}s > max ${profile.maxDuration}s`);
      }
      if (profile.maxCps !== null) {
        const cps = graphemes / duration;
        if (cps > profile.maxCps) {
          push('cps', `${cps.toFixed(1)} graphemes/s > ${profile.maxCps} (${graphemes} graphemes in ${duration.toFixed(2)}s)`);
        }
      }
      if (profile.maxWpm !== null) {
        const wpm = (words / duration) * 60;
        if (wpm > profile.maxWpm) push('wpm', `${Math.round(wpm)} wpm > ${profile.maxWpm}`);
      }
    }
    if (cue.lines.length > profile.maxLines) {
      push('lines', `${cue.lines.length} lines > ${profile.maxLines}`);
    }
    for (const line of cue.lines) {
      const len = graphemeCount(line);
      if (len > profile.maxCharsPerLine) {
        push('line-length', `${len} graphemes > ${profile.maxCharsPerLine}: "${line}"`);
      }
    }
    if (previous && cue.start < previous.end) {
      push('overlap', `starts ${formatTimestamp(cue.start)} before previous cue ends ${formatTimestamp(previous.end)}`);
    }
    previous = cue;
  }

  const maxWer = options.maxWer ?? null;
  const werExceeded = maxWer !== null && wer > maxWer;
  return {
    ok: critical.length === 0 && profileIssues.length === 0 && !werExceeded,
    lang,
    profile: profileName,
    normalization: NORMALIZATION_VERSION,
    segmenter: segmenterInfo(),
    scriptWords: scriptTokens.length,
    captionWords: captionTokens.length,
    cues: cues.length,
    counts,
    wer,
    maxWer,
    werExceeded,
    critical,
    formatNotes,
    profileIssues,
  };
}

export function formatReport(report) {
  const t = MESSAGES[report.lang] ?? MESSAGES.en;
  const pct = (report.wer * 100).toFixed(1);
  const lines = [
    t.title,
    report.ok ? t.pass : t.fail,
    `${t.wer}: ${pct}% (${report.counts.sub} ${t.substitutions}, ` +
      `${report.counts.del} ${t.deletions}, ${report.counts.ins} ${t.insertions} / ` +
      `${report.scriptWords} ${t.words})`,
    `${t.profile}: ${report.profile} · ${t.normalization}: ${report.normalization} · ` +
      `${t.segmenter}: ICU ${report.segmenter.icu}, Unicode ${report.segmenter.unicode}`,
  ];
  const stamp = (item) => {
    const where = item.cue
      ? `${t.cue} ${item.cue} @ ${formatTimestamp(item.start)}`
      : t.cue + ' ?';
    const script = item.script ?? t.missing;
    const caption = item.caption ?? t.missing;
    return `  ${t[item.reason]} ✗ ${where}: ${t.script} "${script}", ${t.caption} "${caption}"`;
  };
  lines.push(`${t.critical}: ${report.critical.length === 0 ? t.none : ''}`.trimEnd());
  for (const item of report.critical) lines.push(stamp(item));
  if (report.formatNotes.length > 0) {
    lines.push(`${t.formatNotes}:`);
    for (const item of report.formatNotes) {
      lines.push(`  ${t.cue} ${item.cue}: "${item.script}" → "${item.caption}"`);
    }
  }
  lines.push(`${t.profileIssues}: ${report.profileIssues.length === 0 ? t.none : ''}`.trimEnd());
  for (const issue of report.profileIssues) {
    lines.push(`  ${t.cue} ${issue.cue} @ ${formatTimestamp(issue.start)} [${issue.type}] ${issue.detail}`);
  }
  return lines.join('\n');
}

export { normalizeToken };
