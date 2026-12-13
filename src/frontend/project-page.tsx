import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  CodeBlock,
  DonutChart,
  DynamicTable,
  EmptyState,
  Heading,
  Inline,
  LoadingButton,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  ProgressBar,
  SectionMessage,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  Textfield,
  useProductContext,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import type { BaselineDiff } from '../core/baseline';
import type { TraceAnalysis } from '../core/types';
import { RULE_TITLES, toMarkdown, verdict } from '../core/report';
import {
  IssueLink,
  KeyList,
  RESULT_APPEARANCE,
  SeverityLozenge,
  VERIFICATION_APPEARANCE,
  VERIFICATION_LABEL,
  card,
  pct,
} from './shared';

interface BaselineEntry {
  id: string;
  name: string;
  createdAt: string;
  readinessScore: number;
}

interface PageData {
  analysis: TraceAnalysis;
  truncated: boolean;
  baselines: BaselineEntry[];
  demoStage: 'creating' | 'created' | 'linked' | 'done' | null;
}

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

async function call<T>(fn: string, payload: Record<string, unknown> = {}): Promise<T> {
  const res = (await invoke(fn, payload)) as Result<T>;
  if (!res || !res.ok) throw new Error(res ? res.error : 'No response from TraceGuard.');
  return res.data;
}

function MetricCard({ title, value, ratio, hint }: { title: string; value: string; ratio?: number; hint?: string }) {
  return (
    <Box xcss={card}>
      <Stack space="space.100">
        <Text size="small" color="color.text.subtle">
          {title}
        </Text>
        <Heading size="medium">{value}</Heading>
        {ratio !== undefined && (
          <ProgressBar value={ratio} appearance={ratio >= 0.9 ? 'success' : 'default'} ariaLabel={title} />
        )}
        {hint && (
          <Text size="small" color="color.text.subtlest">
            {hint}
          </Text>
        )}
      </Stack>
    </Box>
  );
}

function App() {
  const context = useProductContext();
  const projectKey: string | undefined = context?.extension?.project?.key;
  const siteUrl = context?.siteUrl;

  const [data, setData] = useState<PageData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Uncontrolled field: a controlled UI Kit Textfield round-trips every keystroke through the bridge
  // and drops characters when typing fast. Remounting it via `key` clears it after a save.
  const [baselineName, setBaselineName] = useState('');
  const [baselineField, setBaselineField] = useState(0);
  const [exportOpen, setExportOpen] = useState(false);
  const [diff, setDiff] = useState<BaselineDiff | null>(null);

  const load = useCallback(async () => {
    if (!projectKey) return;
    setLoading(true);
    setError(null);
    try {
      setData(await call<PageData>('getAnalysis', { projectKey }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [projectKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (label: string, fn: () => Promise<string | void>) => {
    setBusy(label);
    setNotice(null);
    setError(null);
    try {
      const msg = await fn();
      if (msg) setNotice(msg);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (!context || (loading && !data)) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="medium" />
        <Text>Tracing hazards, requirements and tests…</Text>
      </Inline>
    );
  }

  const a = data?.analysis;
  const m = a?.metrics;
  const empty = !!a && m!.requirements === 0 && m!.hazards === 0;

  const header = (
    <Inline spread="space-between" alignBlock="center" shouldWrap>
      <Stack space="space.050">
        <Heading size="large">TraceGuard · {projectKey}</Heading>
        <Text color="color.text.subtle">
          Design-controls traceability: hazards → requirements → implementation → verification.
        </Text>
      </Stack>
      <Inline space="space.100">
        {data && data.demoStage !== 'done' && (data.demoStage || empty) && (
          <LoadingButton
            isLoading={busy === 'seed'}
            onClick={() =>
              run('seed', async () => {
                // Each call is one short step (create → link → statuses); loop until the server says done.
                for (let i = 0; i < 5; i++) {
                  const r = await call<{ done: boolean; message: string }>('seedDemo', { projectKey });
                  setNotice(r.message);
                  if (r.done) return r.message;
                }
                throw new Error('Demo setup did not finish. Click the button again to resume.');
              })
            }
          >
            {data.demoStage ? 'Finish loading demo' : 'Load demo dataset'}
          </LoadingButton>
        )}
        {a && !empty && <Button onClick={() => setExportOpen(true)}>Export matrix</Button>}
        <LoadingButton appearance="primary" isLoading={loading} onClick={() => void load()}>
          Re-analyze
        </LoadingButton>
      </Inline>
    </Inline>
  );

  const exportModal = (
    <ModalTransition>
      {exportOpen && a && (
        <Modal onClose={() => setExportOpen(false)} width="x-large">
          <ModalHeader>
            <ModalTitle>Traceability report · {projectKey}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <Stack space="space.100">
              <Text>
                Markdown with the score, the full matrix and every gap. Copy it into a Confluence page or your design history file.
              </Text>
              <CodeBlock language="markdown" text={toMarkdown(a)} />
            </Stack>
          </ModalBody>
          <ModalFooter>
            <Button appearance="primary" onClick={() => setExportOpen(false)}>
              Close
            </Button>
          </ModalFooter>
        </Modal>
      )}
    </ModalTransition>
  );

  return (
    <Stack space="space.300">
      {header}
      {exportModal}
      {error && (
        <SectionMessage appearance="error" title="Something went wrong">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {notice && (
        <SectionMessage appearance="success">
          <Text>{notice}</Text>
        </SectionMessage>
      )}
      {data?.truncated && (
        <SectionMessage appearance="warning">
          <Text>This project has more than 1000 work items; TraceGuard analyzed the first 1000.</Text>
        </SectionMessage>
      )}
      {empty && (
        <EmptyState
          header="No hazards or requirements found yet"
          description="TraceGuard classifies work items by label: hazard, requirement, test (or issue types with those names). Stories, tasks and bugs count as implementation. Link them with any link type. Or load the demo dataset to see it in action."
        />
      )}
      {a && m && !empty && (
        <>
          <Inline space="space.200" shouldWrap alignBlock="stretch">
            <Box xcss={card}>
              <Stack space="space.100">
                <Text size="small" color="color.text.subtle">
                  Audit readiness
                </Text>
                <Heading size="xlarge">{`${m.readinessScore}/100`}</Heading>
                <Lozenge appearance={m.readinessScore >= 90 ? 'success' : m.readinessScore >= 70 ? 'moved' : 'removed'}>
                  {verdict(m.readinessScore)}
                </Lozenge>
              </Stack>
            </Box>
            <MetricCard
              title="Verification coverage"
              value={`${m.verifiedRequirements}/${m.requirements}`}
              ratio={m.verificationCoverage}
              hint="requirements with passing, current tests"
            />
            <MetricCard
              title="Hazard control"
              value={m.hazards ? `${m.controlledHazards}/${m.hazards}` : '—'}
              ratio={m.hazards ? m.hazardControlCoverage : undefined}
              hint="hazards with a risk-control requirement"
            />
            <MetricCard
              title="Implementation"
              value={`${m.implementedRequirements}/${m.requirements}`}
              ratio={m.implementationCoverage}
              hint="requirements with implementing work"
            />
            <MetricCard
              title="Requirement quality"
              value={pct(m.averageQuality)}
              ratio={m.averageQuality}
              hint={`${m.qualityFindings} wording findings`}
            />
          </Inline>

          <Inline space="space.100" alignBlock="center">
            <Text weight="semibold">Gaps:</Text>
            <Lozenge appearance="removed">{`${a.counts.critical} critical`}</Lozenge>
            <Lozenge appearance="moved">{`${a.counts.major} major`}</Lozenge>
            <Lozenge appearance="default">{`${a.counts.minor} minor`}</Lozenge>
            <Text size="small" color="color.text.subtlest">
              {`Analyzed ${new Date(a.generatedAt).toLocaleString()}. Ask the TraceGuard Auditor agent in Rovo to fix them.`}
            </Text>
          </Inline>

          <Tabs id="traceguard-tabs">
            <TabList>
              <Tab>{`Gaps (${a.gaps.length})`}</Tab>
              <Tab>Trace matrix</Tab>
              <Tab>Requirement quality</Tab>
              <Tab>Hazards</Tab>
              <Tab>Baselines</Tab>
            </TabList>

            <TabPanel>
              <Box padding="space.200">
                <DynamicTable
                  caption="Traceability gaps, most severe first"
                  rowsPerPage={15}
                  emptyView={<Text>No traceability gaps. The trace chain is complete.</Text>}
                  head={{
                    cells: [
                      { key: 'sev', content: 'Severity', width: 9 },
                      { key: 'issue', content: 'Work item', width: 9 },
                      { key: 'gap', content: 'Gap', width: 18 },
                      { key: 'msg', content: 'Finding' },
                      { key: 'fix', content: 'How to fix' },
                      { key: 'act', content: '', width: 12 },
                    ],
                  }}
                  rows={a.gaps.map((g, i) => ({
                    key: `gap-${i}`,
                    cells: [
                      { key: 'sev', content: <SeverityLozenge severity={g.severity} /> },
                      { key: 'issue', content: <IssueLink siteUrl={siteUrl} issueKey={g.key} /> },
                      { key: 'gap', content: RULE_TITLES[g.rule] ?? g.rule },
                      {
                        key: 'msg',
                        content: (
                          <Stack space="space.050">
                            <Text>{g.message}</Text>
                            {g.related?.length ? <KeyList siteUrl={siteUrl} keys={g.related} /> : null}
                          </Stack>
                        ),
                      },
                      { key: 'fix', content: g.fix },
                      {
                        key: 'act',
                        content:
                          g.rule === 'UNVERIFIED_REQUIREMENT' ? (
                            <LoadingButton
                              spacing="compact"
                              isLoading={busy === `stub-${g.key}`}
                              onClick={() =>
                                run(`stub-${g.key}`, async () => {
                                  const req = a.requirements.find((r) => r.key === g.key);
                                  const r = await call<{ created: string }>('createTestStub', {
                                    requirementKey: g.key,
                                    summary: `Verify: ${req?.summary ?? g.key}`,
                                  });
                                  return `Created test ${r.created} linked to ${g.key}. Fill in its steps and run it.`;
                                })
                              }
                            >
                              Add test stub
                            </LoadingButton>
                          ) : (
                            ''
                          ),
                      },
                    ],
                  }))}
                />
              </Box>
            </TabPanel>

            <TabPanel>
              <Box padding="space.200">
                <Stack space="space.200">
                  <Inline space="space.400" alignBlock="center" shouldWrap>
                    <DonutChart
                      title="Verification status"
                      width={320}
                      height={220}
                      data={(Object.keys(VERIFICATION_LABEL) as Array<keyof typeof VERIFICATION_LABEL>)
                        .map((s) => ({ status: VERIFICATION_LABEL[s], count: a.requirements.filter((r) => r.verification === s).length }))
                        .filter((d) => d.count > 0)}
                      colorAccessor="status"
                      valueAccessor="count"
                      labelAccessor="status"
                    />
                  </Inline>
                  <DynamicTable
                    caption="Requirement → hazard / implementation / verification"
                    rowsPerPage={20}
                    head={{
                      cells: [
                        { key: 'req', content: 'Requirement', width: 28 },
                        { key: 'haz', content: 'Mitigates' },
                        { key: 'impl', content: 'Implemented by' },
                        { key: 'tests', content: 'Verified by', width: 22 },
                        { key: 'status', content: 'Verification' },
                        { key: 'q', content: 'Quality' },
                      ],
                    }}
                    rows={a.requirements.map((r) => ({
                      key: r.key,
                      cells: [
                        {
                          key: 'req',
                          content: (
                            <Stack space="space.0">
                              <IssueLink siteUrl={siteUrl} issueKey={r.key} />
                              <Text size="small">{r.summary}</Text>
                            </Stack>
                          ),
                        },
                        { key: 'haz', content: <KeyList siteUrl={siteUrl} keys={r.hazards} /> },
                        { key: 'impl', content: <KeyList siteUrl={siteUrl} keys={r.implementations} /> },
                        {
                          key: 'tests',
                          content:
                            r.tests.length === 0 ? (
                              <Text color="color.text.subtlest">—</Text>
                            ) : (
                              <Stack space="space.050">
                                {r.tests.map((t) => (
                                  <Inline key={t.key} space="space.050" alignBlock="center">
                                    <IssueLink siteUrl={siteUrl} issueKey={t.key} />
                                    <Lozenge appearance={t.suspect ? 'moved' : RESULT_APPEARANCE[t.result]}>
                                      {t.suspect ? 'stale' : t.result}
                                    </Lozenge>
                                  </Inline>
                                ))}
                              </Stack>
                            ),
                        },
                        {
                          key: 'status',
                          content: (
                            <Lozenge appearance={VERIFICATION_APPEARANCE[r.verification]}>
                              {VERIFICATION_LABEL[r.verification]}
                            </Lozenge>
                          ),
                        },
                        { key: 'q', content: `${r.qualityScore}` },
                      ],
                    }))}
                  />
                </Stack>
              </Box>
            </TabPanel>

            <TabPanel>
              <Box padding="space.200">
                <DynamicTable
                  caption="Requirement wording findings (INCOSE-style rules), weakest first"
                  rowsPerPage={15}
                  emptyView={<Text>Every requirement is singular, measurable and has acceptance criteria.</Text>}
                  head={{
                    cells: [
                      { key: 'req', content: 'Requirement', width: 30 },
                      { key: 'score', content: 'Score', width: 8 },
                      { key: 'f', content: 'Findings' },
                    ],
                  }}
                  rows={[...a.requirements]
                    .filter((r) => r.lint.length > 0)
                    .sort((x, y) => x.qualityScore - y.qualityScore)
                    .map((r) => ({
                      key: r.key,
                      cells: [
                        {
                          key: 'req',
                          content: (
                            <Stack space="space.0">
                              <IssueLink siteUrl={siteUrl} issueKey={r.key} />
                              <Text size="small">{r.summary}</Text>
                            </Stack>
                          ),
                        },
                        { key: 'score', content: `${r.qualityScore}` },
                        {
                          key: 'f',
                          content: (
                            <Stack space="space.050">
                              {r.lint.map((f) => (
                                // Stacked, not inline: next to a long text the lozenge shrinks to "cri…".
                                <Stack key={f.rule} space="space.025">
                                  <Inline>
                                    <SeverityLozenge severity={f.severity} />
                                  </Inline>
                                  <Text>{`${f.message} ${f.fix}`}</Text>
                                </Stack>
                              ))}
                            </Stack>
                          ),
                        },
                      ],
                    }))}
                />
              </Box>
            </TabPanel>

            <TabPanel>
              <Box padding="space.200">
                <DynamicTable
                  caption="Hazards (ISO 14971) and their risk-control requirements"
                  emptyView={<Text>No hazards found. Label work items with 'hazard' to include them.</Text>}
                  head={{
                    cells: [
                      { key: 'h', content: 'Hazard', width: 45 },
                      { key: 'c', content: 'Controlled by' },
                      { key: 's', content: 'Status' },
                    ],
                  }}
                  rows={a.hazards.map((h) => ({
                    key: h.key,
                    cells: [
                      {
                        key: 'h',
                        content: (
                          <Stack space="space.0">
                            <IssueLink siteUrl={siteUrl} issueKey={h.key} />
                            <Text size="small">{h.summary}</Text>
                          </Stack>
                        ),
                      },
                      { key: 'c', content: <KeyList siteUrl={siteUrl} keys={h.controls} /> },
                      {
                        key: 's',
                        content: (
                          <Lozenge appearance={h.controls.length ? 'success' : 'removed'}>
                            {h.controls.length ? 'Controlled' : 'Uncontrolled'}
                          </Lozenge>
                        ),
                      },
                    ],
                  }))}
                />
              </Box>
            </TabPanel>

            <TabPanel>
              <Box padding="space.200">
                <Stack space="space.200">
                  <Text>
                    A baseline freezes today’s trace matrix (for example at a design freeze or release). Compare later to
                    see what regressed, improved or was reworded since.
                  </Text>
                  <Inline space="space.100" alignBlock="end">
                    <Textfield
                      key={`baseline-name-${baselineField}`}
                      name="baselineName"
                      placeholder="Baseline name, e.g. Release 2.1 design freeze"
                      onChange={(e) => setBaselineName(e.target.value)}
                    />
                    <LoadingButton
                      appearance="primary"
                      isLoading={busy === 'baseline'}
                      onClick={() =>
                        run('baseline', async () => {
                          const r = await call<{ baseline: { name: string; readinessScore: number } }>('createBaseline', {
                            projectKey,
                            name: baselineName,
                          });
                          setBaselineName('');
                          setBaselineField((n) => n + 1);
                          return `Baseline "${r.baseline.name}" saved at readiness ${r.baseline.readinessScore}/100.`;
                        })
                      }
                    >
                      Create baseline
                    </LoadingButton>
                  </Inline>
                  <DynamicTable
                    emptyView={<Text>No baselines yet.</Text>}
                    head={{
                      cells: [
                        { key: 'n', content: 'Baseline' },
                        { key: 'd', content: 'Created' },
                        { key: 's', content: 'Readiness' },
                        { key: 'a', content: '' },
                      ],
                    }}
                    rows={(data?.baselines ?? []).map((b) => ({
                      key: b.id,
                      cells: [
                        { key: 'n', content: b.name },
                        { key: 'd', content: new Date(b.createdAt).toLocaleString() },
                        { key: 's', content: `${b.readinessScore}/100` },
                        {
                          key: 'a',
                          content: (
                            <Button
                              spacing="compact"
                              onClick={() =>
                                run(`cmp-${b.id}`, async () => {
                                  setDiff(await call<BaselineDiff>('compareBaseline', { projectKey, baselineId: b.id }));
                                })
                              }
                            >
                              Compare with now
                            </Button>
                          ),
                        },
                      ],
                    }))}
                  />
                  {diff && <DiffView diff={diff} siteUrl={siteUrl} />}
                </Stack>
              </Box>
            </TabPanel>
          </Tabs>
        </>
      )}
    </Stack>
  );
}

function DiffView({ diff, siteUrl }: { diff: BaselineDiff; siteUrl?: string }) {
  const sign = (n: number) => (n > 0 ? `+${n}` : `${n}`);
  return (
    <Box xcss={card}>
      <Stack space="space.100">
        <Heading size="small">{`Since "${diff.baselineName}"`}</Heading>
        <Text>{`Readiness ${sign(diff.readinessDelta)} points, verification coverage ${sign(diff.verificationCoverageDelta)} pp.`}</Text>
        <Inline space="space.100" alignBlock="center">
          <Text weight="semibold">Regressed:</Text>
          {diff.regressed.length ? (
            diff.regressed.map((r) => (
              <Inline key={r.key} space="space.050">
                <IssueLink siteUrl={siteUrl} issueKey={r.key} />
                <Lozenge appearance="removed">{`${r.from} → ${r.to}`}</Lozenge>
              </Inline>
            ))
          ) : (
            <Text color="color.text.subtlest">—</Text>
          )}
        </Inline>
        <Inline space="space.100" alignBlock="center">
          <Text weight="semibold">Improved:</Text>
          {diff.improved.length ? (
            diff.improved.map((r) => (
              <Inline key={r.key} space="space.050">
                <IssueLink siteUrl={siteUrl} issueKey={r.key} />
                <Lozenge appearance="success">{`${r.from} → ${r.to}`}</Lozenge>
              </Inline>
            ))
          ) : (
            <Text color="color.text.subtlest">—</Text>
          )}
        </Inline>
        <Inline space="space.100">
          <Text weight="semibold">Reworded:</Text>
          <KeyList siteUrl={siteUrl} keys={diff.reworded} />
        </Inline>
        <Inline space="space.100">
          <Text weight="semibold">Added:</Text>
          <KeyList siteUrl={siteUrl} keys={diff.added} />
          <Text weight="semibold">Removed:</Text>
          <KeyList siteUrl={siteUrl} keys={diff.removed} />
        </Inline>
      </Stack>
    </Box>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
