/**
 * Types for the configurable content compliance audit subsystem.
 *
 * Rules are loaded from `config/policy-rules/*.json` and evaluated against
 * article titles and bodies to flag misleading gambling claims, assign a
 * severity-weighted score, and decide whether publication should be blocked.
 */

export type PolicySeverity = 'info' | 'low' | 'medium' | 'high' | 'critical';
export type RuleScope = 'title' | 'body' | 'both';

export interface PolicyRuleConfig {
  id: string;
  category: string;
  severity: PolicySeverity;
  /** Optional override for severityWeights[severity]. */
  weight?: number;
  scope: RuleScope;
  title: string;
  rationale: string;
  patterns: string[];
  /** Phrases that suppress a match when present in the same field context. */
  exceptions?: string[];
  /** When true, the rule is loaded but skipped during evaluation. */
  disabled?: boolean;
}

export interface PublishGateConfig {
  enabled: boolean;
  /** Lowest severity (or highest score) that blocks publication. */
  blockOnSeverity: PolicySeverity;
  maxScore: number;
  /** Maximum number of findings recorded per document before truncation. */
  maxFindings: number;
}

export interface PolicyRuleSet {
  schemaVersion: number;
  version: string;
  description?: string;
  severityWeights: Record<PolicySeverity, number>;
  gate: PublishGateConfig;
  rules: PolicyRuleConfig[];
}

/** A compiled, validated rule with case-insensitive literal patterns. */
export interface CompiledPolicyRule extends PolicyRuleConfig {
  weight: number;
  normalizedPatterns: string[];
  normalizedExceptions: string[];
}

export interface PolicyFinding {
  ruleId: string;
  category: string;
  severity: PolicySeverity;
  weight: number;
  /** `title` or `body`. */
  field: 'title' | 'body';
  /** 1-based line number in the original document. */
  line: number;
  /** Matched literal text as it appeared in content. */
  match: string;
  /** Character column (1-based) of the match within `line`. */
  column: number;
  /** Surrounding text excerpt for report readability. */
  excerpt: string;
  message: string;
}

export interface AuditDocument {
  file: string;
  title?: string;
  body: string;
  /** Optional precomputed severity score contributed by prior stages. */
  baselineScore?: number;
}

export interface DocumentAuditResult {
  file: string;
  title: string;
  score: number;
  severity: PolicySeverity;
  findings: PolicyFinding[];
  /** Number of findings omitted due to `gate.maxFindings`. */
  truncatedFindings: number;
  blocked: boolean;
  /** Human-readable reasons why publication was blocked. */
  blockReasons: string[];
  error?: string;
}

export interface AuditSummary {
  documents: number;
  passed: number;
  blocked: number;
  failed: number;
  totalFindings: number;
  bySeverity: Record<PolicySeverity, number>;
  byRule: Record<string, number>;
  maxScore: number;
  gateEnabled: boolean;
}

export interface AuditReport {
  schemaVersion: number;
  rulesVersion: string;
  generatedAt: string;
  gate: PublishGateConfig;
  summary: AuditSummary;
  results: DocumentAuditResult[];
}

export interface AuditOptions {
  /** Path to a rule set JSON file; defaults to `config/policy-rules/default.json`. */
  rulesPath?: string;
  /** Inline rule set overriding `rulesPath`. */
  ruleSet?: PolicyRuleSet;
  /** Override publish gate settings for this run. */
  gate?: Partial<PublishGateConfig>;
  /** Root directory used to resolve relative rule paths (default: process.cwd()). */
  rootDir?: string;
  /** ISO timestamp for deterministic reports. */
  generatedAt?: string;
  /** Resolve relative document file names against this directory. */
  contentDir?: string;
}
