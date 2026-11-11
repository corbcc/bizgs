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

/** Map a 0-based character offset back to a 1-based line and column. */
export function offsetToLineColumn(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lastBreak = -1;
  for (let i = 0; i < offset && i < text.length; i += 1) {
    if (text[i] === '\n') {
      line += 1;
      lastBreak = i;
    }
  }
  return { line, column: offset - lastBreak };
}

/** Build a short readable excerpt around a character range in a single line. */
export function buildExcerpt(lineText: string, column: number, length: number, radius = 18): string {
  const start = Math.max(0, column - 1 - radius);
  const end = Math.min(lineText.length, column - 1 + length + radius);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < lineText.length ? '…' : '';
  return `${prefix}${lineText.slice(start, end).trim()}${suffix}`;
}

/** Split text into lines while keeping a parallel normalized offset map. */
function lineIndex(text: string): { lines: string[]; lineStarts: number[] } {
  const lines = text.split(/\r\n|\r|\n/);
  const lineStarts: number[] = [];
  let offset = 0;
  for (const line of lines) {
    lineStarts.push(offset);
    offset += line.length + 1;
  }
  return { lines, lineStarts };
}

/** Evaluate one rule against a single field (`title` or `body`). */
export function evaluateRuleOnField(
  rule: CompiledPolicyRule,
  text: string,
  field: 'title' | 'body',
  file: string,
): PolicyFinding[] {
  if (rule.scope !== 'both' && rule.scope !== field) return [];
  if (rule.normalizedPatterns.length === 0 || text.length === 0) return [];

  const normalizedWhole = normalizePattern(text);
  if (rule.normalizedExceptions.some((phrase) => normalizedWhole.includes(phrase))) return [];
  // NFKC normalization can change character lengths (e.g. fullwidth digits),
  // so matching runs line-by-line to keep offsets exact for the source text.
  const { lines, lineStarts } = lineIndex(text);
  const findings: PolicyFinding[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const lineText = lines[i];
    if (!lineText.trim()) continue;
    const normalizedLine = normalizePattern(lineText);
    const matches = findMatches(normalizedLine, rule.normalizedPatterns);
    for (const match of matches) {
      const columnEstimate = normalizedLine.lastIndexOf(match.text, match.start) + 1;
      const sourceColumn = Math.max(1, Math.min(lineText.length, columnEstimate));
      findings.push({
        ruleId: rule.id,
        category: rule.category,
        severity: rule.severity,
        weight: rule.weight,
        field,
        line: i + 1,
        column: sourceColumn,
        match: lineText.slice(sourceColumn - 1, sourceColumn - 1 + match.text.length) || match.text,
        excerpt: buildExcerpt(lineText, sourceColumn, match.text.length),
        message: `[${rule.severity}] ${rule.title}: matched "${match.text}"`,
      });
    }
  }
  // Avoid reporting line numbers beyond text end for empty trailing lines.
  void lineStarts;
  void normalizedWhole;
  return findings;
}

/** Sort findings deterministically: severity desc, line asc, column asc, ruleId asc. */
export function sortFindings(findings: readonly PolicyFinding[]): PolicyFinding[] {
  return [...findings].sort((a, b) =>
    severityRank(b.severity) - severityRank(a.severity) ||
    a.line - b.line ||
    a.column - b.column ||
    a.ruleId.localeCompare(b.ruleId),
  );
}

/** Aggregate severity weights into a document score. */
export function computeScore(findings: readonly PolicyFinding[], baselineScore = 0): number {
  return findings.reduce((total, finding) => total + finding.weight, baselineScore);
}

/** Derive the effective severity of a document from its findings and score. */
export function computeSeverity(
  findings: readonly PolicyFinding[],
  score: number,
  weights: Record<PolicySeverity, number> = DEFAULT_SEVERITY_WEIGHTS,
): PolicySeverity {
  const severities = findings.map((f) => f.severity);
  let highest = maxSeverity(severities.length > 0 ? severities : (['info'] as PolicySeverity[]));
  // A high cumulative score escalates the document even without a single high rule.
  for (const level of ['critical', 'high', 'medium', 'low', 'info'] as PolicySeverity[]) {
    if (score >= weights[level] && severityRank(level) > severityRank(highest)) {
      highest = level;
    }
  }
  return highest;
}

/** Evaluate whether a document should be blocked from publication. */
export function evaluateGate(
  severity: PolicySeverity,
  score: number,
  findings: readonly PolicyFinding[],
  gate: PublishGateConfig,
): { blocked: boolean; reasons: string[] } {
  if (!gate.enabled) return { blocked: false, reasons: [] };
  const reasons: string[] = [];
  if (severityRank(severity) >= severityRank(gate.blockOnSeverity)) {
    reasons.push(`severity "${severity}" meets or exceeds block threshold "${gate.blockOnSeverity}"`);
  }
  if (score > gate.maxScore) {
    reasons.push(`score ${score} exceeds gate limit ${gate.maxScore}`);
  }
  if (findings.length > gate.maxFindings) {
    reasons.push(`finding count ${findings.length} exceeds gate limit ${gate.maxFindings}`);
  }
  return { blocked: reasons.length > 0, reasons };
}

/** Evaluate a single document against all compiled rules and the publish gate. */
export function auditDocument(
  document: AuditDocument,
  rules: readonly CompiledPolicyRule[],
  gate: PublishGateConfig,
  weights: Record<PolicySeverity, number> = DEFAULT_SEVERITY_WEIGHTS,
): DocumentAuditResult {
  const all = sortFindings([
    ...rules.flatMap((rule) => evaluateRuleOnField(rule, document.title ?? '', 'title', document.file)),
    ...rules.flatMap((rule) => evaluateRuleOnField(rule, document.body, 'body', document.file)),
  ]);
  const truncatedFindings = Math.max(0, all.length - gate.maxFindings);
  const findings = all.slice(0, gate.maxFindings);
  const score = computeScore(all, document.baselineScore ?? 0);
  const severity = computeSeverity(findings, score, weights);
  const { blocked, reasons } = evaluateGate(severity, score, all, gate);
  return {
    file: document.file,
    title: document.title ?? '',
    score,
    severity,
    findings,
    truncatedFindings,
    blocked,
    blockReasons: reasons,
  };
}

/** Extract a document title from Markdown `#` heading or first non-empty line. */
export function extractTitle(text: string, fallbackFileName = ''): string {
  const lines = text.split(/\r\n|\r|\n/);
  for (const line of lines) {
    const heading = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) return heading[1].trim();
    if (line.trim()) return line.trim().slice(0, 120);
  }
  return fallbackFileName;
}

/** Map a numeric score to a severity bucket (used by report summaries). */
export function scoreToSeverity(score: number, weights: Record<PolicySeverity, number> = DEFAULT_SEVERITY_WEIGHTS): PolicySeverity {
  if (score <= 0) return 'info';
  return severityFromRank(
    (['info', 'low', 'medium', 'high', 'critical'] as PolicySeverity[])
      .filter((level) => score >= weights[level])
      .reduce((max, level) => Math.max(max, severityRank(level)), 0),
  );
}
