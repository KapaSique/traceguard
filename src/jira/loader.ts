import { adfToText } from '../core/adf';
import { classify } from '../core/config';
import type { IssueLinkRef, StatusCategory, TraceConfig, TraceIssue } from '../core/types';
import { jira, route } from './client';
import { projectIssueTypes } from './meta';

export const MAX_ISSUES = 1000;
const PAGE = 100;
const FIELDS = ['summary', 'description', 'issuetype', 'labels', 'status', 'statuscategorychangedate', 'updated', 'issuelinks'];

interface RawIssue {
  id: string;
  key: string;
  fields: {
    summary?: string;
    description?: unknown;
    issuetype?: { id?: string; name?: string };
    labels?: string[];
    status?: { name?: string; statusCategory?: { key?: string } };
    statuscategorychangedate?: string | null;
    updated?: string | null;
    issuelinks?: Array<{
      type?: { name?: string };
      inwardIssue?: { key: string };
      outwardIssue?: { key: string };
    }>;
  };
}

interface SearchResult {
  issues?: RawIssue[];
  nextPageToken?: string | null;
  isLast?: boolean;
}

interface ChangelogPage {
  issueChangeLogs?: Array<{
    issueId: string;
    // Documented as a date-time string, but the live API returns epoch milliseconds. Accept both.
    changeHistories?: Array<{ created: string | number; items?: Array<{ field?: string; fieldId?: string }> }>;
  }>;
  nextPageToken?: string | null;
}

export interface LoadedProject {
  projectKey: string;
  issues: TraceIssue[];
  /** Full requirement text by key, for baseline fingerprints. */
  texts: Record<string, string>;
  truncated: boolean;
}

export function validProjectKey(key: string): string {
  const k = key.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]{0,19}$/.test(k)) throw new Error(`"${key}" is not a valid Jira project key.`);
  return k;
}

/**
 * `typeNames` maps issue type id -> untranslated (English) name, so classification by type
 * also works on sites whose UI language renames "Story" to "История".
 */
export function toTraceIssue(raw: RawIssue, typeNames?: Map<string, string>): TraceIssue {
  const f = raw.fields ?? {};
  const cat = f.status?.statusCategory?.key;
  const statusCategory: StatusCategory = cat === 'done' || cat === 'indeterminate' ? cat : 'new';
  const links: IssueLinkRef[] = [];
  for (const l of f.issuelinks ?? []) {
    const other = l.inwardIssue?.key ?? l.outwardIssue?.key;
    if (other) links.push({ type: l.type?.name ?? 'Relates', key: other });
  }
  return {
    key: raw.key,
    summary: f.summary ?? '',
    description: adfToText(f.description),
    issueType: (f.issuetype?.id && typeNames?.get(f.issuetype.id)) || f.issuetype?.name || '',
    labels: f.labels ?? [],
    statusName: f.status?.name ?? '',
    statusCategory,
    statusCategoryChangedAt: f.statuscategorychangedate ?? null,
    updated: f.updated ?? null,
    links,
  };
}

/**
 * Loads up to MAX_ISSUES work items of a project, newest first.
 * `reconcileIds` are ids created moments ago that search may not index yet (max 50).
 */
export async function loadProject(
  projectKey: string,
  config: TraceConfig,
  reconcileIds: number[] = [],
): Promise<LoadedProject> {
  const key = validProjectKey(projectKey);
  const raws: RawIssue[] = [];
  let nextPageToken: string | undefined;
  let truncated = false;
  const reconcile = reconcileIds.slice(0, 50);
  // Needs create permission; without it, fall back to the localized names in the search result.
  const typeNamesPromise = projectIssueTypes(key)
    .then((types) => new Map(types.filter((t) => t.untranslatedName).map((t) => [t.id, t.untranslatedName!])))
    .catch(() => new Map<string, string>());
  do {
    const page = await jira<SearchResult>(route`/rest/api/3/search/jql`, 'POST', {
      jql: `project = "${key}" ORDER BY created DESC`,
      fields: FIELDS,
      maxResults: PAGE,
      ...(reconcile.length ? { reconcileIssues: reconcile } : {}),
      ...(nextPageToken ? { nextPageToken } : {}),
    });
    raws.push(...(page.issues ?? []));
    nextPageToken = page.isLast ? undefined : page.nextPageToken ?? undefined;
    if (raws.length >= MAX_ISSUES && nextPageToken) {
      truncated = true;
      break;
    }
  } while (nextPageToken);

  const typeNames = await typeNamesPromise;
  const issues = raws.map((r) => toTraceIssue(r, typeNames));
  const requirementIds = raws.filter((_, i) => classify(issues[i], config) === 'requirement').map((r) => r.id);
  const lastChange = await lastSpecChanges(requirementIds);
  issues.forEach((issue, i) => {
    issue.lastSpecChangeAt = lastChange.get(raws[i].id) ?? null;
  });

  const texts: Record<string, string> = {};
  issues.forEach((i) => {
    texts[i.key] = `${i.summary}\n${i.description}`;
  });
  return { projectKey: key, issues, texts, truncated };
}

/** Latest time the summary or description of each issue changed, from the bulk changelog API. */
async function lastSpecChanges(issueIds: string[]): Promise<Map<string, string>> {
  const latest = new Map<string, string>();
  if (issueIds.length === 0) return latest;
  let nextPageToken: string | undefined;
  let pages = 0;
  do {
    const page = await jira<ChangelogPage>(route`/rest/api/3/changelog/bulkfetch`, 'POST', {
      issueIdsOrKeys: issueIds.slice(0, MAX_ISSUES),
      fieldIds: ['summary', 'description'],
      maxResults: 10000,
      ...(nextPageToken ? { nextPageToken } : {}),
    });
    for (const log of page.issueChangeLogs ?? []) {
      for (const h of log.changeHistories ?? []) {
        const relevant = (h.items ?? []).some((it) => {
          const f = (it.fieldId ?? it.field ?? '').toLowerCase();
          return f === 'summary' || f === 'description';
        });
        if (!relevant) continue;
        const at = typeof h.created === 'number' ? h.created : Date.parse(h.created);
        if (!Number.isFinite(at)) continue;
        const prev = latest.get(log.issueId);
        if (!prev || at > Date.parse(prev)) latest.set(log.issueId, new Date(at).toISOString());
      }
    }
    nextPageToken = page.nextPageToken ?? undefined;
  } while (nextPageToken && ++pages < 20);
  return latest;
}
