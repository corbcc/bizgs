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

function validateStringArray(value: unknown, label: string, required: boolean): string[] {
  if (value === undefined) {
    if (required) configError('POLICY_RULE_INVALID', `"${label}" is required`, { field: label });
    return [];
  }
  if (!Array.isArray(value)) {
    configError('POLICY_RULE_INVALID', `"${label}" must be an array of strings`, { field: label });
  }
  const entries: string[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const item = value[i];
    if (typeof item !== 'string' || normalizePattern(item) === '') {
      configError('POLICY_RULE_INVALID', `"${label}[${i}]" must be a non-empty string`, { field: `${label}[${i}]` });
    }
    entries.push(item);
  }
  if (required && entries.length === 0) {
    configError('POLICY_RULE_INVALID', `"${label}" must not be empty`, { field: label });
  }
  return entries;
}

/** Validate and compile a single rule definition. */
export function compileRule(raw: PolicyRuleConfig, weights: Record<PolicySeverity, number>): CompiledPolicyRule {
  if (!isRecord(raw)) {
    configError('POLICY_RULE_INVALID', 'Rule must be an object');
  }
  const id = raw.id;
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9_-]*$/i.test(id)) {
    configError('POLICY_RULE_INVALID', 'Rule "id" must be a non-empty alphanumeric identifier', { field: 'id' });
  }
  const category = raw.category;
  if (typeof category !== 'string' || category.trim() === '') {
    configError('POLICY_RULE_INVALID', `Rule "${id}" requires a category`, { field: 'category' });
  }
  const severity = validateSeverity(raw.severity, `${id}.severity`);
  const scope = raw.scope;
  if (typeof scope !== 'string' || !SCOPES.includes(scope as RuleScope)) {
    configError('POLICY_RULE_INVALID', `Rule "${id}" scope must be one of ${SCOPES.join(', ')}`, { field: 'scope' });
  }
  const weight = raw.weight ?? weights[severity];
  if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0) {
    configError('POLICY_RULE_INVALID', `Rule "${id}" weight must be a finite non-negative number`, { field: 'weight' });
  }
  const patterns = validateStringArray(raw.patterns, `${id}.patterns`, true);
  const exceptions = validateStringArray(raw.exceptions ?? [], `${id}.exceptions`, false);
  if (typeof raw.title !== 'string' || raw.title.trim() === '') {
    configError('POLICY_RULE_INVALID', `Rule "${id}" requires a title`, { field: 'title' });
  }
  return {
    ...raw,
    id,
    category,
    severity,
    scope: scope as RuleScope,
    weight,
    patterns,
    title: raw.title,
    rationale: typeof raw.rationale === 'string' ? raw.rationale : '',
    exceptions,
    normalizedPatterns: patterns.map(normalizePattern),
    normalizedExceptions: exceptions.map(normalizePattern),
  };
}
