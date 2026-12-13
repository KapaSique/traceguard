import { describe, expect, it } from 'vitest';
import { analyze, compareKeys } from '../src/core/analyze';
import { classify, resolveConfig } from '../src/core/config';
import { GOOD_REQ, issue, link } from './fixtures';

const config = resolveConfig();
const now = new Date('2026-12-20T10:00:00Z');

describe('classify', () => {
  it('prefers labels over issue type and is case-insensitive', () => {
    expect(classify({ labels: ['Requirement'], issueType: 'Story' }, config)).toBe('requirement');
    expect(classify({ labels: [], issueType: 'Story' }, config)).toBe('implementation');
    expect(classify({ labels: ['HAZARD'], issueType: 'Task' }, config)).toBe('hazard');
    expect(classify({ labels: [], issueType: 'Epic' }, config)).toBe('other');
  });
});

describe('compareKeys', () => {
  it('orders keys naturally', () => {
    expect(['P-10', 'P-2', 'A-1'].sort(compareKeys)).toEqual(['A-1', 'P-2', 'P-10']);
  });
});

describe('analyze', () => {
  const base = () => [
    issue({ key: 'P-1', labels: ['hazard'], summary: 'Free flow', links: [link('P-2')] }),
    issue({ key: 'P-2', labels: ['requirement'], summary: 'Anti free-flow clamp', description: GOOD_REQ, links: [link('P-1'), link('P-3'), link('P-4')] }),
    issue({ key: 'P-3', issueType: 'Story', summary: 'Implement clamp driver', statusCategory: 'done', links: [link('P-2')] }),
    issue({ key: 'P-4', labels: ['test'], summary: 'Clamp test', statusCategory: 'done', statusCategoryChangedAt: '2026-12-10T10:00:00Z', links: [link('P-2')] }),
  ];

  it('reports a fully traced, verified chain as audit-ready', () => {
    const a = analyze('P', base(), config, now);
    expect(a.gaps).toEqual([]);
    expect(a.requirements[0]).toMatchObject({ key: 'P-2', verification: 'verified', implemented: true, hazards: ['P-1'] });
    expect(a.metrics.readinessScore).toBe(100);
  });

  it('detects an uncontrolled hazard', () => {
    const issues = [...base(), issue({ key: 'P-5', labels: ['hazard'], summary: 'Air in line' })];
    const a = analyze('P', issues, config, now);
    expect(a.gaps.map((g) => [g.rule, g.key])).toContainEqual(['UNCONTROLLED_HAZARD', 'P-5']);
    expect(a.metrics.hazardControlCoverage).toBe(0.5);
  });

  it('detects unverified and unimplemented requirements', () => {
    const issues = [...base(), issue({ key: 'P-6', labels: ['requirement'], description: GOOD_REQ })];
    const a = analyze('P', issues, config, now);
    const rulesFor6 = a.gaps.filter((g) => g.key === 'P-6').map((g) => g.rule);
    expect(rulesFor6).toEqual(['UNVERIFIED_REQUIREMENT', 'UNIMPLEMENTED_REQUIREMENT']);
  });

  it('marks failing verification when a linked test carries a failed label', () => {
    const issues = base();
    issues[3].labels.push('failed');
    const a = analyze('P', issues, config, now);
    expect(a.requirements[0].verification).toBe('failing');
    expect(a.gaps[0]).toMatchObject({ rule: 'FAILING_VERIFICATION', related: ['P-4'], severity: 'critical' });
  });

  it('marks a suspect trace when the requirement changed after the test passed', () => {
    const issues = base();
    issues[1].lastSpecChangeAt = '2026-12-12T09:00:00Z';
    const a = analyze('P', issues, config, now);
    expect(a.requirements[0].verification).toBe('suspect');
    expect(a.requirements[0].tests[0].suspect).toBe(true);
    expect(a.gaps).toEqual([expect.objectContaining({ rule: 'SUSPECT_TRACE', key: 'P-2', related: ['P-4'] })]);
  });

  it('does not mark suspect when the change happened before the test run', () => {
    const issues = base();
    issues[1].lastSpecChangeAt = '2026-12-01T09:00:00Z';
    expect(analyze('P', issues, config, now).requirements[0].verification).toBe('verified');
  });

  it('treats partially executed tests as not-run', () => {
    const issues = [...base(), issue({ key: 'P-7', labels: ['test'], links: [link('P-2')] })];
    issues[1].links.push(link('P-7'));
    const a = analyze('P', issues, config, now);
    expect(a.requirements[0].verification).toBe('not-run');
    expect(a.gaps[0]).toMatchObject({ rule: 'UNEXECUTED_VERIFICATION', related: ['P-7'] });
  });

  it('reports orphan tests and untraced in-progress changes, but not untouched backlog', () => {
    const issues = [
      ...base(),
      issue({ key: 'P-8', labels: ['test'] }),
      issue({ key: 'P-9', issueType: 'Story', statusCategory: 'indeterminate' }),
      issue({ key: 'P-10', issueType: 'Story', statusCategory: 'new' }),
    ];
    const a = analyze('P', issues, config, now);
    const pairs = a.gaps.map((g) => [g.rule, g.key]);
    expect(pairs).toContainEqual(['ORPHAN_TEST', 'P-8']);
    expect(pairs).toContainEqual(['UNTRACED_CHANGE', 'P-9']);
    expect(pairs).not.toContainEqual(['UNTRACED_CHANGE', 'P-10']);
  });

  it('ignores links to issues outside the loaded set and respects traceLinkTypes', () => {
    const issues = base();
    issues[1].links.push(link('OTHER-1'));
    expect(analyze('P', issues, config, now).gaps).toEqual([]);

    const strict = resolveConfig({ traceLinkTypes: ['Verifies'] });
    const a = analyze('P', base(), strict, now);
    expect(a.requirements[0].verification).toBe('unverified');
  });

  it('sorts gaps by severity, then rule, then key', () => {
    const issues = [
      issue({ key: 'P-12', labels: ['test'] }),
      issue({ key: 'P-11', labels: ['requirement'], description: GOOD_REQ }),
      issue({ key: 'P-3', labels: ['hazard'] }),
    ];
    const a = analyze('P', issues, config, now);
    expect(a.gaps.map((g) => g.severity)).toEqual(['critical', 'critical', 'major', 'minor']);
    expect(a.counts).toEqual({ critical: 2, major: 1, minor: 1 });
  });

  it('returns zero readiness for a project without requirements', () => {
    expect(analyze('P', [issue({ key: 'P-1', issueType: 'Story' })], config, now).metrics.readinessScore).toBe(0);
  });
});
