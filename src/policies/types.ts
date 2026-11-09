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
