import { gapsPayload, qualityPayload, requirementPayload, summaryPayload, toMarkdown } from './core/report';
import type { Severity } from './core/types';
import { jira, route } from './jira/client';
import { resolveItemKey } from './jira/resolve';
import { analyzeProject, compareBaseline, createLinkedItem, linkItems, projectOf, snapshotBaseline } from './service';

/**
 * Rovo action and MCP tool handlers. Every handler:
 * - resolves the project from explicit input, then from the Jira context Rovo passes;
 * - reads and writes Jira as the invoking user (see jira/client.ts);
 * - returns JSON the agent can turn into prose, or { error } with a sentence it can relay.
 */

interface ActionPayload {
  [input: string]: unknown;
  context?: { jira?: { issueKey?: string; projectKey?: string }; cloudId?: string };
}

// A warm function container can serve several sites, so the cache is keyed by cloud id.
const siteUrlCache = new Map<string, string>();
async function siteUrl(payload: ActionPayload): Promise<string | undefined> {
  const cloudId = payload.context?.cloudId;
  if (cloudId && siteUrlCache.has(cloudId)) return siteUrlCache.get(cloudId);
  try {
    const info = await jira<{ baseUrl?: string }>(route`/rest/api/3/serverInfo`);
    const url = info.baseUrl?.replace(/\/$/, '');
    if (url && cloudId) siteUrlCache.set(cloudId, url);
    return url;
  } catch {
    return undefined;
  }
}

/** Rovo may pass numbers as strings. */
function num(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.trim()) : NaN;
  return Number.isFinite(n) ? Math.trunc(n) : undefined;
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

function resolveProject(payload: ActionPayload): string {
  const explicit = str(payload.projectKey);
  if (explicit) return explicit.toUpperCase();
  const ctx = payload.context?.jira;
  if (ctx?.projectKey) return ctx.projectKey.toUpperCase();
  const issueKey = str(payload.issueKey) ?? ctx?.issueKey;
  if (issueKey) return projectOf(issueKey);
  throw new Error('Which Jira project should I check? Please give me its key (for example PUMP).');
}

/** The project the user is working in, if Rovo or the user told us. */
function homeProject(payload: ActionPayload): string | undefined {
  const explicit = str(payload.projectKey);
  if (explicit) return explicit.toUpperCase();
  const ctx = payload.context?.jira;
  if (ctx?.projectKey) return ctx.projectKey.toUpperCase();
  if (ctx?.issueKey) {
    try {
      return projectOf(ctx.issueKey);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** Jira key or document ID ("SRS-04") -> Jira key. */
const resolveKey = (ref: string, payload: ActionPayload) => resolveItemKey(ref, homeProject(payload));

async function safely<T>(fn: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await fn();
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error('TraceGuard action failed:', message);
    return { error: message };
  }
}

const SEVERITIES: Severity[] = ['critical', 'major', 'minor'];

export const getTraceSummary = (payload: ActionPayload) =>
  safely(async () => {
    const { analysis, loaded } = await analyzeProject(resolveProject(payload));
    return { ...summaryPayload(analysis, await siteUrl(payload)), truncated: loaded.truncated || undefined };
  });

export const listTraceGaps = (payload: ActionPayload) =>
  safely(async () => {
    const { analysis } = await analyzeProject(resolveProject(payload));
    const sev = str(payload.severity)?.toLowerCase() as Severity | undefined;
    return gapsPayload(
      analysis,
      {
        severity: sev && SEVERITIES.includes(sev) ? sev : undefined,
        rule: str(payload.rule),
        limit: num(payload.limit),
      },
      await siteUrl(payload),
    );
  });

export const getRequirementTrace = (payload: ActionPayload) =>
  safely(async () => {
    const ref = str(payload.issueKey) ?? payload.context?.jira?.issueKey;
    if (!ref) throw new Error('Which requirement or hazard? Please give me its key (PUMP-12) or document ID (SRS-04).');
    const issueKey = await resolveKey(ref, payload);
    const { analysis } = await analyzeProject(projectOf(issueKey));
    return requirementPayload(analysis, issueKey, await siteUrl(payload));
  });

export const checkRequirementQuality = (payload: ActionPayload) =>
  safely(async () => {
    const explicit = str(payload.issueKey) ? await resolveKey(str(payload.issueKey)!, payload) : undefined;
    // An explicit project wins; otherwise the work item the user is looking at, if any.
    const issueKey = explicit ?? (str(payload.projectKey) ? undefined : payload.context?.jira?.issueKey);
    const { analysis } = await analyzeProject(issueKey ? projectOf(issueKey) : resolveProject(payload));
    if (issueKey) {
      const r = analysis.requirements.find((x) => x.key === issueKey.toUpperCase());
      if (r) return { issue: r.key, summary: r.summary, qualityScore: r.qualityScore, findings: r.lint };
      // The user named a work item that is not a requirement; a context item just falls back to the project.
      if (explicit) return { error: `${explicit} is not classified as a requirement.` };
    }
    return qualityPayload(analysis, num(payload.limit) ?? 20);
  });

export const getAuditReport = (payload: ActionPayload) =>
  safely(async () => {
    const { analysis } = await analyzeProject(resolveProject(payload));
    const markdown = toMarkdown(analysis);
    return { project: analysis.projectKey, readinessScore: analysis.metrics.readinessScore, markdown: markdown.slice(0, 60000) };
  });

export const createVerificationTest = (payload: ActionPayload) =>
  safely(async () => {
    const ref = str(payload.requirementKey);
    if (!ref) throw new Error('Which requirement does the test verify?');
    const requirementKey = await resolveKey(ref, payload);
    const steps = str(payload.testSteps) ?? '';
    const expected = str(payload.expectedResult);
    return createLinkedItem({
      linkTo: requirementKey,
      kind: 'test',
      summary: str(payload.testSummary) ?? `Verify ${requirementKey}`,
      description: [`Verifies ${requirementKey.toUpperCase()}.`, steps && `Steps:\n${steps}`, expected && `Expected result: ${expected}`]
        .filter(Boolean)
        .join('\n'),
    });
  });

export const createRiskControl = (payload: ActionPayload) =>
  safely(async () => {
    const ref = str(payload.hazardKey);
    const statement = str(payload.requirementStatement);
    if (!ref || !statement) throw new Error('I need the hazard key and the requirement statement.');
    const hazardKey = await resolveKey(ref, payload);
    const acceptance = str(payload.acceptanceCriteria);
    return createLinkedItem({
      linkTo: hazardKey,
      kind: 'requirement',
      summary: str(payload.requirementSummary) ?? `Risk control for ${hazardKey.toUpperCase()}`,
      description: [statement, acceptance && `Acceptance criteria: ${acceptance}`, `Risk control measure for ${hazardKey.toUpperCase()} (ISO 14971).`]
        .filter(Boolean)
        .join('\n'),
    });
  });

export const linkTraceItems = (payload: ActionPayload) =>
  safely(async () => {
    const from = str(payload.fromKey);
    const to = str(payload.toKey);
    if (!from || !to) throw new Error('I need both work item keys to link.');
    const [a, b] = await Promise.all([resolveKey(from, payload), resolveKey(to, payload)]);
    return linkItems(a, b);
  });

export const createAuditBaseline = (payload: ActionPayload) =>
  safely(async () => snapshotBaseline(resolveProject(payload), str(payload.name) ?? ''));

export const compareWithBaseline = (payload: ActionPayload) =>
  safely(async () => compareBaseline(resolveProject(payload), str(payload.baselineName)));
