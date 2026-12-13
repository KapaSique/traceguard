import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@forge/api', () => ({
  default: {},
  route: (parts: TemplateStringsArray, ...vals: unknown[]) => parts.reduce((a, p, i) => a + p + (i < vals.length ? String(vals[i]) : ''), ''),
}));
vi.mock('../src/jira/client', async () => {
  const actual = await vi.importActual<typeof import('../src/jira/client')>('../src/jira/client');
  return { ...actual, jira: vi.fn() };
});

import { jira, JiraError } from '../src/jira/client';
import { docIdOf, resolveItemKey, sameRef } from '../src/jira/resolve';

const mockJira = vi.mocked(jira);

/** A tiny fake Jira: GET checks existence, POST is a summary search. */
function fakeJira(existing: string[], summaries: Record<string, string>) {
  mockJira.mockImplementation(async (path, method = 'GET', body?: unknown) => {
    if (method === 'GET') {
      const key = /\/issue\/([^?]+)/.exec(String(path))?.[1];
      if (key && existing.includes(key)) return {};
      throw new JiraError(404, 'Issue does not exist');
    }
    const jql = (body as { jql: string }).jql;
    const phrase = /summary ~ "\\"([^\\]+)\\""/.exec(jql)![1];
    const project = /project = "([^"]+)"/.exec(jql)?.[1];
    const issues = Object.entries(summaries)
      .filter(([k, s]) => s.includes(phrase) && (!project || k.startsWith(`${project}-`)))
      .map(([key, summary]) => ({ key, fields: { summary } }));
    return { issues };
  });
}

const SUMMARIES = {
  'PUMP-10': 'SRS-04 Delivery rate accuracy',
  'PUMP-5': 'HAZ-05 Air in the infusion line not detected',
  'PUMP-30': 'TC-07 Drug library hard limit rejection',
  'PUMP-31': 'Re-test after SRS-04 change', // mentions the ID, but not as its own document ID
};

describe('document IDs', () => {
  it('reads the document ID at the start of a summary', () => {
    expect(docIdOf('SRS-04 Delivery rate accuracy')).toBe('SRS-04');
    expect(docIdOf('[HAZ-05] Air in line')).toBe('HAZ-05');
    expect(docIdOf('Re-test after SRS-04 change')).toBeUndefined();
  });

  it('treats leading zeros as the same document', () => {
    expect(sameRef('SRS-4', 'srs-04')).toBe(true);
    expect(sameRef('SRS-4', 'SRS-40')).toBe(false);
  });
});

describe('resolveItemKey', () => {
  beforeEach(() => {
    mockJira.mockReset();
  });

  it('keeps a key of the home project without calling Jira', async () => {
    fakeJira([], SUMMARIES);
    await expect(resolveItemKey('pump-12', 'PUMP')).resolves.toBe('PUMP-12');
    expect(mockJira).not.toHaveBeenCalled();
  });

  it('maps a document ID to the Jira key within the home project', async () => {
    fakeJira([], SUMMARIES);
    await expect(resolveItemKey('SRS-04', 'PUMP')).resolves.toBe('PUMP-10');
    await expect(resolveItemKey('HAZ-05', 'PUMP')).resolves.toBe('PUMP-5');
  });

  it('maps a document ID across projects when the project is unknown', async () => {
    fakeJira([], SUMMARIES);
    await expect(resolveItemKey('TC-07')).resolves.toBe('PUMP-30');
  });

  it('keeps a real key of another project', async () => {
    fakeJira(['QA-3'], SUMMARIES);
    await expect(resolveItemKey('QA-3', 'PUMP')).resolves.toBe('QA-3');
  });

  it('asks which one when a document ID is ambiguous', async () => {
    fakeJira([], { ...SUMMARIES, 'OTHER-1': 'SRS-04 Delivery rate accuracy' });
    await expect(resolveItemKey('SRS-04')).rejects.toThrow(/several work items: PUMP-10 .*OTHER-1/);
  });

  it('explains when nothing matches', async () => {
    fakeJira([], SUMMARIES);
    await expect(resolveItemKey('SRS-99', 'PUMP')).rejects.toThrow(/can't find SRS-99/);
  });

  it('rejects text that is not a key at all', async () => {
    await expect(resolveItemKey('occlusion alarm')).rejects.toThrow(/neither a Jira work item key/);
  });
});
