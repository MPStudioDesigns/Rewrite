export interface WordDiffToken {
  type: "equal" | "added" | "removed";
  value: string;
}

export interface LineDiffRow {
  index: number;
  status: "unchanged" | "modified" | "added" | "removed";
  originalLine: string;
  rewrittenLine: string;
  wordTokens: WordDiffToken[];
  accepted: boolean;
}

/**
 * Computes word-level LCS diff between two lines so songwriters can inspect exact
 * lyric substitutions clearly.
 */
export function diffWords(oldStr: string, newStr: string): WordDiffToken[] {
  if (oldStr === newStr) {
    return oldStr ? [{ type: "equal", value: oldStr }] : [];
  }
  const a = tokenizePreservingSpaces(oldStr);
  const b = tokenizePreservingSpaces(newStr);
  const m = a.length;
  const n = b.length;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i].toLowerCase() === b[j].toLowerCase()) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const raw: WordDiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i].toLowerCase() === b[j].toLowerCase()) {
      raw.push({ type: "equal", value: b[j] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      raw.push({ type: "removed", value: a[i] });
      i++;
    } else {
      raw.push({ type: "added", value: b[j] });
      j++;
    }
  }
  while (i < m) {
    raw.push({ type: "removed", value: a[i++] });
  }
  while (j < n) {
    raw.push({ type: "added", value: b[j++] });
  }

  // Merge adjacent tokens of the same type
  const merged: WordDiffToken[] = [];
  for (const tok of raw) {
    const prev = merged[merged.length - 1];
    if (prev && prev.type === tok.type) {
      prev.value += tok.value;
    } else {
      merged.push({ ...tok });
    }
  }
  return merged;
}

function tokenizePreservingSpaces(str: string): string[] {
  return str.match(/\S+|\s+/g) || [];
}

/**
 * Aligns original and rewritten lyric drafts line-by-line for interactive accept/reject review.
 */
export function buildLineDiff(original: string, rewritten: string): LineDiffRow[] {
  const origLines = original.split(/\r?\n/);
  const nextLines = rewritten.split(/\r?\n/);
  const maxLen = Math.max(origLines.length, nextLines.length);
  const rows: LineDiffRow[] = [];

  for (let i = 0; i < maxLen; i++) {
    const o = origLines[i] ?? "";
    const r = nextLines[i] ?? "";

    let status: LineDiffRow["status"] = "unchanged";
    if (i >= origLines.length) {
      status = "added";
    } else if (i >= nextLines.length) {
      status = "removed";
    } else if (o !== r) {
      status = "modified";
    }

    rows.push({
      index: i,
      status,
      originalLine: o,
      rewrittenLine: r,
      wordTokens: status === "unchanged" ? [{ type: "equal", value: r }] : diffWords(o, r),
      accepted: true,
    });
  }

  return rows;
}

/**
 * Reconstructs the merged lyric text based on per-line accept/reject decisions.
 */
export function assembleAcceptedLyrics(rows: LineDiffRow[]): string {
  const result: string[] = [];
  for (const row of rows) {
    if (row.accepted) {
      if (row.status !== "removed") {
        result.push(row.rewrittenLine);
      }
    } else {
      if (row.status !== "added") {
        result.push(row.originalLine);
      }
    }
  }
  return result.join("\n");
}
