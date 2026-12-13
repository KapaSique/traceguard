import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  useProductContext,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import type { Finding, Severity, TestResult, VerificationStatus } from '../core/types';
import { RULE_TITLES } from '../core/report';
import { IssueLink, KeyList, RESULT_APPEARANCE, SeverityLozenge, VERIFICATION_APPEARANCE, VERIFICATION_LABEL } from './shared';

interface ReqDetail {
  issue?: string;
  kind?: 'requirement' | 'hazard';
  error?: string;
  summary?: string;
  verification?: VerificationStatus;
  mitigates?: string[];
  implementedBy?: string[];
  verifiedBy?: Array<{ test: string; result: TestResult; stale: boolean }>;
  qualityScore?: number;
  qualityFindings?: Array<{ rule: string; severity: Severity; message: string; fix: string }>;
  traceGaps?: Array<{ rule: string; severity: Severity; message: string }>;
  controlledBy?: string[];
}

interface LinkedReq {
  key: string;
  summary: string;
  verification: VerificationStatus;
}

interface PanelData {
  kind: string;
  issueKey: string;
  readiness: number;
  detail?: ReqDetail;
  verifies?: LinkedReq[];
  implements?: LinkedReq[];
  gaps?: Finding[];
}

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Inline space="space.100" alignBlock="center" shouldWrap>
      <Text weight="semibold">{label}</Text>
      {children}
    </Inline>
  );
}

function App() {
  const context = useProductContext();
  const siteUrl = context?.siteUrl;
  const issueKey: string | undefined = context?.extension?.issue?.key;
  const [data, setData] = useState<PanelData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!issueKey) return;
    invoke('getIssueTrace', { issueKey })
      .then((r) => {
        const res = r as Result<PanelData>;
        if (res?.ok) setData(res.data);
        else setError(res ? res.error : 'No response from TraceGuard.');
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [issueKey]);

  if (error) {
    return (
      <SectionMessage appearance="error">
        <Text>{error}</Text>
      </SectionMessage>
    );
  }
  if (!data) return <Spinner size="small" />;

  if (data.kind === 'pending') {
    return <Text>TraceGuard has not indexed this work item yet. Reload the page in a few seconds.</Text>;
  }

  if (data.kind === 'requirement' && data.detail) {
    const d = data.detail;
    return (
      <Stack space="space.150">
        <Row label="Requirement">
          <Lozenge appearance={VERIFICATION_APPEARANCE[d.verification!]}>{VERIFICATION_LABEL[d.verification!]}</Lozenge>
          <Text size="small">{`Quality ${d.qualityScore}/100 · project readiness ${data.readiness}/100`}</Text>
        </Row>
        <Row label="Mitigates">
          <KeyList siteUrl={siteUrl} keys={d.mitigates ?? []} />
        </Row>
        <Row label="Implemented by">
          <KeyList siteUrl={siteUrl} keys={d.implementedBy ?? []} />
        </Row>
        <Row label="Verified by">
          {(d.verifiedBy ?? []).length === 0 ? (
            <Text>—</Text>
          ) : (
            (d.verifiedBy ?? []).map((t) => (
              <Inline key={t.test} space="space.050">
                <IssueLink siteUrl={siteUrl} issueKey={t.test} />
                <Lozenge appearance={t.stale ? 'moved' : RESULT_APPEARANCE[t.result]}>{t.stale ? 'stale' : t.result}</Lozenge>
              </Inline>
            ))
          )}
        </Row>
        {(d.traceGaps ?? []).map((g) => (
          <Inline key={g.rule} space="space.100" alignBlock="center">
            <SeverityLozenge severity={g.severity} />
            <Text>{g.message}</Text>
          </Inline>
        ))}
        {(d.qualityFindings ?? []).map((f) => (
          <Inline key={f.rule} space="space.100" alignBlock="center">
            <SeverityLozenge severity={f.severity} />
            <Text>{`${RULE_TITLES[f.rule] ?? f.rule}: ${f.message}`}</Text>
          </Inline>
        ))}
      </Stack>
    );
  }

  if (data.kind === 'hazard' && data.detail) {
    const controls = data.detail.controlledBy ?? [];
    return (
      <Stack space="space.100">
        <Row label="Hazard">
          <Lozenge appearance={controls.length ? 'success' : 'removed'}>{controls.length ? 'Controlled' : 'No risk control'}</Lozenge>
        </Row>
        <Row label="Controlled by">
          <KeyList siteUrl={siteUrl} keys={controls} />
        </Row>
      </Stack>
    );
  }

  const linked = [...(data.verifies ?? []), ...(data.implements ?? [])];
  return (
    <Stack space="space.100">
      <Row label={data.kind === 'test' ? 'Verifies' : data.kind === 'implementation' ? 'Implements' : 'Trace'}>
        {linked.length === 0 ? (
          <Text>{data.kind === 'other' ? 'Not part of the trace chain (no hazard / requirement / test label).' : 'No requirement linked.'}</Text>
        ) : (
          linked.map((r) => (
            <Inline key={r.key} space="space.050">
              <IssueLink siteUrl={siteUrl} issueKey={r.key} />
              <Lozenge appearance={VERIFICATION_APPEARANCE[r.verification]}>{VERIFICATION_LABEL[r.verification]}</Lozenge>
            </Inline>
          ))
        )}
      </Row>
      {(data.gaps ?? []).map((g, i) => (
        <Inline key={`${g.rule}-${i}`} space="space.100" alignBlock="center">
          <SeverityLozenge severity={g.severity} />
          <Text>{g.message}</Text>
        </Inline>
      ))}
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
