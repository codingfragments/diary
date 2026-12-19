// Pure TypeScript unified line-diff generator for Typst template & crafted page changes.
// Works identically in Homebrew/user-home installs and git repo mode with zero external binaries.

export interface FileDiffRecord {
  path: string;
  added: number;
  removed: number;
  unifiedDiff: string;
}

type DiffOp = { kind: "eq" | "del" | "add"; text: string; oldLine: number; newLine: number };

function splitLines(text: string): string[] {
  if (!text) return [];
  const norm = text.replace(/\r\n/g, "\n");
  const lines = norm.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  return lines;
}

// Compute line-level edit script with common-prefix/suffix trimming + DP LCS (fallback to block diff for huge files).
function computeOps(a: string[], b: string[]): DiffOp[] {
  let prefix = 0;
  const minLen = Math.min(a.length, b.length);
  while (prefix < minLen && a[prefix] === b[prefix]) prefix++;

  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++;
  }

  const ops: DiffOp[] = [];
  for (let i = 0; i < prefix; i++) {
    ops.push({ kind: "eq", text: a[i]!, oldLine: i + 1, newLine: i + 1 });
  }

  const midA = a.slice(prefix, a.length - suffix);
  const midB = b.slice(prefix, b.length - suffix);
  const n = midA.length;
  const m = midB.length;

  if (n === 0 && m === 0) {
    // identical
  } else if (n * m > 250_000) {
    // Guard memory/time for very large files
    for (let i = 0; i < n; i++) {
      ops.push({ kind: "del", text: midA[i]!, oldLine: prefix + i + 1, newLine: prefix + 1 });
    }
    for (let j = 0; j < m; j++) {
      ops.push({ kind: "add", text: midB[j]!, oldLine: prefix + n, newLine: prefix + j + 1 });
    }
  } else {
    // Classic LCS DP table on trimmed middle slice
    const cols = m + 1;
    const dp = new Int32Array((n + 1) * cols);
    for (let i = n - 1; i >= 0; i--) {
      const rowOff = i * cols;
      const nextOff = (i + 1) * cols;
      for (let j = m - 1; j >= 0; j--) {
        if (midA[i] === midB[j]) {
          dp[rowOff + j] = dp[nextOff + j + 1]! + 1;
        } else {
          const down = dp[nextOff + j]!;
          const right = dp[rowOff + j + 1]!;
          dp[rowOff + j] = down >= right ? down : right;
        }
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (midA[i] === midB[j]) {
        ops.push({ kind: "eq", text: midA[i]!, oldLine: prefix + i + 1, newLine: prefix + j + 1 });
        i++;
        j++;
      } else if (dp[(i + 1) * cols + j]! >= dp[i * cols + j + 1]!) {
        ops.push({ kind: "del", text: midA[i]!, oldLine: prefix + i + 1, newLine: prefix + j + 1 });
        i++;
      } else {
        ops.push({ kind: "add", text: midB[j]!, oldLine: prefix + i + 1, newLine: prefix + j + 1 });
        j++;
      }
    }
    while (i < n) {
      ops.push({ kind: "del", text: midA[i]!, oldLine: prefix + i + 1, newLine: prefix + j + 1 });
      i++;
    }
    while (j < m) {
      ops.push({ kind: "add", text: midB[j]!, oldLine: prefix + i + 1, newLine: prefix + j + 1 });
      j++;
    }
  }

  for (let s = 0; s < suffix; s++) {
    const oldIdx = a.length - suffix + s;
    const newIdx = b.length - suffix + s;
    ops.push({ kind: "eq", text: a[oldIdx]!, oldLine: oldIdx + 1, newLine: newIdx + 1 });
  }
  return ops;
}

export function computeUnifiedDiff(
  filePath: string,
  beforeText: string | undefined,
  afterText: string,
  contextLines = 3,
): FileDiffRecord | null {
  const isNew = beforeText === undefined;
  const oldLines = isNew ? [] : splitLines(beforeText);
  const newLines = splitLines(afterText);
  if (!isNew && oldLines.length === newLines.length && oldLines.every((l, idx) => l === newLines[idx])) {
    return null;
  }

  const ops = computeOps(oldLines, newLines);
  let added = 0;
  let removed = 0;
  const changeIndices: number[] = [];
  for (let idx = 0; idx < ops.length; idx++) {
    if (ops[idx]!.kind === "add") {
      added++;
      changeIndices.push(idx);
    } else if (ops[idx]!.kind === "del") {
      removed++;
      changeIndices.push(idx);
    }
  }
  if (changeIndices.length === 0) return null;

  // Merge contiguous hunk ranges with +/- contextLines
  const ranges: Array<[number, number]> = [];
  for (const ci of changeIndices) {
    const start = Math.max(0, ci - contextLines);
    const end = Math.min(ops.length - 1, ci + contextLines);
    const last = ranges[ranges.length - 1];
    if (last && start <= last[1] + 1) {
      last[1] = Math.max(last[1], end);
    } else {
      ranges.push([start, end]);
    }
  }

  const out: string[] = [
    `--- ${isNew ? "/dev/null" : `a/${filePath}`}`,
    `+++ b/${filePath}`,
  ];

  for (const [start, end] of ranges) {
    let oldCount = 0;
    let newCount = 0;
    let oldStart = 0;
    let newStart = 0;
    const hunkBody: string[] = [];

    for (let k = start; k <= end; k++) {
      const op = ops[k]!;
      if (op.kind === "eq") {
        if (oldStart === 0) oldStart = op.oldLine;
        if (newStart === 0) newStart = op.newLine;
        oldCount++;
        newCount++;
        hunkBody.push(` ${op.text}`);
      } else if (op.kind === "del") {
        if (oldStart === 0) oldStart = op.oldLine;
        if (newStart === 0) newStart = op.newLine;
        oldCount++;
        hunkBody.push(`-${op.text}`);
      } else {
        if (oldStart === 0) oldStart = isNew ? 0 : op.oldLine;
        if (newStart === 0) newStart = op.newLine;
        newCount++;
        hunkBody.push(`+${op.text}`);
      }
    }
    if (isNew && oldCount === 0) oldStart = 0;
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    out.push(...hunkBody);
  }

  return {
    path: filePath,
    added,
    removed,
    unifiedDiff: out.join("\n"),
  };
}

export function formatDiffStat(files: FileDiffRecord[]): string {
  if (!files || files.length === 0) return "(no file changes)";
  const lines = files.map((f) => `${f.path} (+${f.added} -${f.removed})`);
  const totalAdd = files.reduce((s, f) => s + f.added, 0);
  const totalDel = files.reduce((s, f) => s + f.removed, 0);
  lines.push(`${files.length} file${files.length === 1 ? "" : "s"} changed, +${totalAdd} -${totalDel}`);
  return lines.join("\n");
}
