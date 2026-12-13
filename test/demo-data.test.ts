import { describe, expect, it } from 'vitest';
import { analyze } from '../src/core/analyze';
import { classify, resolveConfig } from '../src/core/config';
import type { TraceIssue } from '../src/core/types';
import { DEMO_ITEMS, DEMO_LABEL, REWORD } from '../src/jira/demo-data';

/** Simulates what Jira returns after seedDemoProject() so the demo storyline is tested offline. */
function simulateSeed(): TraceIssue[] {
  const key = (id: string) => `PUMP-${DEMO_ITEMS.findIndex((i) => i.id === id) + 1}`;
  const doneAt = '2026-12-20T10:00:00.000Z';
  const rewordAt = '2026-12-20T10:00:02.000Z';
  const linksOf = new Map<string, string[]>();
  for (const item of DEMO_ITEMS) {
    for (const to of item.links ?? []) {
      linksOf.set(item.id, [...(linksOf.get(item.id) ?? []), to]);
      linksOf.set(to, [...(linksOf.get(to) ?? []), item.id]);
    }
  }
  return DEMO_ITEMS.map((item) => ({
    key: key(item.id),
    summary: item.summary,
    description: item.id === REWORD.id ? REWORD.description : item.description,
    issueType: item.kind === 'implementation' ? 'Story' : 'Task',
    labels: [item.kind, DEMO_LABEL, ...(item.extraLabels ?? [])],
    statusName: item.state,
    statusCategory: item.state === 'done' ? 'done' : item.state === 'inprogress' ? 'indeterminate' : 'new',
    statusCategoryChangedAt: item.state === 'todo' ? null : doneAt,
    links: (linksOf.get(item.id) ?? []).map((id) => ({ type: 'Relates', key: key(id) })),
    lastSpecChangeAt: item.id === REWORD.id ? rewordAt : null,
  }));
}

describe('demo dataset', () => {
  const config = resolveConfig();
  const issues = simulateSeed();
  const a = analyze('PUMP', issues, config);
  const byId = (id: string) => `PUMP-${DEMO_ITEMS.findIndex((i) => i.id === id) + 1}`;
  const gap = (rule: string, id: string) => a.gaps.some((g) => g.rule === rule && g.key === byId(id));

  it('classifies every item as intended', () => {
    DEMO_ITEMS.forEach((item, i) => expect(classify(issues[i], config)).toBe(item.kind));
  });

  it('contains one example of every traceability gap', () => {
    expect(gap('UNCONTROLLED_HAZARD', 'H5')).toBe(true);
    expect(gap('FAILING_VERIFICATION', 'R3')).toBe(true);
    expect(gap('SUSPECT_TRACE', 'R4')).toBe(true);
    expect(gap('UNEXECUTED_VERIFICATION', 'R5')).toBe(true);
    expect(gap('UNVERIFIED_REQUIREMENT', 'R6')).toBe(true);
    expect(gap('UNVERIFIED_REQUIREMENT', 'R9')).toBe(true);
    expect(gap('UNIMPLEMENTED_REQUIREMENT', 'R7')).toBe(true);
    expect(gap('ORPHAN_TEST', 'T11')).toBe(true);
    expect(gap('UNTRACED_CHANGE', 'S10')).toBe(true);
  });

  it('keeps well-formed requirements clean and flags the weak ones', () => {
    const quality = Object.fromEntries(a.requirements.map((r) => [r.key, r.qualityScore]));
    for (const good of ['R1', 'R3', 'R4', 'R5', 'R7', 'R8']) expect(quality[byId(good)]).toBe(100);
    for (const weak of ['R2', 'R6', 'R9']) expect(quality[byId(weak)]).toBeLessThan(80);
  });

  it('lands in the "significant gaps" band so fixes visibly move the score', () => {
    expect(a.metrics.readinessScore).toBeGreaterThanOrEqual(40);
    expect(a.metrics.readinessScore).toBeLessThan(70);
    expect(a.metrics.verifiedRequirements).toBe(3);
  });
});
