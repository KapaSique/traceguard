import type { TraceIssue } from '../src/core/types';

let n = 0;
export function issue(partial: Partial<TraceIssue> & { key: string }): TraceIssue {
  n++;
  return {
    summary: `Issue ${partial.key}`,
    description: '',
    issueType: 'Task',
    labels: [],
    statusName: 'To Do',
    statusCategory: 'new',
    statusCategoryChangedAt: null,
    updated: null,
    links: [],
    lastSpecChangeAt: null,
    ...partial,
  };
}

export const GOOD_REQ =
  'The pump shall raise an occlusion alarm within 2 s of downstream pressure exceeding 120 kPa.\n' +
  'Acceptance criteria: occlusion simulated at 125 kPa, alarm observed within 2 s in 10 of 10 runs.';

export const link = (key: string, type = 'Relates') => ({ key, type });
