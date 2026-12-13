import React, { useCallback, useEffect, useState } from 'react';
import { useApi } from './ServerToolsView';

const card = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';
const ago = (iso: string | null) => {
  if (!iso) return 'not yet';
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const dot: Record<string, string> = { ok: 'bg-emerald-500', failing: 'bg-rose-500', waiting: 'bg-slate-300' };
const word: Record<string, string> = { ok: 'Working', failing: 'Needs attention', waiting: 'Waiting for first run' };

export function HealthView({ communityId }: { communityId: string }) {
  const api = useApi(communityId);
  const [jobs, setJobs] = useState<any[] | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(async () => { try { setErr(''); setJobs((await api('/health')).jobs); } catch (e: any) { setErr(e.message); } }, [api]);
  useEffect(() => { load(); }, [load]);
  const bad = (jobs || []).filter((j) => j.status === 'failing').length;
  return (
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900">System health</h3>
          <p className="mt-1 text-sm text-slate-500">The things the bot does by itself in the background, and whether each one is running well.</p>
        </div>
        <button onClick={load} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">Refresh</button>
      </div>
      {err && <div className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{err}</div>}
      {jobs && <p className={`mt-3 text-sm font-medium ${bad ? 'text-rose-700' : 'text-emerald-700'}`}>{bad ? `${bad} need attention` : 'Everything is running well'}</p>}
      {jobs && !jobs.length && <p className="mt-3 text-sm text-slate-500">The bot has just started. Jobs appear here after their first run, usually within a minute.</p>}
      <ul className="mt-3 divide-y divide-slate-100">
        {(jobs || []).map((j) => (
          <li key={j.key} className="flex flex-wrap items-center gap-3 py-2.5">
            <span className={`h-2.5 w-2.5 rounded-full ${dot[j.status]}`} />
            <span className="min-w-[10rem] font-medium text-slate-900">{j.label}</span>
            <span className="text-sm text-slate-600">{word[j.status]}</span>
            <span className="ml-auto text-xs text-slate-500">Last run {ago(j.lastRunAt)}</span>
            {j.lastError && <span className="basis-full text-xs text-rose-700">Last problem: {j.lastError}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
