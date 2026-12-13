import Resolver from '@forge/resolver';
import { classify } from './core/config';
import { requirementPayload } from './core/report';
import { DEMO_LABEL } from './jira/demo-data';
import { demoStage, seedDemoStep } from './jira/seed';
import { clearDemoState, getConfig, listBaselines } from './jira/store';
import { analyzeProject, compareBaseline, createLinkedItem, projectOf, snapshotBaseline } from './service';

const resolver = new Resolver();

type Ctx = { extension?: { project?: { key?: string }; issue?: { key?: string } } };

function projectFrom(payload: { projectKey?: string } | undefined, context: Ctx): string {
  const key = context.extension?.project?.key ?? payload?.projectKey;
  if (!key) throw new Error('No project in context.');
  return key;
}

async function wrap<T>(fn: () => Promise<T>): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    console.error('TraceGuard resolver failed:', error);
    return { ok: false, error };
  }
}

resolver.define('getAnalysis', ({ payload, context }) =>
  wrap(async () => {
    const projectKey = projectFrom(payload as { projectKey?: string }, context as Ctx);
    const { analysis, loaded } = await analyzeProject(projectKey);
    const [baselines, recorded] = await Promise.all([listBaselines(projectKey), demoStage(projectKey)]);
    let stage = recorded;
    // Someone deleted the demo work items: forget the seed so the dataset can be loaded again.
    if (stage === 'done' && !loaded.truncated && !loaded.issues.some((i) => i.labels.includes(DEMO_LABEL))) {
      await clearDemoState(analysis.projectKey);
      stage = undefined;
    }
    return { analysis, truncated: loaded.truncated, baselines, demoStage: stage ?? null };
  }),
);

/** One step of the demo seed; the page calls it until `done` (see jira/seed.ts). */
resolver.define('seedDemo', ({ payload, context }) =>
  wrap(() => seedDemoStep(projectFrom(payload as { projectKey?: string }, context as Ctx))),
);

resolver.define('createBaseline', ({ payload, context }) =>
  wrap(() => {
    const p = payload as { projectKey?: string; name?: string };
    return snapshotBaseline(projectFrom(p, context as Ctx), p.name ?? '');
  }),
);

resolver.define('compareBaseline', ({ payload, context }) =>
  wrap(() => {
    const p = payload as { projectKey?: string; baselineId?: string };
    return compareBaseline(projectFrom(p, context as Ctx), p.baselineId);
  }),
);

resolver.define('createTestStub', ({ payload }) =>
  wrap(() => {
    const p = payload as { requirementKey: string; summary: string };
    return createLinkedItem({
      linkTo: p.requirementKey,
      kind: 'test',
      summary: p.summary,
      description: `Verifies ${p.requirementKey}.\nSteps: (to be written)\nExpected result: (to be written)`,
    });
  }),
);

resolver.define('getConfig', ({ payload, context }) =>
  wrap(() => getConfig(projectFrom(payload as { projectKey?: string }, context as Ctx))),
);

/** Issue panel: where does this work item sit in the trace chain? */
resolver.define('getIssueTrace', ({ payload, context }) =>
  wrap(async () => {
    const issueKey = (context as Ctx).extension?.issue?.key ?? (payload as { issueKey?: string }).issueKey;
    if (!issueKey) throw new Error('No work item in context.');
    const projectKey = projectOf(issueKey);
    const { analysis, loaded } = await analyzeProject(projectKey);
    const config = await getConfig(projectKey);
    const issue = loaded.issues.find((i) => i.key === issueKey);
    // Not loaded: just created (search index lag) or beyond the 1,000-item analysis window.
    if (!issue) return { kind: 'pending', issueKey, readiness: analysis.metrics.readinessScore };
    const kind = classify(issue, config);
    if (kind === 'requirement' || kind === 'hazard') {
      return { kind, issueKey, detail: requirementPayload(analysis, issueKey), readiness: analysis.metrics.readinessScore };
    }
    const verifies = analysis.requirements.filter((r) => r.tests.some((t) => t.key === issueKey)).map((r) => ({ key: r.key, summary: r.summary, verification: r.verification }));
    const implementsReqs = analysis.requirements.filter((r) => r.implementations.includes(issueKey)).map((r) => ({ key: r.key, summary: r.summary, verification: r.verification }));
    const gaps = analysis.gaps.filter((g) => g.key === issueKey || g.related?.includes(issueKey));
    return { kind, issueKey, verifies, implements: implementsReqs, gaps, readiness: analysis.metrics.readinessScore };
  }),
);

export const handler = resolver.getDefinitions();
