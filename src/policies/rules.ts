/**
 * Validation and loading of configurable content compliance rules.
 *
 * Rule sets are JSON documents (`config/policy-rules/*.json`). Every rule is
 * validated before evaluation so malformed patterns, unknown severities or
 * invalid gate thresholds fail loudly with `POLICY_CONFIG_INVALID` /
 * `POLICY_RULE_INVALID` rather than silently skipping checks.
 */

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { ERROR_CODES, ValidationError, type ErrorLocation } from '../core/errors.ts';
import type {
  CompiledPolicyRule,
  PolicyRuleConfig,
  PolicyRuleSet,
  PolicySeverity,
  PublishGateConfig,
  RuleScope,
} from './types.ts';

export const DEFAULT_RULES_PATH = 'config/policy-rules/default.json';
export const POLICY_SCHEMA_VERSION = 1;

export const SEVERITY_ORDER: readonly PolicySeverity[] = ['info', 'low', 'medium', 'high', 'critical'];
const SCOPES: readonly RuleScope[] = ['title', 'body', 'both'];

export const DEFAULT_SEVERITY_WEIGHTS: Record<PolicySeverity, number> = {
  info: 1,
  low: 2,
  medium: 5,
  high: 10,
  critical: 20,
};

export const DEFAULT_GATE: PublishGateConfig = {
  enabled: true,
  blockOnSeverity: 'high',
  maxScore: 10,
  maxFindings: 20,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function configError(code: 'POLICY_CONFIG_INVALID' | 'POLICY_RULE_INVALID', message: string, location: ErrorLocation = {}): never {
  throw new ValidationError(ERROR_CODES[code], message, { field: 'policy', ...location });
}

/** Normalize matching text: case-folded, whitespace-collapsed, NFKC compatible. */
export function normalizePattern(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function severityRank(severity: PolicySeverity): number {
  return SEVERITY_ORDER.indexOf(severity);
}

/** Resolve a severity from either a canonical name or a numeric rank. */
export function severityFromRank(rank: number): PolicySeverity {
  const index = Math.max(0, Math.min(SEVERITY_ORDER.length - 1, Math.round(rank)));
  return SEVERITY_ORDER[index];
}

export function maxSeverity(severities: readonly PolicySeverity[]): PolicySeverity {
  let highest: PolicySeverity = 'info';
  for (const severity of severities) {
    if (severityRank(severity) > severityRank(highest)) highest = severity;
  }
  return highest;
}

function validateSeverity(value: unknown, label: string): PolicySeverity {
  if (typeof value !== 'string' || !SEVERITY_ORDER.includes(value as PolicySeverity)) {
    configError('POLICY_CONFIG_INVALID', `"${label}" must be one of ${SEVERITY_ORDER.join(', ')}`, { field: label });
  }
  return value as PolicySeverity;
}

