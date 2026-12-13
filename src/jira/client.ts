import api, { route } from '@forge/api';

type Route = ReturnType<typeof route>;

export class JiraError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MAX_RETRIES = 3;

/**
 * All product calls run as the current user, so TraceGuard never shows a user anything
 * Jira would not show them. Inputs from the LLM are never used to widen access.
 * Rate-limited (429) and transient 5xx responses are retried with backoff.
 */
export async function jira<T = unknown>(path: Route, method = 'GET', body?: unknown): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const res = await api.asUser().requestJira(path, {
      method,
      headers: { Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if ((res.status === 429 || res.status >= 500) && attempt < MAX_RETRIES) {
      const retryAfter = Number(res.headers.get('Retry-After'));
      await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 5) * 1000 : 400 * 2 ** attempt);
      continue;
    }
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    if (!res.ok) {
      throw new JiraError(res.status, `Jira ${method} failed (${res.status}): ${summarizeError(text)}`);
    }
    return (text ? JSON.parse(text) : undefined) as T;
  }
}

function summarizeError(text: string): string {
  try {
    const j = JSON.parse(text);
    const parts = [...(j.errorMessages ?? []), ...Object.values(j.errors ?? {})];
    return parts.length ? parts.join('; ') : text.slice(0, 300);
  } catch {
    return text.slice(0, 300);
  }
}

/** Runs async tasks with bounded parallelism (Jira rate limits favour small batches). */
export async function pool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

export { route };
