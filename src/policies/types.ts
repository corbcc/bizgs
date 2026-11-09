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
