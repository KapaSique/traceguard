import type { Finding, Severity, TraceAnalysis } from './types';

const pct = (v: number) => `${Math.round(v * 100)}%`;

export const RULE_TITLES: Record<string, string> = {
  UNCONTROLLED_HAZARD: 'Hazard without risk control',
  UNVERIFIED_REQUIREMENT: 'Requirement without test',
  FAILING_VERIFICATION: 'Failing verification',
  UNEXECUTED_VERIFICATION: 'Tests not executed',
  SUSPECT_TRACE: 'Suspect trace (changed after test passed)',
  UNIMPLEMENTED_REQUIREMENT: 'Requirement not implemented',
  ORPHAN_TEST: 'Test verifies nothing',
  UNTRACED_CHANGE: 'Change without requirement',
  REQ_NO_SHALL: 'No "shall"',
  REQ_NOT_SINGULAR: 'Not singular',
  REQ_VAGUE_TERM: 'Ambiguous term',
  REQ_ESCAPE_CLAUSE: 'Escape clause',
  REQ_AND_OR: '"and/or"',
  REQ_TBD: 'TBD placeholder',
  REQ_NOT_MEASURABLE: 'Not measurable',
  REQ_NO_ACCEPTANCE: 'No acceptance criteria',
};

export function verdict(score: number): string {
  if (score >= 90) return 'Audit-ready';
  if (score >= 70) return 'Minor gaps';
  if (score >= 40) return 'Significant gaps';
  return 'Not audit-ready';
}

function compactFinding(f: Finding, siteUrl?: string) {
  return {
    issue: f.key,
    url: siteUrl ? `${siteUrl}/browse/${f.key}` : undefined,
    severity: f.severity,
    rule: f.rule,
    title: RULE_TITLES[f.rule] ?? f.rule,
    message: f.message,
    related: f.related,
    fix: f.fix,
  };
}

/** Compact summary for Rovo actions and MCP tools: small enough for an LLM context window. */
export function summaryPayload(a: TraceAnalysis, siteUrl?: string, topN = 8) {
  const m = a.metrics;
  return {
    project: a.projectKey,
    generatedAt: a.generatedAt,
    readinessScore: m.readinessScore,
    verdict: verdict(m.readinessScore),
    coverage: {
      verification: `${m.verifiedRequirements}/${m.requirements} (${pct(m.verificationCoverage)})`,
      implementation: `${m.implementedRequirements}/${m.requirements} (${pct(m.implementationCoverage)})`,
      hazardControl: m.hazards ? `${m.controlledHazards}/${m.hazards} (${pct(m.hazardControlCoverage)})` : 'no hazards defined',
      requirementQuality: pct(m.averageQuality),
    },
    artifacts: { requirements: m.requirements, hazards: m.hazards, tests: m.tests, implementation: m.implementations },
    gapCounts: a.counts,
    qualityFindings: m.qualityFindings,
    topGaps: a.gaps.slice(0, topN).map((g) => compactFinding(g, siteUrl)),
  };
}

export function gapsPayload(
  a: TraceAnalysis,
  opts: { severity?: Severity; rule?: string; limit?: number },
  siteUrl?: string,
) {
  const limit = Math.min(Math.max(opts.limit ?? 25, 1), 100);
  const rule = opts.rule?.trim().toUpperCase();
  const filtered = a.gaps.filter(
    (g) => (!opts.severity || g.severity === opts.severity) && (!rule || g.rule === rule),
  );
  return {
    project: a.projectKey,
    total: filtered.length,
    shown: Math.min(limit, filtered.length),
    gaps: filtered.slice(0, limit).map((g) => compactFinding(g, siteUrl)),
  };
}

export function requirementPayload(a: TraceAnalysis, key: string, siteUrl?: string) {
  const upper = key.trim().toUpperCase();
  const r = a.requirements.find((x) => x.key === upper);
  if (!r) {
    const h = a.hazards.find((x) => x.key === upper);
    if (h) return { issue: h.key, kind: 'hazard', summary: h.summary, controlledBy: h.controls };
    return { error: `${upper} is not a requirement or hazard in project ${a.projectKey}.` };
  }
  return {
    issue: r.key,
    url: siteUrl ? `${siteUrl}/browse/${r.key}` : undefined,
    kind: 'requirement',
    summary: r.summary,
    status: r.status,
    verification: r.verification,
    mitigates: r.hazards,
    implementedBy: r.implementations,
    verifiedBy: r.tests.map((t) => ({ test: t.key, summary: t.summary, result: t.result, executedAt: t.executedAt, stale: t.suspect })),
    qualityScore: r.qualityScore,
    qualityFindings: r.lint.map((f) => ({ rule: f.rule, severity: f.severity, message: f.message, fix: f.fix })),
    traceGaps: a.gaps.filter((g) => g.key === r.key).map((g) => compactFinding(g, siteUrl)),
  };
}

export function qualityPayload(a: TraceAnalysis, limit = 20) {
  const worst = [...a.requirements]
    .filter((r) => r.lint.length > 0)
    .sort((x, y) => x.qualityScore - y.qualityScore)
    .slice(0, Math.min(Math.max(limit, 1), 100));
  return {
    project: a.projectKey,
    averageQuality: pct(a.metrics.averageQuality),
    requirementsWithFindings: a.requirements.filter((r) => r.lint.length > 0).length,
    requirements: worst.map((r) => ({
      issue: r.key,
      summary: r.summary,
      qualityScore: r.qualityScore,
      findings: r.lint.map((f) => ({ rule: f.rule, severity: f.severity, message: f.message, fix: f.fix })),
    })),
  };
}

/** Markdown audit report (traceability matrix + gaps), used by the "audit report" action. */
export function toMarkdown(a: TraceAnalysis): string {
  const m = a.metrics;
  const lines: string[] = [];
  lines.push(`# Traceability report: ${a.projectKey}`);
  lines.push(`Generated ${a.generatedAt}. Readiness **${m.readinessScore}/100** (${verdict(m.readinessScore)}).`);
  lines.push('');
  lines.push(`- Verification coverage: ${m.verifiedRequirements}/${m.requirements} (${pct(m.verificationCoverage)})`);
  lines.push(`- Implementation coverage: ${m.implementedRequirements}/${m.requirements} (${pct(m.implementationCoverage)})`);
  if (m.hazards) lines.push(`- Hazard control coverage: ${m.controlledHazards}/${m.hazards} (${pct(m.hazardControlCoverage)})`);
  lines.push(`- Requirement quality: ${pct(m.averageQuality)} (${m.qualityFindings} findings)`);
  lines.push('');
  lines.push('## Traceability matrix');
  lines.push('| Requirement | Hazards | Implemented by | Verified by | Status |');
  lines.push('|---|---|---|---|---|');
  for (const r of a.requirements) {
    const tests = r.tests.map((t) => `${t.key} (${t.suspect ? 'stale' : t.result})`).join(', ') || '—';
    lines.push(
      `| ${r.key} ${r.summary.replace(/\|/g, '/')} | ${r.hazards.join(', ') || '—'} | ${r.implementations.join(', ') || '—'} | ${tests} | ${r.verification} |`,
    );
  }
  lines.push('');
  lines.push(`## Gaps (${a.gaps.length})`);
  for (const g of a.gaps) lines.push(`- **${g.severity.toUpperCase()}** ${g.key}: ${g.message} Fix: ${g.fix}`);
  return lines.join('\n');
}
