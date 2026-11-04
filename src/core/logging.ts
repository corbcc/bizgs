/**
 * Lightweight structured logging for lint and migration runs.
 *
 * Loggers never write directly to stderr except through the provided sink,
 * which keeps CLI output deterministic and easy to test.
 */

import { formatIssue, type ErrorLocation, type ValidationIssue } from './errors.ts';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogSink = (line: string) => void;

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

export interface LoggerOptions {
  level?: LogLevel;
  sink?: LogSink;
  /** Emit JSON lines instead of human-readable text. */
  json?: boolean;
}

export interface Logger {
  readonly level: LogLevel;
  log(level: LogLevel, message: string, context?: Record<string, unknown>): void;
  debug(message: string, context?: Record<string, unknown>): void;
  info(message: string, context?: Record<string, unknown>): void;
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
  issue(issue: ValidationIssue): void;
  issues(issues: readonly ValidationIssue[]): void;
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const level = options.level ?? 'info';
  const sink = options.sink ?? (() => {});
  const json = options.json ?? false;

  const log = (current: LogLevel, message: string, context?: Record<string, unknown>): void => {
    if (LEVEL_WEIGHT[current] < LEVEL_WEIGHT[level]) return;
    if (json) {
      sink(JSON.stringify({ level: current, message, ...(context ? { context } : {}) }));
    } else {
      const suffix = context && Object.keys(context).length > 0 ? ` ${JSON.stringify(context)}` : '';
      sink(`[${current.toUpperCase()}] ${message}${suffix}`);
    }
  };

  return {
    level,
    log,
    debug: (message, context) => log('debug', message, context),
    info: (message, context) => log('info', message, context),
    warn: (message, context) => log('warn', message, context),
    error: (message, context) => log('error', message, context),
    issue: (issue) => {
      const current: LogLevel = issue.severity === 'warning' ? 'warn' : 'error';
      if (json) {
        sink(JSON.stringify({ level: current, ...issue }));
      } else {
        sink(formatIssue(issue));
      }
    },
    issues: (issues) => {
      for (const issue of issues) {
        const current: LogLevel = issue.severity === 'warning' ? 'warn' : 'error';
        if (json) sink(JSON.stringify({ level: current, ...issue }));
        else sink(formatIssue(issue));
      }
    },
  };
}

/** Build a migration-compatible log callback from a Logger. */
export function loggerCallback(logger: Logger): (message: string) => void {
  return (message: string) => logger.info(message);
}

/** Attach source location to a log context object. */
export function locationContext(location: ErrorLocation): Record<string, unknown> {
  const context: Record<string, unknown> = {};
  if (location.file !== undefined) context.file = location.file;
  if (location.field !== undefined) context.field = location.field;
  if (location.line !== undefined) context.line = location.line;
  return context;
}

/** Summarize a diagnostic batch into counts and per-code tallies. */
export function summarizeIssues(issues: readonly ValidationIssue[]): {
  errors: number;
  warnings: number;
  byCode: Record<string, number>;
} {
  const byCode: Record<string, number> = {};
  let errors = 0;
  let warnings = 0;
  for (const issue of issues) {
    if (issue.severity === 'error') errors += 1;
    else warnings += 1;
    byCode[issue.code] = (byCode[issue.code] ?? 0) + 1;
  }
  return { errors, warnings, byCode };
}

/** Render an issue list with a summary footer, suitable for lint/CLI output. */
export function formatDiagnosticReport(issues: readonly ValidationIssue[]): string {
  if (issues.length === 0) return 'No content issues found.';
  const { errors, warnings } = summarizeIssues(issues);
  return `${formatIssues(issues)}\nSummary: ${errors} error(s), ${warnings} warning(s).`;
}
