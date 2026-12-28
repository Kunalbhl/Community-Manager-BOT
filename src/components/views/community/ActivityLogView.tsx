import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { MemberName } from '../../common/DiscordPickers.js';
import { Card } from './ServerToolsView.js';

const SOURCES = [['', 'Everything'], ['DASHBOARD', 'Dashboard changes'], ['DISCORD', 'Discord commands'], ['BOT', 'Bot actions']];
const AREAS = ['Settings', 'Moderation', 'Rewards', 'Recruitment', 'Recruiters', 'Blacklist', 'Tickets', 'Giveaways', 'Events', 'Messages', 'Applications', 'Team', 'Integrations', 'Members', 'Roles', 'Suggestions', 'Dashboard'];
const TAG: Record<string, string> = { DASHBOARD: 'bg-indigo-50 text-indigo-700', DISCORD: 'bg-emerald-50 text-emerald-700', BOT: 'bg-amber-50 text-amber-800' };
const LABEL: Record<string, string> = { DASHBOARD: 'Dashboard', DISCORD: 'Discord', BOT: 'Bot' };


/** Plain sentences for the automatic dashboard lines ("Changed: rewards › rules" -> "Changed the reward rules"). */
const PLAIN: Record<string, [string, string, string]> = { // what: [added or ran, changed, deleted]
  'codes': ['Created or ran an action on a recruiter code', 'Edited a recruiter code', 'Deleted a recruiter code'],
  'members › import': ['Imported member data from another bot', 'Imported member data from another bot', 'Removed imported member data'],
  'role rules › sync': ['Applied role rules to everyone in the server', 'Changed role rules', 'Removed a role rule'],
  'rewards › rules': ['Added a reward rule', 'Changed the reward rules', 'Deleted a reward rule'],
  'rewards › evaluate': ['Checked reward rules for all recruiters', 'Checked reward rules for all recruiters', 'Checked reward rules for all recruiters'],
  'interviews › complete': ['Marked an interview as done', 'Marked an interview as done', 'Marked an interview as done'],
  'community › welcome config': ['Saved the welcome settings', 'Changed the welcome settings', 'Reset the welcome settings'],
  'team › member': ['Added a team member', 'Changed a team member’s access', 'Removed a team member'],
  'settings': ['Saved server settings', 'Changed server settings', 'Removed a server setting'],
};
const BOT_NAMES: Record<string, string> = { AUTOMOD: 'Auto-moderation', ANTINUKE: 'Server protection', JOURNEY: 'Member journey', REPUTATION: 'Reputation', BOT: 'The bot' };
export function plainSummary(summary: string): string {
  const d = String(summary || '').match(/ ‹(.+)›$/);
  const base = plainBase(String(summary || '').replace(/ ‹.+›$/, ''));
  return d ? `${base} · “${d[1]}”` : base;
}
function plainBase(summary: string): string {
  const m = String(summary || '').match(/^(Added or ran|Changed|Deleted): (.+)$/);
  if (!m) return summary;
  const row = PLAIN[m[2]];
  if (row) return row[m[1] === 'Added or ran' ? 0 : m[1] === 'Changed' ? 1 : 2];
  const what = m[2].replace(/ › /g, ' · ');
  return `${m[1] === 'Added or ran' ? 'Added or ran' : m[1]} ${what}`;
}
/** Lines that repeat back to back (same person, same action, within 30 minutes) show once with ×N. */
function groupRows(rows: any[]) {
  const out: any[] = [];
  for (const r of rows) {
    const key = `${r.source}|${r.actorId}|${plainSummary(r.summary)}`;
    const last = out[out.length - 1];
    if (last && last.key === key && Math.abs(new Date(last.oldest).getTime() - new Date(r.at).getTime()) < 30 * 60_000) { last.count++; last.oldest = r.at; continue; }
    out.push({ ...r, key, count: 1, oldest: r.at });
  }
  return out;
}

/** Who did what, when, on this server. Kept 30 days (newest 2000 lines) so it never grows big. */
export function ActivityLogView({ communityId }: { communityId: string }) {
  const [rows, setRows] = useState<any[]>([]);
  const [source, setSource] = useState('');
  const [area, setArea] = useState('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async (append = false) => {
    setBusy(true); setErr('');
    try {
      const params = new URLSearchParams({ limit: '50' });
      if (source) params.set('source', source);
      if (area) params.set('area', area);
      if (append && rows.length) params.set('before', rows[rows.length - 1].at);
      const r = await fetch(`/api/v1/communities/${encodeURIComponent(communityId)}/activity?${params}`, { credentials: 'include', headers: { 'x-community-id': communityId } });
      const j = await r.json();
      if (!r.ok || !j.success) throw new Error(j?.error?.message || 'Could not load.');
      setRows(append ? [...rows, ...j.data] : j.data);
      setMore(j.data.length === 50);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }, [communityId, source, area, rows]);

  useEffect(() => { load(false); }, [communityId, source, area]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = groupRows(q.trim() ? rows.filter((r) => `${r.summary} ${r.area}`.toLowerCase().includes(q.trim().toLowerCase())) : rows);
  const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <Card title="Activity log" desc="Everything that changes on this server: who changed a setting in the dashboard, which moderator used a command, what auto-moderation caught. The log keeps the last 30 days (newest 2,000 lines)."
      right={<button className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50" onClick={() => load(false)} disabled={busy}><RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />Refresh</button>}>
      <div className="mb-4 flex flex-wrap gap-3">
        <select className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" value={source} onChange={(e) => setSource(e.target.value)}>{SOURCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <select className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" value={area} onChange={(e) => setArea(e.target.value)}><option value="">All areas</option>{AREAS.map((a) => <option key={a}>{a}</option>)}</select>
        <input className="min-w-[200px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" placeholder="Search what is shown…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {err && <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{err}</p>}
      {!rows.length && !busy && !err && <p className="rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">Nothing yet. Changes made from now on will show here.</p>}
      <ul className="divide-y divide-slate-100">
        {shown.map((r) => (
          <li key={r.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-3 text-sm">
            <span className="w-40 shrink-0 text-xs text-slate-400">{when(r.at)}</span>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${TAG[r.source] || 'bg-slate-100 text-slate-600'}`}>{LABEL[r.source] || r.source}</span>
            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{r.area}</span>
            <span className="min-w-0 flex-1 text-slate-800">
              <b className="text-slate-900">{/^\d{15,21}$/.test(r.actorId) ? <MemberName id={r.actorId} communityId={communityId} fallback="A staff member" /> : BOT_NAMES[r.actorId] || 'The bot'}</b> · {plainSummary(r.summary)}{r.count > 1 && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">×{r.count}</span>}
            </span>
          </li>
        ))}
      </ul>
      {more && !q && <div className="mt-4 text-center"><button className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50" onClick={() => load(true)} disabled={busy}>Show older</button></div>}
    </Card>
  );
}
