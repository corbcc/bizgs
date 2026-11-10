/**
 * Severity-weighted policy evaluation and publish gate decisions.
 *
 * Matching is performed on NFKC-normalized, case-folded text while preserving
 * 1-based line/column coordinates from the original document. Overlapping
 * matches of the same rule are collapsed; suppression phrases (`exceptions`)
 * prevent false positives in negated or educational contexts.
 */

import { DEFAULT_SEVERITY_WEIGHTS, maxSeverity, normalizePattern, severityRank, severityFromRank } from './rules.ts';
import type {
  AuditDocument,
  CompiledPolicyRule,
  DocumentAuditResult,
  PolicyFinding,
  PolicySeverity,
  PublishGateConfig,
} from './types.ts';

export interface MatchSpan {
  /** 0-based character offset in the normalized haystack. */
  start: number;
  /** 0-based exclusive end offset. */
  end: number;
  text: string;
}

/** Find all non-overlapping literal matches of `needles` in `normalizedText`. */
export function findMatches(normalizedText: string, needles: readonly string[]): MatchSpan[] {
  const spans: MatchSpan[] = [];
  for (const needle of needles) {
    let from = 0;
    while (from <= normalizedText.length - needle.length) {
      const at = normalizedText.indexOf(needle, from);
      if (at === -1) break;
      spans.push({ start: at, end: at + needle.length, text: needle });
      from = at + needle.length;
    }
  }
  spans.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: MatchSpan[] = [];
  for (const span of spans) {
    const last = merged[merged.length - 1];
    if (last && span.start < last.end) {
      last.end = Math.max(last.end, span.end);
      last.text = normalizedText.slice(last.start, last.end);
    } else {
      merged.push({ ...span });
    }
  }
  return merged;
}
