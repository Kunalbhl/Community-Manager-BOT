/**
 * Remembers when each background job last ran and whether it failed, so problems show on the dashboard
 * instead of staying hidden. Kept in memory on the active bot: no database reads or writes, so it costs nothing.
 */
export type JobState = { label: string; lastRunAt: string | null; lastOkAt: string | null; lastError: string | null; runs: number; failures: number; lastMs: number };
const jobs = new Map<string, JobState>();

export async function runJob(key: string, label: string, fn: () => Promise<unknown>): Promise<void> {
  const j = jobs.get(key) || { label, lastRunAt: null, lastOkAt: null, lastError: null, runs: 0, failures: 0, lastMs: 0 };
  jobs.set(key, j);
  const started = Date.now();
  j.runs++; j.lastRunAt = new Date(started).toISOString();
  try {
    await fn();
    j.lastOkAt = new Date().toISOString(); j.lastError = null;
  } catch (err: any) {
    j.failures++; j.lastError = String(err?.message || err).slice(0, 300);
  } finally {
    j.lastMs = Date.now() - started;
  }
}

export function jobSnapshot(): Array<JobState & { key: string; status: 'ok' | 'failing' | 'waiting' }> {
  return [...jobs.entries()].map(([key, j]) => ({ key, ...j, status: (j.lastError ? 'failing' : j.lastOkAt ? 'ok' : 'waiting') as 'ok' | 'failing' | 'waiting' }));
}
