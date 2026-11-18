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

/** Validate a loaded JSON object and compile its rule list. */
export function compileRuleSet(raw: unknown): { ruleSet: PolicyRuleSet; compiled: CompiledPolicyRule[] } {
  if (!isRecord(raw)) {
    configError('POLICY_CONFIG_INVALID', 'Rule set must be a JSON object');
  }
  if (raw.schemaVersion !== POLICY_SCHEMA_VERSION) {
    configError('POLICY_CONFIG_INVALID', `Unsupported policy schemaVersion "${String(raw.schemaVersion)}"; expected ${POLICY_SCHEMA_VERSION}`, { field: 'schemaVersion' });
  }
  if (typeof raw.version !== 'string' || raw.version.trim() === '') {
    configError('POLICY_CONFIG_INVALID', 'Rule set requires a version string', { field: 'version' });
  }
  const rawWeights = raw.severityWeights ?? DEFAULT_SEVERITY_WEIGHTS;
  if (!isRecord(rawWeights)) {
    configError('POLICY_CONFIG_INVALID', 'severityWeights must be an object', { field: 'severityWeights' });
  }
  const severityWeights = { ...DEFAULT_SEVERITY_WEIGHTS };
  for (const level of SEVERITY_ORDER) {
    const value = rawWeights[level];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      configError('POLICY_CONFIG_INVALID', `severityWeights.${level} must be a finite non-negative number`, { field: `severityWeights.${level}` });
    }
    severityWeights[level] = value;
  }

  const rawGate = raw.gate ?? DEFAULT_GATE;
  if (!isRecord(rawGate)) {
    configError('POLICY_CONFIG_INVALID', 'gate must be an object', { field: 'gate' });
  }
  const enabled = rawGate.enabled ?? DEFAULT_GATE.enabled;
  const blockOnSeverity = validateSeverity(rawGate.blockOnSeverity ?? DEFAULT_GATE.blockOnSeverity, 'gate.blockOnSeverity');
  const maxScore = rawGate.maxScore ?? DEFAULT_GATE.maxScore;
  const maxFindings = rawGate.maxFindings ?? DEFAULT_GATE.maxFindings;
  if (typeof enabled !== 'boolean') {
    configError('POLICY_CONFIG_INVALID', 'gate.enabled must be a boolean', { field: 'gate.enabled' });
  }
  if (typeof maxScore !== 'number' || !Number.isFinite(maxScore) || maxScore < 0) {
    configError('POLICY_CONFIG_INVALID', 'gate.maxScore must be a finite non-negative number', { field: 'gate.maxScore' });
  }
  if (!Number.isInteger(maxFindings) || maxFindings < 1) {
    configError('POLICY_CONFIG_INVALID', 'gate.maxFindings must be a positive integer', { field: 'gate.maxFindings' });
  }
  if (!Array.isArray(raw.rules)) {
    configError('POLICY_CONFIG_INVALID', 'rules must be an array', { field: 'rules' });
  }
  const ids = new Set<string>();
  const compiled: CompiledPolicyRule[] = [];
  for (let i = 0; i < raw.rules.length; i += 1) {
    const rule = compileRule(raw.rules[i] as PolicyRuleConfig, severityWeights);
    if (ids.has(rule.id)) {
      configError('POLICY_CONFIG_INVALID', `Duplicate rule id "${rule.id}"`, { field: `rules[${i}].id` });
    }
    ids.add(rule.id);
    if (!rule.disabled) compiled.push(rule);
  }
  const ruleSet: PolicyRuleSet = {
    schemaVersion: POLICY_SCHEMA_VERSION,
    version: raw.version,
    ...(typeof raw.description === 'string' ? { description: raw.description } : {}),
    severityWeights,
    gate: { enabled, blockOnSeverity, maxScore, maxFindings },
    rules: raw.rules as PolicyRuleConfig[],
  };
  return { ruleSet, compiled };
}

/** Load and compile a rule set from a JSON file (resolved against `rootDir`). */
export async function loadPolicyRules(
  rulesPath: string = DEFAULT_RULES_PATH,
  rootDir: string = process.cwd(),
): Promise<{ ruleSet: PolicyRuleSet; compiled: CompiledPolicyRule[] }> {
  const absolute = resolve(rootDir, rulesPath);
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(absolute, 'utf8'));
  } catch (cause) {
    configError('POLICY_CONFIG_INVALID', `Unable to read policy rules from "${absolute}": ${cause instanceof Error ? cause.message : String(cause)}`, { field: 'rulesPath' });
  }
  return compileRuleSet(raw);
}
