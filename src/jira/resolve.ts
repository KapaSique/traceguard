import { jira, JiraError, route } from './client';

/**
 * People name work items by the document ID at the start of a summary ("SRS-04",
 * "HAZ-05") far more often than by Jira key ("PUMP-10"). Both look like Jira keys, so
 * every key an action receives goes through resolveItemKey first.
 */

const REF = /^([A-Z][A-Z0-9_]*)-(\d+)$/;

/** "SRS-04 Delivery rate accuracy" -> "SRS-04"; "[HAZ-05] Air in line" -> "HAZ-05". */
export function docIdOf(summary: string): string | undefined {
  const m = /^\s*\[?([A-Za-z][A-Za-z0-9_]*-\d+)\b/.exec(summary);
  return m?.[1].toUpperCase();
}

/** "SRS-4" and "SRS-04" name the same document. */
export function sameRef(a: string, b: string): boolean {
  const x = REF.exec(a.trim().toUpperCase());
  const y = REF.exec(b.trim().toUpperCase());
  return !!x && !!y && x[1] === y[1] && Number(x[2]) === Number(y[2]);
}

export function normalizeRef(ref: string): string {
  const r = ref.trim().toUpperCase();
  if (!REF.test(r)) throw new Error(`"${ref}" is neither a Jira work item key (PUMP-12) nor a document ID (SRS-04).`);
  return r;
}

interface Hit {
  key: string;
  fields?: { summary?: string };
}

async function issueExists(key: string): Promise<boolean> {
  try {
    await jira(route`/rest/api/3/issue/${key}?fields=summary`);
    return true;
  } catch (e) {
    if (e instanceof JiraError && e.status === 404) return false;
    throw e;
  }
}

/** Work items whose summary starts with the document ID, optionally within one project. */
async function byDocumentId(ref: string, projectKey?: string): Promise<Hit[]> {
  // ref matches REF, so it is safe inside a quoted JQL phrase.
  const scope = projectKey ? `project = "${projectKey}" AND ` : '';
  const page = await jira<{ issues?: Hit[] }>(route`/rest/api/3/search/jql`, 'POST', {
    jql: `${scope}summary ~ "\\"${ref}\\"" ORDER BY created ASC`,
    fields: ['summary'],
    maxResults: 20,
  });
  return (page.issues ?? []).filter((i) => {
    const id = docIdOf(i.fields?.summary ?? '');
    return !!id && sameRef(id, ref);
  });
}

function pick(ref: string, hits: Hit[]): string {
  if (hits.length === 1) return hits[0].key;
  const list = hits.map((h) => `${h.key} (${h.fields?.summary ?? ''})`).join(', ');
  throw new Error(`${ref} matches several work items: ${list}. Which one do you mean?`);
}

/**
 * Turns what the user called a work item into its Jira key.
 * `homeProject` is the project the user is working in, when known.
 */
export async function resolveItemKey(ref: string, homeProject?: string): Promise<string> {
  const r = normalizeRef(ref);
  const home = homeProject?.trim().toUpperCase() || undefined;
  if (home && REF.exec(r)![1] === home) return r;
  if (home) {
    const hits = await byDocumentId(r, home);
    if (hits.length) return pick(r, hits);
  }
  if (await issueExists(r)) return r;
  if (!home) {
    const hits = await byDocumentId(r);
    if (hits.length) return pick(r, hits);
  }
  throw new Error(
    `I can't find ${r}: it is not a work item key you can see, and no work item summary${home ? ` in ${home}` : ''} starts with it.`,
  );
}
