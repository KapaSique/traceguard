import { textToAdf } from '../core/adf';
import { DEMO_ITEMS, DEMO_LABEL, REWORD, type DemoItem, type DemoState as ItemState } from './demo-data';
import { jira, pool, route } from './client';
import { validProjectKey } from './loader';
import { createLink, pickIssueTypes, pickLinkType } from './meta';
import { clearDemoState, getDemoState, rememberCreated, setDemoState, type DemoState } from './store';

interface Transition {
  id: string;
  to?: { statusCategory?: { key?: string } };
}

const KIND_LABEL: Record<DemoItem['kind'], string> = {
  hazard: 'hazard',
  requirement: 'requirement',
  implementation: 'implementation',
  test: 'test',
};

const STATE_CATEGORY: Record<Exclude<ItemState, 'todo'>, string> = { inprogress: 'indeterminate', done: 'done' };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Where the demo seeding of a project stands: undefined (never started) … 'done'. */
export async function demoStage(projectKey: string): Promise<DemoState['stage'] | undefined> {
  return (await getDemoState(validProjectKey(projectKey)))?.stage;
}

/** A create step that has not finished in this long was killed (resolver timeout or crash). */
const STALE_CREATE_MS = 2 * 60 * 1000;

async function transition(key: string, state: ItemState): Promise<void> {
  if (state === 'todo') return;
  try {
    const res = await jira<{ transitions?: Transition[] }>(route`/rest/api/3/issue/${key}/transitions`);
    const target = (res.transitions ?? []).find((t) => t.to?.statusCategory?.key === STATE_CATEGORY[state]);
    if (!target) return; // Workflow without such a transition: leave the item where it is.
    await jira(route`/rest/api/3/issue/${key}/transitions`, 'POST', { transition: { id: target.id } });
  } catch (e) {
    console.warn(`Demo seed: could not transition ${key}:`, (e as Error).message);
  }
}

export interface SeedStepResult {
  projectKey: string;
  stage: DemoState['stage'];
  done: boolean;
  created: number;
  message: string;
}

/**
 * Seeds the demo dataset in three short steps, each well inside the resolver time limit.
 * The UI calls this until `done`. State lives in KVS, so a failed step can simply be retried
 * and a project is never seeded twice.
 *   1. bulk-create 32 work items      2. link them      3. move statuses, then reword one requirement
 * Step 3 order matters: tests reach Done first, then a requirement is reworded, so its passed
 * test becomes stale evidence (a "suspect trace").
 */
export async function seedDemoStep(projectKey: string): Promise<SeedStepResult> {
  const key = validProjectKey(projectKey);
  const state = await getDemoState(key);
  const result = (stage: DemoState['stage'], message: string): SeedStepResult => ({
    projectKey: key,
    stage,
    done: stage === 'done',
    created: DEMO_ITEMS.length,
    message,
  });

  if (!state) {
    const startedAt = new Date().toISOString();
    await setDemoState(key, { stage: 'creating', keys: {}, startedAt });
    try {
      const types = await pickIssueTypes(key);
      const created = await jira<{ issues?: Array<{ id: string; key: string }>; errors?: unknown[] }>(
        route`/rest/api/3/issue/bulk`,
        'POST',
        {
          issueUpdates: DEMO_ITEMS.map((item) => ({
            fields: {
              project: { key },
              issuetype: { id: item.kind === 'implementation' ? types.story : types.base },
              summary: item.summary,
              description: textToAdf(item.description),
              labels: [KIND_LABEL[item.kind], DEMO_LABEL, ...(item.extraLabels ?? [])],
            },
          })),
        },
      );
      if ((created.errors?.length ?? 0) > 0 || created.issues?.length !== DEMO_ITEMS.length) {
        throw new Error(`Jira rejected part of the demo data: ${JSON.stringify(created.errors).slice(0, 400)}`);
      }
      const keys: Record<string, string> = {};
      DEMO_ITEMS.forEach((item, i) => (keys[item.id] = created.issues![i].key));
      await rememberCreated(key, created.issues!.map((i) => i.id));
      await setDemoState(key, { stage: 'created', keys, startedAt });
      return result('created', `Created ${DEMO_ITEMS.length} work items. Linking them…`);
    } catch (e) {
      await clearDemoState(key).catch(() => undefined);
      throw e;
    }
  }

  if (state.stage === 'creating') {
    if (Date.now() - Date.parse(state.startedAt) > STALE_CREATE_MS) {
      await clearDemoState(key);
      throw new Error('The previous demo load was interrupted. Click "Load demo dataset" again.');
    }
    throw new Error('Demo data is being created right now. Wait a moment and re-analyze.');
  }

  if (state.stage === 'created') {
    const linkType = await pickLinkType();
    const links = DEMO_ITEMS.flatMap((item) =>
      (item.links ?? []).map((to) => [state.keys[item.id], state.keys[to]] as const),
    );
    await pool(links, 5, ([from, to]) => createLink(linkType, from, to));
    await setDemoState(key, { ...state, stage: 'linked' });
    return result('linked', 'Linked hazards, requirements, implementation and tests. Recording test results…');
  }

  if (state.stage === 'linked') {
    await pool(DEMO_ITEMS, 5, (item) => transition(state.keys[item.id], item.state));
    // Jira timestamps have millisecond precision; a short pause keeps the order unambiguous.
    await sleep(1200);
    await jira(route`/rest/api/3/issue/${state.keys[REWORD.id]}`, 'PUT', {
      fields: { description: textToAdf(REWORD.description) },
    });
    await setDemoState(key, { ...state, stage: 'done' });
    return result('done', `Loaded ${DEMO_ITEMS.length} demo work items (infusion pump firmware, IEC 62304 / ISO 14971).`);
  }

  return result('done', 'Demo data is already loaded in this project.');
}
