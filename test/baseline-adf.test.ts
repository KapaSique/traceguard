import { describe, expect, it } from 'vitest';
import { adfToText, textToAdf } from '../src/core/adf';
import { analyze } from '../src/core/analyze';
import { createBaseline, diffBaseline, fingerprint } from '../src/core/baseline';
import { resolveConfig } from '../src/core/config';
import { summaryPayload, toMarkdown, gapsPayload, requirementPayload } from '../src/core/report';
import { GOOD_REQ, issue, link } from './fixtures';

const config = resolveConfig();

describe('adf', () => {
  it('flattens paragraphs, breaks and lists', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'The pump shall' }, { type: 'hardBreak' }, { type: 'text', text: 'alarm.' }] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'one' }] }] }] },
      ],
    };
    expect(adfToText(doc)).toBe('The pump shall\nalarm.\none');
    expect(adfToText(null)).toBe('');
    expect(adfToText('plain')).toBe('plain');
  });

  it('round-trips text through textToAdf', () => {
    const adf = textToAdf('## Title\nFirst line\n- a\n- b\nLast');
    expect(adf.content?.map((n) => n.type)).toEqual(['heading', 'paragraph', 'bulletList', 'paragraph']);
    expect(adfToText(adf)).toBe('Title\nFirst line\na\nb\nLast');
  });
});

describe('baseline', () => {
  const issues = () => [
    issue({ key: 'P-1', labels: ['requirement'], summary: 'Req one', description: GOOD_REQ, links: [link('P-2'), link('P-3')] }),
    issue({ key: 'P-2', labels: ['test'], statusCategory: 'done', statusCategoryChangedAt: '2026-12-10T00:00:00Z', links: [link('P-1')] }),
    issue({ key: 'P-3', issueType: 'Story', links: [link('P-1')] }),
  ];

  it('fingerprint is stable and sensitive', () => {
    expect(fingerprint('abc')).toBe(fingerprint('abc'));
    expect(fingerprint('abc')).not.toBe(fingerprint('abd'));
  });

  it('diffs regressions, rewording and additions', () => {
    const before = analyze('P', issues(), config, new Date('2026-12-11T00:00:00Z'));
    const texts = { 'P-1': 'v1' };
    const bl = createBaseline(before, 'Design freeze', texts, new Date('2026-12-11T00:00:00Z'));
    expect(bl.name).toBe('Design freeze');
    expect(bl.requirements[0]).toMatchObject({ key: 'P-1', verification: 'verified', tests: ['P-2'] });

    const later = issues();
    later[0].lastSpecChangeAt = '2026-12-12T00:00:00Z';
    later.push(issue({ key: 'P-4', labels: ['requirement'], description: GOOD_REQ }));
    const after = analyze('P', later, config);
    const diff = diffBaseline(bl, after, { 'P-1': 'v2' });
    expect(diff.added).toEqual(['P-4']);
    expect(diff.reworded).toEqual(['P-1']);
    expect(diff.regressed).toEqual([{ key: 'P-1', from: 'verified', to: 'suspect' }]);
    expect(diff.readinessDelta).toBeLessThan(0);
  });
});

describe('report payloads', () => {
  const a = analyze('P', [
    issue({ key: 'P-1', labels: ['requirement'], summary: 'Fast UI' }),
    issue({ key: 'P-2', labels: ['hazard'], summary: 'Overdose' }),
  ], config);

  it('summary includes verdict, coverage and links', () => {
    const s = summaryPayload(a, 'https://x.atlassian.net');
    expect(s.verdict).toBe('Not audit-ready');
    expect(s.topGaps[0].url).toBe('https://x.atlassian.net/browse/P-2');
    expect(s.coverage.hazardControl).toBe('0/1 (0%)');
  });

  it('filters gaps and clamps limits', () => {
    expect(gapsPayload(a, { severity: 'major' }).gaps.every((g) => g.severity === 'major')).toBe(true);
    expect(gapsPayload(a, { rule: 'uncontrolled_hazard' }).total).toBe(1);
    expect(gapsPayload(a, { limit: 0 }).shown).toBe(1);
  });

  it('explains a requirement and handles unknown keys', () => {
    expect(requirementPayload(a, 'p-1')).toMatchObject({ issue: 'P-1', verification: 'unverified' });
    expect(requirementPayload(a, 'P-2')).toMatchObject({ kind: 'hazard', controlledBy: [] });
    expect(requirementPayload(a, 'P-99')).toHaveProperty('error');
  });

  it('renders a markdown matrix', () => {
    const md = toMarkdown(a);
    expect(md).toContain('| P-1 Fast UI | — | — | — | unverified |');
    expect(md).toContain('CRITICAL');
  });
});
