// Wagner–Fischer word alignment (Levenshtein over words).
// Ops: match | sub | del (in script, missing in captions) |
//      ins (extra in captions). Invariant: deletions - insertions =
//      scriptWords - captionWords, and cost = subs + dels + ins.

export function alignWords(scriptTokens, captionTokens) {
  const n = scriptTokens.length;
  const m = captionTokens.length;
  // dp[i][j] = edit cost aligning first i script and first j caption words.
  const dp = Array.from({ length: n + 1 }, (_, i) => {
    const row = new Array(m + 1).fill(0);
    row[0] = i;
    return row;
  });
  for (let j = 0; j <= m; j++) dp[0][j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const cost = scriptTokens[i - 1].norm === captionTokens[j - 1].norm ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j - 1] + cost, // match / substitution
        dp[i - 1][j] + 1, // deletion
        dp[i][j - 1] + 1, // insertion
      );
    }
  }
  const ops = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const cost = scriptTokens[i - 1].norm === captionTokens[j - 1].norm ? 0 : 1;
      if (dp[i][j] === dp[i - 1][j - 1] + cost) {
        ops.push({
          type: cost === 0 ? 'match' : 'sub',
          scriptIndex: i - 1,
          captionIndex: j - 1,
        });
        i--; j--;
        continue;
      }
    }
    if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) {
      ops.push({ type: 'del', scriptIndex: i - 1, captionIndex: j });
      i--;
      continue;
    }
    ops.push({ type: 'ins', scriptIndex: i, captionIndex: j - 1 });
    j--;
  }
  ops.reverse();
  const counts = { match: 0, sub: 0, del: 0, ins: 0 };
  for (const op of ops) counts[op.type]++;
  return { ops, counts, cost: counts.sub + counts.del + counts.ins };
}

/** WER = (S + D + I) / N where N = script words. */
export function wordErrorRate(counts, scriptWords) {
  if (scriptWords === 0) return 0;
  return (counts.sub + counts.del + counts.ins) / scriptWords;
}
