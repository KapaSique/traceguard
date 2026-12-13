import { classify, testResult } from './config';
import { lintRequirement } from './lint';
import type {
  ArtifactKind,
  CoverageMetrics,
  Finding,
  HazardTrace,
  RequirementTrace,
  Severity,
  TestRef,
  TraceAnalysis,
  TraceConfig,
  TraceIssue,
  VerificationStatus,
} from './types';

const SEVERITY_ORDER: Record<Severity, number> = { critical: 0, major: 1, minor: 2 };

/** Natural order for Jira keys: PUMP-2 < PUMP-10. */
export function compareKeys(a: string, b: string): number {
  const [pa, na] = splitKey(a);
  const [pb, nb] = splitKey(b);
  if (pa !== pb) return pa < pb ? -1 : 1;
  return na - nb;
}

function splitKey(key: string): [string, number] {
  const m = /^(.*?)-(\d+)$/.exec(key);
  return m ? [m[1], Number(m[2])] : [key, 0];
}

export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort(
    (x, y) =>
      SEVERITY_ORDER[x.severity] - SEVERITY_ORDER[y.severity] ||
      x.rule.localeCompare(y.rule) ||
      compareKeys(x.key, y.key),
  );
}

function isLater(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  return Date.parse(a) > Date.parse(b);
}

/** Builds an undirected adjacency list restricted to issues we loaded and to trace link types. */
function buildGraph(issues: TraceIssue[], config: TraceConfig): Map<string, Set<string>> {
  const known = new Set(issues.map((i) => i.key));
  const graph = new Map<string, Set<string>>();
  for (const i of issues) graph.set(i.key, new Set());
  for (const issue of issues) {
    for (const link of issue.links) {
      if (!known.has(link.key) || link.key === issue.key) continue;
      if (config.traceLinkTypes.length > 0 && !config.traceLinkTypes.includes(link.type.toLowerCase())) continue;
      graph.get(issue.key)!.add(link.key);
      graph.get(link.key)!.add(issue.key);
    }
  }
  return graph;
}

function verificationOf(tests: TestRef[]): VerificationStatus {
  if (tests.length === 0) return 'unverified';
  if (tests.some((t) => t.result === 'failed')) return 'failing';
  if (tests.some((t) => t.suspect)) return 'suspect';
  if (tests.every((t) => t.result === 'passed')) return 'verified';
  return 'not-run';
}

export function analyze(
  projectKey: string,
  issues: TraceIssue[],
  config: TraceConfig,
  now: Date = new Date(),
): TraceAnalysis {
  const byKey = new Map(issues.map((i) => [i.key, i]));
  const kind = new Map<string, ArtifactKind>(issues.map((i) => [i.key, classify(i, config)]));
  const graph = buildGraph(issues, config);
  const neighbours = (key: string, k: ArtifactKind) =>
    [...(graph.get(key) ?? [])].filter((n) => kind.get(n) === k).sort(compareKeys);

  const gaps: Finding[] = [];
  const requirements: RequirementTrace[] = [];
  const hazards: HazardTrace[] = [];
  let tests = 0;
  let implementations = 0;

  const ordered = [...issues].sort((a, b) => compareKeys(a.key, b.key));

  for (const issue of ordered) {
    const k = kind.get(issue.key);
    if (k === 'hazard') {
      const controls = neighbours(issue.key, 'requirement');
      hazards.push({ key: issue.key, summary: issue.summary, controls });
      if (controls.length === 0) {
        gaps.push({
          key: issue.key, rule: 'UNCONTROLLED_HAZARD', severity: 'critical',
          message: `Hazard "${issue.summary}" has no risk-control requirement.`,
          fix: 'Add a requirement that mitigates this hazard and link it (ISO 14971 risk control).',
        });
      }
    } else if (k === 'test') {
      tests++;
      if (neighbours(issue.key, 'requirement').length === 0) {
        gaps.push({
          key: issue.key, rule: 'ORPHAN_TEST', severity: 'minor',
          message: `Test "${issue.summary}" does not verify any requirement.`,
          fix: 'Link the test to the requirement it verifies, or retire it.',
        });
      }
    } else if (k === 'implementation') {
      implementations++;
      if (issue.statusCategory !== 'new' && neighbours(issue.key, 'requirement').length === 0) {
        gaps.push({
          key: issue.key, rule: 'UNTRACED_CHANGE', severity: 'minor',
          message: `Work item "${issue.summary}" changes the product but traces to no requirement.`,
          fix: 'Link it to the requirement it implements, or record why no requirement is affected.',
        });
      }
    } else if (k === 'requirement') {
      const testRefs: TestRef[] = neighbours(issue.key, 'test').map((tk) => {
        const t = byKey.get(tk)!;
        const result = testResult(t, config);
        const executedAt = t.statusCategoryChangedAt ?? null;
        return {
          key: tk,
          summary: t.summary,
          result,
          executedAt,
          suspect: result === 'passed' && isLater(issue.lastSpecChangeAt, executedAt),
        };
      });
      const impl = neighbours(issue.key, 'implementation');
      const verification = verificationOf(testRefs);
      const lint = lintRequirement(issue.key, issue.summary, issue.description);

      requirements.push({
        key: issue.key,
        summary: issue.summary,
        status: issue.statusName,
        hazards: neighbours(issue.key, 'hazard'),
        implementations: impl,
        tests: testRefs,
        verification,
        implemented: impl.length > 0,
        qualityScore: lint.score,
        lint: lint.findings,
      });

      const keysWhere = (p: (t: TestRef) => boolean) => testRefs.filter(p).map((t) => t.key);
      if (verification === 'unverified') {
        gaps.push({
          key: issue.key, rule: 'UNVERIFIED_REQUIREMENT', severity: 'critical',
          message: `Requirement "${issue.summary}" has no verification test.`,
          fix: 'Create a test case that verifies this requirement and link it.',
        });
      } else if (verification === 'failing') {
        gaps.push({
          key: issue.key, rule: 'FAILING_VERIFICATION', severity: 'critical',
          message: `Verification of "${issue.summary}" is failing.`,
          related: keysWhere((t) => t.result === 'failed'),
          fix: 'Fix the defect or the test, re-run it, and record the result before release.',
        });
      } else if (verification === 'suspect') {
        gaps.push({
          key: issue.key, rule: 'SUSPECT_TRACE', severity: 'major',
          message: `Requirement "${issue.summary}" changed after its tests passed; the evidence is stale.`,
          related: keysWhere((t) => t.suspect),
          fix: 'Re-run the linked tests against the new wording: move each test out of Done and back to Done once it passes again, so its result post-dates the change.',
        });
      } else if (verification === 'not-run') {
        gaps.push({
          key: issue.key, rule: 'UNEXECUTED_VERIFICATION', severity: 'major',
          message: `Tests for "${issue.summary}" have not all been executed.`,
          related: keysWhere((t) => t.result === 'not-run'),
          fix: 'Execute the remaining tests and record the results.',
        });
      }
      if (impl.length === 0) {
        gaps.push({
          key: issue.key, rule: 'UNIMPLEMENTED_REQUIREMENT', severity: 'major',
          message: `Requirement "${issue.summary}" has no implementing work item.`,
          fix: 'Link the story or task that implements it, or plan one.',
        });
      }
    }
  }

  const metrics = computeMetrics(requirements, hazards, tests, implementations);
  const sorted = sortFindings(gaps);
  const counts: Record<Severity, number> = { critical: 0, major: 0, minor: 0 };
  for (const g of sorted) counts[g.severity]++;

  return {
    projectKey,
    generatedAt: now.toISOString(),
    metrics,
    requirements,
    hazards,
    gaps: sorted,
    counts,
  };
}

function ratio(n: number, d: number): number {
  return d === 0 ? 0 : n / d;
}

export function computeMetrics(
  requirements: RequirementTrace[],
  hazards: HazardTrace[],
  tests: number,
  implementations: number,
): CoverageMetrics {
  const verified = requirements.filter((r) => r.verification === 'verified').length;
  const implemented = requirements.filter((r) => r.implemented).length;
  const controlled = hazards.filter((h) => h.controls.length > 0).length;
  const averageQuality = ratio(
    requirements.reduce((s, r) => s + r.qualityScore, 0),
    requirements.length * 100,
  );

  const parts: Array<[number, number]> = [
    [0.4, ratio(verified, requirements.length)],
    [0.2, ratio(implemented, requirements.length)],
    [0.15, averageQuality],
  ];
  if (hazards.length > 0) parts.push([0.25, ratio(controlled, hazards.length)]);
  const weight = parts.reduce((s, [w]) => s + w, 0);
  const readiness = requirements.length === 0 ? 0 : parts.reduce((s, [w, v]) => s + w * v, 0) / weight;

  return {
    requirements: requirements.length,
    hazards: hazards.length,
    tests,
    implementations,
    verifiedRequirements: verified,
    implementedRequirements: implemented,
    controlledHazards: controlled,
    verificationCoverage: ratio(verified, requirements.length),
    implementationCoverage: ratio(implemented, requirements.length),
    hazardControlCoverage: ratio(controlled, hazards.length),
    averageQuality,
    qualityFindings: requirements.reduce((s, r) => s + r.lint.length, 0),
    readinessScore: Math.round(readiness * 100),
  };
}
