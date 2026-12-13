import { compareKeys } from './analyze';
import type { CoverageMetrics, TraceAnalysis, VerificationStatus } from './types';

/**
 * A baseline freezes the trace matrix at a point in time (e.g. "Release 2.1 design freeze"),
 * so an auditor can see exactly what was verified when, and what moved since.
 */
export interface BaselineRequirement {
  key: string;
  summary: string;
  /** Short fingerprint of the requirement wording at baseline time. */
  textHash: string;
  verification: VerificationStatus;
  tests: string[];
  implemented: boolean;
  qualityScore: number;
}

export interface Baseline {
  id: string;
  name: string;
  projectKey: string;
  createdAt: string;
  metrics: CoverageMetrics;
  requirements: BaselineRequirement[];
}

export interface BaselineDiff {
  baselineId: string;
  baselineName: string;
  readinessDelta: number;
  verificationCoverageDelta: number;
  added: string[];
  removed: string[];
  reworded: string[];
  regressed: Array<{ key: string; from: VerificationStatus; to: VerificationStatus }>;
  improved: Array<{ key: string; from: VerificationStatus; to: VerificationStatus }>;
}

/** FNV-1a 32-bit hash, enough to detect wording changes without storing full text twice. */
export function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function createBaseline(
  analysis: TraceAnalysis,
  name: string,
  texts: Record<string, string>,
  now: Date = new Date(),
): Baseline {
  return {
    id: `${analysis.projectKey}-${now.getTime()}`,
    name: name.trim() || `Baseline ${now.toISOString().slice(0, 10)}`,
    projectKey: analysis.projectKey,
    createdAt: now.toISOString(),
    metrics: analysis.metrics,
    requirements: analysis.requirements.map((r) => ({
      key: r.key,
      summary: r.summary,
      textHash: fingerprint(texts[r.key] ?? r.summary),
      verification: r.verification,
      tests: r.tests.map((t) => t.key),
      implemented: r.implemented,
      qualityScore: r.qualityScore,
    })),
  };
}

const RANK: Record<VerificationStatus, number> = {
  verified: 4,
  suspect: 3,
  'not-run': 2,
  failing: 1,
  unverified: 0,
};

export function diffBaseline(
  baseline: Baseline,
  current: TraceAnalysis,
  texts: Record<string, string>,
): BaselineDiff {
  const before = new Map(baseline.requirements.map((r) => [r.key, r]));
  const now = new Map(current.requirements.map((r) => [r.key, r]));
  const added = [...now.keys()].filter((k) => !before.has(k)).sort(compareKeys);
  const removed = [...before.keys()].filter((k) => !now.has(k)).sort(compareKeys);
  const reworded: string[] = [];
  const regressed: BaselineDiff['regressed'] = [];
  const improved: BaselineDiff['improved'] = [];

  for (const [key, cur] of [...now.entries()].sort(([a], [b]) => compareKeys(a, b))) {
    const old = before.get(key);
    if (!old) continue;
    if (fingerprint(texts[key] ?? cur.summary) !== old.textHash) reworded.push(key);
    const delta = RANK[cur.verification] - RANK[old.verification];
    if (delta < 0) regressed.push({ key, from: old.verification, to: cur.verification });
    if (delta > 0) improved.push({ key, from: old.verification, to: cur.verification });
  }

  return {
    baselineId: baseline.id,
    baselineName: baseline.name,
    readinessDelta: current.metrics.readinessScore - baseline.metrics.readinessScore,
    verificationCoverageDelta:
      Math.round((current.metrics.verificationCoverage - baseline.metrics.verificationCoverage) * 1000) / 10,
    added,
    removed,
    reworded,
    regressed,
    improved,
  };
}
