import type { ArtifactKind, TestResult, TraceConfig, TraceIssue } from './types';

export const DEFAULT_CONFIG: TraceConfig = {
  hazard: { labels: ['hazard', 'risk'], issueTypes: ['hazard', 'risk'] },
  requirement: {
    labels: ['requirement', 'req', 'srs'],
    issueTypes: ['requirement', 'software requirement', 'system requirement'],
  },
  test: {
    labels: ['test', 'test-case', 'testcase', 'verification'],
    issueTypes: ['test', 'test case', 'test plan'],
  },
  implementation: {
    labels: ['implementation'],
    issueTypes: ['story', 'task', 'bug', 'sub-task', 'subtask', 'feature', 'improvement'],
  },
  failedLabels: ['failed', 'test-failed', 'fail'],
  traceLinkTypes: [],
};

const norm = (s: string) => s.trim().toLowerCase();

/** Merges a partial, user-supplied config over the defaults and normalises case. */
export function resolveConfig(partial?: Partial<TraceConfig> | null): TraceConfig {
  const c = { ...DEFAULT_CONFIG, ...(partial ?? {}) };
  const rule = (r: TraceConfig['hazard']) => ({
    labels: (r?.labels ?? []).map(norm),
    issueTypes: (r?.issueTypes ?? []).map(norm),
  });
  return {
    hazard: rule(c.hazard),
    requirement: rule(c.requirement),
    test: rule(c.test),
    implementation: rule(c.implementation),
    failedLabels: (c.failedLabels ?? []).map(norm),
    traceLinkTypes: (c.traceLinkTypes ?? []).map(norm),
  };
}

const KIND_ORDER: Exclude<ArtifactKind, 'other'>[] = ['hazard', 'requirement', 'test', 'implementation'];

/**
 * Classifies an issue. Labels are explicit intent, so a label match on any kind wins
 * over an issue-type match; within each pass the order is hazard > requirement > test > implementation.
 */
export function classify(issue: Pick<TraceIssue, 'labels' | 'issueType'>, config: TraceConfig): ArtifactKind {
  const labels = issue.labels.map(norm);
  for (const kind of KIND_ORDER) {
    if (config[kind].labels.some((l) => labels.includes(l))) return kind;
  }
  const type = norm(issue.issueType);
  for (const kind of KIND_ORDER) {
    if (config[kind].issueTypes.includes(type)) return kind;
  }
  return 'other';
}

export function testResult(issue: Pick<TraceIssue, 'labels' | 'statusCategory'>, config: TraceConfig): TestResult {
  const labels = issue.labels.map(norm);
  if (config.failedLabels.some((l) => labels.includes(l))) return 'failed';
  return issue.statusCategory === 'done' ? 'passed' : 'not-run';
}
