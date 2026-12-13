import { jira, route } from './client';

export interface IssueTypeMeta {
  id: string;
  /** Localized: "Задача" on a Russian-language site. */
  name: string;
  /** Undocumented but returned by createmeta: the English name ("Task"). */
  untranslatedName?: string;
  subtask?: boolean;
  /** 1 = epic, 0 = standard, -1 = sub-task. */
  hierarchyLevel?: number;
}

/** Issue types the user can create in the project (needs create permission). */
export async function projectIssueTypes(projectKey: string): Promise<IssueTypeMeta[]> {
  const res = await jira<{ issueTypes?: IssueTypeMeta[]; createMetaIssueType?: IssueTypeMeta[] }>(
    route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=50`,
  );
  return res.issueTypes ?? res.createMetaIssueType ?? [];
}

const englishName = (t: IssueTypeMeta) => (t.untranslatedName ?? t.name).toLowerCase();

/** Standard (not epic, not sub-task) issue types to create trace items with. */
export async function pickIssueTypes(projectKey: string): Promise<{ base: string; story: string }> {
  const all = await projectIssueTypes(projectKey);
  const types = all.filter((t) =>
    t.hierarchyLevel !== undefined ? t.hierarchyLevel === 0 : !t.subtask && englishName(t) !== 'epic',
  );
  const byName = (n: string) => types.find((t) => englishName(t) === n);
  const fallback = types[0];
  if (!fallback) throw new Error(`You cannot create work items in project ${projectKey}.`);
  const base = byName('task') ?? byName('story') ?? fallback;
  const story = byName('story') ?? base;
  return { base: base.id, story: story.id };
}

/** Prefers the built-in "Relates" link type; otherwise the first type the site has. */
export async function pickLinkType(): Promise<string> {
  const res = await jira<{ issueLinkTypes?: Array<{ name: string }> }>(route`/rest/api/3/issueLinkType`);
  const types = res.issueLinkTypes ?? [];
  const chosen = types.find((t) => t.name.toLowerCase() === 'relates') ?? types[0];
  if (!chosen) throw new Error('This Jira site has no issue link types enabled.');
  return chosen.name;
}

export async function createLink(linkType: string, from: string, to: string): Promise<void> {
  await jira(route`/rest/api/3/issueLink`, 'POST', {
    type: { name: linkType },
    inwardIssue: { key: from },
    outwardIssue: { key: to },
  });
}
