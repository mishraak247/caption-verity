// SRT / WebVTT parsing. Zero dependencies, no network, no locale assumptions:
// timestamps are parsed as plain numbers, never via Date (no timezone math).

const TIME_RE = /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/;
const SHORT_TIME_RE = /(\d{1,2}):(\d{2})[,.](\d{1,3})/;

export function parseTimestamp(text) {
  const t = String(text).trim();
  let m = t.match(TIME_RE);
  if (m) {
    return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) +
      Number(m[4].padEnd(3, '0')) / 1000;
  }
  m = t.match(SHORT_TIME_RE);
  if (m) {
    return Number(m[1]) * 60 + Number(m[2]) + Number(m[3].padEnd(3, '0')) / 1000;
  }
  return null;
}

export function formatTimestamp(seconds) {
  if (!Number.isFinite(seconds)) return '--:--:--.---';
  const ms = Math.round(seconds * 1000);
  const h = Math.floor(ms / 3600000);
  const min = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const mmm = ms % 1000;
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return `${pad(h)}:${pad(min)}:${pad(s)}.${pad(mmm, 3)}`;
}

function stripTags(line) {
  return line
    .replace(/<[^>]*>/g, '') // <i>, <font ...>, <c.class>, timestamps
    .replace(/\{\\[^}]*\}/g, '') // ASS-style override blocks some SRTs carry
    .trim();
}

function parseBlocks(text, { vtt }) {
  const clean = String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const blocks = clean.split(/\n{2,}/);
  const cues = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim() !== '');
    if (lines.length === 0) continue;
    if (vtt && /^WEBVTT\b/.test(lines[0])) {
      lines.shift();
      if (lines.length === 0) continue;
    }
    if (vtt && /^(NOTE|STYLE|REGION)\b/.test(lines[0])) continue;
    const timeIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeIdx === -1) continue;
    const [startPart, endPart] = lines[timeIdx].split('-->');
    const start = parseTimestamp(startPart);
    // VTT cue settings (align:, position:, ...) follow the end time.
    const end = parseTimestamp((endPart || '').trim().split(/\s+/)[0]);
    if (start === null || end === null) continue;
    const textLines = lines.slice(timeIdx + 1).map(stripTags).filter(Boolean);
    cues.push({
      index: cues.length + 1,
      start,
      end,
      lines: textLines,
      text: textLines.join(' '),
    });
  }
  return cues;
}

export function parseSrt(text) {
  return parseBlocks(text, { vtt: false });
}

export function parseVtt(text) {
  return parseBlocks(text, { vtt: true });
}

/** Detect format from content (or filename hint) and parse. */
export function parseCaptions(text, filename = '') {
  const head = String(text).replace(/^\uFEFF/, '').trimStart();
  if (/^WEBVTT\b/.test(head) || /\.vtt$/i.test(filename)) return parseVtt(text);
  return parseSrt(text);
}
