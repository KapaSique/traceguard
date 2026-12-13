/** Kinds of artifacts in a regulated development trace chain (IEC 62304 / ISO 14971 / ISO 26262 style). */
export type ArtifactKind = 'hazard' | 'requirement' | 'implementation' | 'test' | 'other';

export type StatusCategory = 'new' | 'indeterminate' | 'done';

export type TestResult = 'passed' | 'failed' | 'not-run';

export type Severity = 'critical' | 'major' | 'minor';

export interface IssueLinkRef {
  /** Link type name as shown in Jira, e.g. "Relates", "Blocks", "Verifies". */
  type: string;
  /** Key of the issue on the other end of the link. */
  key: string;
}

/** Product-agnostic snapshot of a Jira work item, enough to compute traceability. */
export interface TraceIssue {
  key: string;
  summary: string;
  /** Plain text of the description (ADF already flattened). */
  description: string;
  issueType: string;
  labels: string[];
  statusName: string;
  statusCategory: StatusCategory;
  /** ISO timestamp of the last status-category change (Jira field `statuscategorychangedate`). */
  statusCategoryChangedAt?: string | null;
  updated?: string | null;
  links: IssueLinkRef[];
  /** ISO timestamp of the latest change to summary or description (from the changelog). */
  lastSpecChangeAt?: string | null;
}

export interface KindRule {
  labels: string[];
  issueTypes: string[];
}

export interface TraceConfig {
  hazard: KindRule;
  requirement: KindRule;
  test: KindRule;
  implementation: KindRule;
  /** Labels that mark a test as failed, whatever its status. */
  failedLabels: string[];
  /**
   * Link type names that count as trace links. Empty means every link type counts
   * (relationship meaning is then inferred from the kinds of the two ends).
   */
  traceLinkTypes: string[];
}

export interface Finding {
  rule: GapRule | LintRule;
  severity: Severity;
  /** Issue the finding is about. */
  key: string;
  message: string;
  /** Related issue keys (e.g. the stale test for a suspect trace). */
  related?: string[];
  /** Short, actionable fix. */
  fix: string;
}

export type GapRule =
  | 'UNCONTROLLED_HAZARD'
  | 'UNVERIFIED_REQUIREMENT'
  | 'FAILING_VERIFICATION'
  | 'UNEXECUTED_VERIFICATION'
  | 'SUSPECT_TRACE'
  | 'UNIMPLEMENTED_REQUIREMENT'
  | 'ORPHAN_TEST'
  | 'UNTRACED_CHANGE';

export type LintRule =
  | 'REQ_NO_SHALL'
  | 'REQ_NOT_SINGULAR'
  | 'REQ_VAGUE_TERM'
  | 'REQ_ESCAPE_CLAUSE'
  | 'REQ_AND_OR'
  | 'REQ_TBD'
  | 'REQ_NOT_MEASURABLE'
  | 'REQ_NO_ACCEPTANCE';

export type VerificationStatus = 'verified' | 'failing' | 'not-run' | 'suspect' | 'unverified';

export interface TestRef {
  key: string;
  summary: string;
  result: TestResult;
  /** When the test last reached its current result (status-category change time). */
  executedAt?: string | null;
  /** True when the requirement changed after this test passed. */
  suspect: boolean;
}

export interface RequirementTrace {
  key: string;
  summary: string;
  status: string;
  hazards: string[];
  implementations: string[];
  tests: TestRef[];
  verification: VerificationStatus;
  implemented: boolean;
  qualityScore: number;
  lint: Finding[];
}

export interface HazardTrace {
  key: string;
  summary: string;
  controls: string[];
}

export interface CoverageMetrics {
  requirements: number;
  hazards: number;
  tests: number;
  implementations: number;
  verifiedRequirements: number;
  implementedRequirements: number;
  controlledHazards: number;
  /** 0..1 */
  verificationCoverage: number;
  implementationCoverage: number;
  hazardControlCoverage: number;
  averageQuality: number;
  /** Total requirement-quality (lint) findings. */
  qualityFindings: number;
  /** 0..100 weighted audit-readiness score. */
  readinessScore: number;
}

export interface TraceAnalysis {
  projectKey: string;
  generatedAt: string;
  metrics: CoverageMetrics;
  requirements: RequirementTrace[];
  hazards: HazardTrace[];
  gaps: Finding[];
  counts: Record<Severity, number>;
}
