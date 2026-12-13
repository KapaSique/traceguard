import { kvs } from '@forge/kvs';
import type { Baseline } from '../core/baseline';
import { resolveConfig } from '../core/config';
import type { TraceConfig } from '../core/types';

/** Per-project settings and audit baselines live in Forge KVS (hosted by Atlassian, no egress). */

export interface BaselineIndexEntry {
  id: string;
  name: string;
  createdAt: string;
  readinessScore: number;
}

const MAX_BASELINES = 20;

const configKey = (p: string) => `config:${p}`;
const indexKey = (p: string) => `baselines:${p}`;
const baselineKey = (id: string) => `baseline:${id}`;

export async function getConfig(projectKey: string): Promise<TraceConfig> {
  const stored = (await kvs.get(configKey(projectKey))) as Partial<TraceConfig> | undefined;
  return resolveConfig(stored);
}

export async function listBaselines(projectKey: string): Promise<BaselineIndexEntry[]> {
  return ((await kvs.get(indexKey(projectKey))) as BaselineIndexEntry[] | undefined) ?? [];
}

export async function saveBaseline(baseline: Baseline): Promise<BaselineIndexEntry[]> {
  await kvs.set(baselineKey(baseline.id), baseline);
  const index = await listBaselines(baseline.projectKey);
  const entry: BaselineIndexEntry = {
    id: baseline.id,
    name: baseline.name,
    createdAt: baseline.createdAt,
    readinessScore: baseline.metrics.readinessScore,
  };
  const next = [entry, ...index];
  for (const dropped of next.slice(MAX_BASELINES)) await kvs.delete(baselineKey(dropped.id));
  const kept = next.slice(0, MAX_BASELINES);
  await kvs.set(indexKey(baseline.projectKey), kept);
  return kept;
}

/**
 * Jira search is eventually consistent: items created seconds ago can be missing from
 * search/jql. We remember ids we created recently and pass them as `reconcileIssues`.
 */
const RECENT_TTL_MS = 15 * 60 * 1000;
const recentKey = (p: string) => `recent:${p}`;

export async function rememberCreated(projectKey: string, ids: Array<string | number>): Promise<void> {
  const now = Date.now();
  const current = ((await kvs.get(recentKey(projectKey))) as Array<{ id: number; at: number }> | undefined) ?? [];
  const fresh = [
    ...ids.map((id) => ({ id: Number(id), at: now })),
    ...current.filter((r) => now - r.at < RECENT_TTL_MS),
  ];
  const unique = fresh.filter((r, i) => Number.isFinite(r.id) && fresh.findIndex((x) => x.id === r.id) === i);
  await kvs.set(recentKey(projectKey), unique.slice(0, 50));
}

export async function recentlyCreated(projectKey: string): Promise<number[]> {
  const now = Date.now();
  const current = ((await kvs.get(recentKey(projectKey))) as Array<{ id: number; at: number }> | undefined) ?? [];
  return current.filter((r) => now - r.at < RECENT_TTL_MS).map((r) => r.id);
}

/** Progress of the multi-step demo seeding, so a step can be retried and a project is never seeded twice. */
export interface DemoState {
  stage: 'creating' | 'created' | 'linked' | 'done';
  keys: Record<string, string>;
  startedAt: string;
}

const demoKey = (p: string) => `demo:${p}`;

export async function getDemoState(projectKey: string): Promise<DemoState | undefined> {
  return (await kvs.get(demoKey(projectKey))) as DemoState | undefined;
}

export async function setDemoState(projectKey: string, state: DemoState): Promise<void> {
  await kvs.set(demoKey(projectKey), state);
}

export async function clearDemoState(projectKey: string): Promise<void> {
  await kvs.delete(demoKey(projectKey));
}

export async function getBaseline(projectKey: string, idOrName?: string): Promise<Baseline | undefined> {
  const index = await listBaselines(projectKey);
  if (index.length === 0) return undefined;
  const wanted = idOrName?.trim().toLowerCase();
  const entry = wanted
    ? index.find((b) => b.id.toLowerCase() === wanted || b.name.toLowerCase() === wanted) ??
      index.find((b) => b.name.toLowerCase().includes(wanted))
    : index[0];
  if (!entry) return undefined;
  return (await kvs.get(baselineKey(entry.id))) as Baseline | undefined;
}
