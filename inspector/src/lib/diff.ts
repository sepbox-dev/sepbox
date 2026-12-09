export interface NormalizedBody {
  canonical: string;
  pretty: string;
  isJson: boolean;
}

export interface DiffLine {
  type: "equal" | "removed" | "added";
  text: string;
}

function canonicalizeJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeJsonValue);
  }
  if (value !== null && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record).sort()) {
      sorted[key] = canonicalizeJsonValue(record[key]);
    }
    return sorted;
  }
  return value;
}

/**
 * Normalizes a response body string for semantic comparison and readable diffing.
 * Valid JSON is parsed with keys sorted recursively so key-order differences do
 * not register as spurious body changes.
 */
export function normalizeBodyForComparison(raw: string): NormalizedBody {
  const trimmed = raw.trim();
  if (trimmed.length > 0) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      const sorted = canonicalizeJsonValue(parsed);
      return {
        canonical: JSON.stringify(sorted),
        pretty: JSON.stringify(sorted, null, 2),
        isJson: true,
      };
    } catch {
      // Fall through to raw text comparison for non-JSON or truncated chaos payloads
    }
  }
  return {
    canonical: raw,
    pretty: raw,
    isJson: false,
  };
}

function splitLines(text: string): string[] {
  if (text === "") return [];
  return text.split(/\r?\n/);
}

/**
 * Pure TypeScript line diff using bottom-up LCS DP with an O(m + n) fallback
 * for very large payloads so the UI stays responsive.
 */
export function computeLineDiff(
  originalText: string,
  replayedText: string,
  maxDpLines = 400
): DiffLine[] {
  const origLines = splitLines(originalText);
  const repLines = splitLines(replayedText);
  const m = origLines.length;
  const n = repLines.length;

  if (m === 0 && n === 0) return [];

  if (m > maxDpLines || n > maxDpLines) {
    let start = 0;
    while (start < m && start < n && origLines[start] === repLines[start]) {
      start++;
    }
    let endOrig = m - 1;
    let endRep = n - 1;
    while (
      endOrig >= start &&
      endRep >= start &&
      origLines[endOrig] === repLines[endRep]
    ) {
      endOrig--;
      endRep--;
    }

    const fallback: DiffLine[] = [];
    for (let i = 0; i < start; i++) {
      fallback.push({ type: "equal", text: origLines[i] });
    }
    for (let i = start; i <= endOrig; i++) {
      fallback.push({ type: "removed", text: origLines[i] });
    }
    for (let j = start; j <= endRep; j++) {
      fallback.push({ type: "added", text: repLines[j] });
    }
    for (let i = endOrig + 1; i < m; i++) {
      fallback.push({ type: "equal", text: origLines[i] });
    }
    return fallback;
  }

  const cols = n + 1;
  const dp = new Uint32Array((m + 1) * cols);

  for (let i = m - 1; i >= 0; i--) {
    const rowOffset = i * cols;
    const nextRowOffset = (i + 1) * cols;
    for (let j = n - 1; j >= 0; j--) {
      if (origLines[i] === repLines[j]) {
        dp[rowOffset + j] = dp[nextRowOffset + (j + 1)] + 1;
      } else {
        const down = dp[nextRowOffset + j];
        const right = dp[rowOffset + (j + 1)];
        dp[rowOffset + j] = down >= right ? down : right;
      }
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (origLines[i] === repLines[j]) {
      result.push({ type: "equal", text: origLines[i] });
      i++;
      j++;
    } else if (dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)]) {
      result.push({ type: "removed", text: origLines[i] });
      i++;
    } else {
      result.push({ type: "added", text: repLines[j] });
      j++;
    }
  }
  while (i < m) {
    result.push({ type: "removed", text: origLines[i] });
    i++;
  }
  while (j < n) {
    result.push({ type: "added", text: repLines[j] });
    j++;
  }

  return result;
}
