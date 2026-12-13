import { describe, expect, it, vi } from 'vitest';

vi.mock('@forge/api', () => ({ default: {}, route: () => '' }));
vi.mock('@forge/kvs', () => ({ kvs: {} }));

import { toTraceIssue } from '../src/jira/loader';

describe('toTraceIssue', () => {
  const raw = {
    id: '1',
    key: 'PUMP-1',
    fields: { summary: 'Rate controller', issuetype: { id: '10237', name: 'История' }, labels: [] },
  };

  it('uses the untranslated issue type name on localized sites', () => {
    expect(toTraceIssue(raw, new Map([['10237', 'Story']])).issueType).toBe('Story');
  });

  it('falls back to the localized name when the mapping is unavailable', () => {
    expect(toTraceIssue(raw).issueType).toBe('История');
  });
});
