import { textToAdf } from './core/adf';
import { analyze } from './core/analyze';
import { createBaseline, diffBaseline } from './core/baseline';
import type { TraceAnalysis } from './core/types';
import { jira, route } from './jira/client';
import { loadProject, validProjectKey, type LoadedProject } from './jira/loader';
import { createLink, pickIssueTypes, pickLinkType } from './jira/meta';
import { getBaseline, getConfig, listBaselines, recentlyCreated, rememberCreated, saveBaseline } from './jira/store';

export interface ProjectAnalysis {
  loaded: LoadedProject;
  analysis: TraceAnalysis;
}

export async function analyzeProject(projectKey: string): Promise<ProjectAnalysis> {
  const key = validProjectKey(projectKey);
  const [config, recent] = await Promise.all([getConfig(key), recentlyCreated(key)]);
  const loaded = await loadProject(key, config, recent);
  return { loaded, analysis: analyze(key, loaded.issues, config) };
}

/** Project key of an issue key ("PUMP-12" -> "PUMP"). */
export function projectOf(issueKey: string): string {
  const m = /^([A-Za-z][A-Za-z0-9_]*)-\d+$/.exec(issueKey.trim());
  if (!m) throw new Error(`"${issueKey}" is not a Jira work item key.`);
  return m[1].toUpperCase();
}

/** No account ids are stored: TraceGuard keeps no personal data. */
export async function snapshotBaseline(projectKey: string, name: string) {
  const { analysis, loaded } = await analyzeProject(projectKey);
  const baseline = createBaseline(analysis, name, loaded.texts);
  const index = await saveBaseline(baseline);
  return {
    baseline: {
      id: baseline.id,
      name: baseline.name,
      createdAt: baseline.createdAt,
      readinessScore: baseline.metrics.readinessScore,
      requirements: baseline.requirements.length,
    },
    baselines: index,
  };
}

export async function compareBaseline(projectKey: string, baselineName?: string) {
  const key = validProjectKey(projectKey);
  const baseline = await getBaseline(key, baselineName);
  if (!baseline) {
    const all = await listBaselines(key);
    return {
      error: all.length
        ? `No baseline named "${baselineName}". Available: ${all.map((b) => b.name).join(', ')}.`
        : `Project ${key} has no baselines yet. Create one first.`,
    };
  }
  const { analysis, loaded } = await analyzeProject(key);
  return {
    ...diffBaseline(baseline, analysis, loaded.texts),
    baselineCreatedAt: baseline.createdAt,
    currentReadiness: analysis.metrics.readinessScore,
  };
}

interface CreateItemInput {
  linkTo: string;
  kind: 'test' | 'requirement';
  summary: string;
  description: string;
}

/**
 * Creates a test case or a risk-control requirement in the project of the item it covers,
 * labels it so TraceGuard classifies it under the project's settings, and links the two.
 */
export async function createLinkedItem(input: CreateItemInput) {
  const target = input.linkTo.trim().toUpperCase();
  const projectKey = projectOf(target);
  const summary = input.summary.trim().slice(0, 250);
  if (!summary) throw new Error('A summary is required.');

  const [types, config, linkType] = await Promise.all([pickIssueTypes(projectKey), getConfig(projectKey), pickLinkType()]);
  // Make sure the target exists and is visible to the user before creating anything.
  await jira(route`/rest/api/3/issue/${target}?fields=summary`);
  const label = config[input.kind].labels[0] ?? input.kind;
  const created = await jira<{ id: string; key: string }>(route`/rest/api/3/issue`, 'POST', {
    fields: {
      project: { key: projectKey },
      issuetype: { id: types.base },
      summary,
      description: textToAdf(input.description ?? ''),
      labels: [label],
    },
  });
  await createLink(linkType, target, created.key);
  await rememberCreated(projectKey, [created.id]);
  return { created: created.key, linkedTo: target, kind: input.kind, linkType };
}

export async function linkItems(fromKey: string, toKey: string) {
  const a = fromKey.trim().toUpperCase();
  const b = toKey.trim().toUpperCase();
  projectOf(a);
  projectOf(b);
  if (a === b) throw new Error('Cannot link a work item to itself.');
  const linkType = await pickLinkType();
  await createLink(linkType, a, b);
  return { linked: [a, b], linkType };
}
