import React from 'react';
import { Link, Lozenge, Text, xcss } from '@forge/react';
import type { Severity, TestResult, VerificationStatus } from '../core/types';

export type LozengeAppearance = 'success' | 'removed' | 'inprogress' | 'moved' | 'new' | 'default';

export const SEVERITY_APPEARANCE: Record<Severity, LozengeAppearance> = {
  critical: 'removed',
  major: 'moved',
  minor: 'default',
};

export const VERIFICATION_APPEARANCE: Record<VerificationStatus, LozengeAppearance> = {
  verified: 'success',
  suspect: 'moved',
  'not-run': 'inprogress',
  failing: 'removed',
  unverified: 'removed',
};

export const VERIFICATION_LABEL: Record<VerificationStatus, string> = {
  verified: 'Verified',
  suspect: 'Stale evidence',
  'not-run': 'Not executed',
  failing: 'Failing',
  unverified: 'No test',
};

export const RESULT_APPEARANCE: Record<TestResult, LozengeAppearance> = {
  passed: 'success',
  failed: 'removed',
  'not-run': 'default',
};

export const card = xcss({
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius',
  padding: 'space.200',
  minWidth: '180px',
});

export function IssueLink({ siteUrl, issueKey }: { siteUrl?: string; issueKey: string }) {
  if (!siteUrl) return <Text>{issueKey}</Text>;
  return (
    <Link href={`${siteUrl}/browse/${issueKey}`} openNewTab>
      {issueKey}
    </Link>
  );
}

export function KeyList({ siteUrl, keys }: { siteUrl?: string; keys: string[] }) {
  if (keys.length === 0) return <Text color="color.text.subtlest">—</Text>;
  return (
    <Text>
      {keys.map((k, i) => (
        <React.Fragment key={k}>
          {i > 0 ? ', ' : ''}
          <IssueLink siteUrl={siteUrl} issueKey={k} />
        </React.Fragment>
      ))}
    </Text>
  );
}

export function SeverityLozenge({ severity }: { severity: Severity }) {
  return <Lozenge appearance={SEVERITY_APPEARANCE[severity]}>{severity}</Lozenge>;
}

export const pct = (v: number) => `${Math.round(v * 100)}%`;
