import React, { useEffect, useState } from 'react';
import { Search, Bot, Clock, Download, Plus, X, Rocket, AlertTriangle, Mic, MessageSquare } from 'lucide-react';
import { RoleSelect } from '../../common/DiscordPickers.js';
import { useApi } from './ServerToolsView.js';

const ago = (iso?: string) => { if (!iso) return ''; const d = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000); return d < 1 ? 'today' : d === 1 ? 'yesterday' : d < 31 ? `${d} days ago` : d < 365 ? `${Math.floor(d / 30)} mo ago` : `${Math.floor(d / 365)} yr ago`; };
const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

/** Everyone in the server, live from Discord, with their name in this server. */
export function MemberListView({ communityId }: { communityId: string }) {
  const api = useApi(communityId);
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [kind, setKind] = useState<'humans' | 'bots' | 'all'>('humans');
  const [sort, setSort] = useState<'joined' | 'name'>('joined');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [adding, setAdding] = useState<{ id: string; x: number; y: number } | null>(null);
  const [rq, setRq] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    const t = setTimeout(() => {
      setErr('');
      api(`/members?q=${encodeURIComponent(q)}&role=${role}&kind=${kind}&sort=${sort}&page=${page}`).then(setData).catch((e: any) => setErr(e.message));
    }, 250);
    return () => clearTimeout(t);
  }, [api, q, role, kind, sort, page]);
  useEffect(() => setPage(1), [q, role, kind, sort]);

  const setRoles = (id: string, roles: any[]) => setData((d: any) => ({ ...d, rows: d.rows.map((m: any) => (m.id === id ? { ...m, roles } : m)) }));
  const change = async (m: any, roleId: string, action: 'add' | 'remove') => {
    setBusy(`${m.id}:${roleId}`); setErr('');
    try { const r = await api(`/members/${m.id}/roles`, 'PUT', { roleId, action }); setRoles(m.id, r.roles); setAdding(null); setRq(''); }
    catch (e: any) { setErr(e.message); }
    setBusy('');
  };

  const exportCsv = () => {
    const rows = [['Name in server', 'Username', 'Discord ID', 'Joined', 'Account created', 'Level', 'Messages', 'Voice hours', 'Warning points', 'Application', 'Roles'], ...(data?.rows || []).map((m: any) => [m.name, m.username, m.id, m.joinedAt?.slice(0, 10) || '', m.createdAt?.slice(0, 10) || '', m.level ?? '', m.messages || 0, m.voiceHours || 0, m.warnPoints || 0, m.application?.status || '', m.roles.map((r: any) => r.name).join('; ')])];
    const csv = rows.map((r) => r.map((c: string) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `members-page-${page}.csv`;
    a.click();
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-60 flex-1"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, username or ID" className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm" /></div>
        <div className="w-56"><RoleSelect communityId={communityId} value={role} onChange={setRole} placeholder="Any role" /></div>
        <select value={kind} onChange={(e) => setKind(e.target.value as any)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"><option value="humans">People</option><option value="bots">Bots</option><option value="all">Everyone</option></select>
        <select value={sort} onChange={(e) => setSort(e.target.value as any)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"><option value="joined">Newest first</option><option value="name">Name A–Z</option></select>
        <button onClick={exportCsv} disabled={!data?.rows?.length} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:border-indigo-400 disabled:opacity-50"><Download className="h-4 w-4" />Export</button>
      </div>
      {data && !data.canManageRoles && <p className="mt-3 text-xs text-slate-500">To add or remove roles here, give the bot the “Manage Roles” permission and keep its role above the roles you want to change.</p>}
      {err && <p className="mt-3 text-sm font-semibold text-rose-700">{err}</p>}
      <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full min-w-[960px] text-sm">
          <thead className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Member</th><th className="px-4 py-3">Roles</th><th className="px-4 py-3">Activity</th><th className="px-4 py-3">Standing</th><th className="px-4 py-3">Joined</th><th className="px-4 py-3">Account created</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {!data ? Array.from({ length: 6 }).map((_, i) => <tr key={i}><td colSpan={6} className="px-4 py-3"><div className="h-6 animate-pulse rounded bg-slate-200/70" /></td></tr>)
              : !data.rows.length ? <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-500">No members match.</td></tr>
              : data.rows.map((m: any) => (
                <tr key={m.id} className="align-top hover:bg-slate-50">
                  <td className="px-4 py-3"><div className="flex items-center gap-3">
                    <img src={m.avatar} alt="" className="h-9 w-9 rounded-full" loading="lazy" />
                    <div><div className="flex items-center gap-1.5 font-semibold text-slate-900">{m.name}{m.bot && <Bot className="h-3.5 w-3.5 text-indigo-500" aria-label="Bot" />}{m.boosting && <Rocket className="h-3.5 w-3.5 text-pink-500" aria-label="Boosting the server" />}{m.timedOut && <Clock className="h-3.5 w-3.5 text-amber-500" aria-label="Timed out" />}</div><div className="text-xs text-slate-500">@{m.username}</div><button type="button" title="Copy Discord ID" onClick={() => navigator.clipboard?.writeText(m.id)} className="text-[10px] text-slate-400 hover:text-slate-600">ID {m.id}</button></div>
                  </div></td>
                  <td className="px-4 py-3"><div className="flex max-w-md flex-wrap items-center gap-1">
                    {m.roles.map((r: any) => <span key={r.id} className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2 py-0.5 text-[11px] font-semibold" style={r.color !== '#000000' ? { color: r.color, borderColor: `${r.color}55` } : undefined}>{r.name}
                      {data.canManageRoles && r.removable && <button type="button" aria-label={`Remove ${r.name} from ${m.name}`} title={`Remove ${r.name}`} disabled={busy === `${m.id}:${r.id}`} onClick={() => change(m, r.id, 'remove')} className="rounded-full opacity-60 hover:bg-slate-200 hover:opacity-100"><X className="h-3 w-3" /></button>}</span>)}
                    {data.canManageRoles && <div className="relative">
                      <button type="button" aria-label={`Add a role to ${m.name}`} title="Add a role" onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setAdding(adding?.id === m.id ? null : { id: m.id, x: Math.min(r.left, window.innerWidth - 240), y: r.bottom + 4 + 240 > window.innerHeight ? Math.max(8, r.top - 248) : r.bottom + 4 }); setRq(''); }} className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-dashed border-slate-400 text-slate-500 hover:border-indigo-500 hover:text-indigo-600"><Plus className="h-3 w-3" /></button>
                      {adding?.id === m.id && <div style={{ position: 'fixed', left: adding.x, top: adding.y }} className="z-50 w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
                        <input autoFocus value={rq} onChange={(e) => setRq(e.target.value)} placeholder="Search roles" className="mb-1 w-full rounded-md border border-slate-300 px-2 py-1 text-xs" />
                        <div className="max-h-52 overflow-y-auto">
                          {data.assignableRoles.filter((r: any) => !m.roles.some((x: any) => x.id === r.id) && r.name.toLowerCase().includes(rq.toLowerCase())).slice(0, 60).map((r: any) => <button key={r.id} type="button" disabled={busy === `${m.id}:${r.id}`} onClick={() => change(m, r.id, 'add')} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs font-semibold hover:bg-slate-100"><span className="h-2.5 w-2.5 rounded-full" style={{ background: r.color !== '#000000' ? r.color : '#94a3b8' }} />{r.name}</button>)}
                          {!data.assignableRoles.some((r: any) => !m.roles.some((x: any) => x.id === r.id) && r.name.toLowerCase().includes(rq.toLowerCase())) && <p className="px-2 py-2 text-xs text-slate-500">No roles to add.</p>}
                        </div>
                      </div>}
                    </div>}
                  </div></td>
                  <td className="px-4 py-3 text-xs text-slate-600"><div className="space-y-0.5">
                    <div className="font-semibold text-slate-800">{m.level == null ? 'No XP yet' : `Level ${m.level}`}{m.reputation != null && <span className="ml-2 rounded bg-indigo-50 px-1.5 py-0.5 text-xs font-semibold text-indigo-700" title="Reputation score">Trust {m.reputation}</span>}</div>
                    <div className="flex items-center gap-1"><MessageSquare className="h-3 w-3" />{(m.messages || 0).toLocaleString()} messages</div>
                    <div className="flex items-center gap-1"><Mic className="h-3 w-3" />{m.voiceHours || 0} h in voice</div>
                  </div></td>
                  <td className="px-4 py-3 text-xs"><div className="space-y-1">
                    {m.warnPoints > 0 ? <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-800"><AlertTriangle className="h-3 w-3" />{m.warnPoints} warning point{m.warnPoints === 1 ? '' : 's'}</span> : <span className="text-slate-400">No warnings</span>}
                    {m.timedOut && <div className="font-semibold text-amber-700">Timed out now</div>}
                    {m.application && <div className="text-slate-600">Application: <b>{String(m.application.status).replace(/_/g, ' ').toLowerCase()}</b>{m.application.code ? ` · code ${m.application.code}` : ''}</div>}
                  </div></td>
                  <td className="px-4 py-3 text-slate-600"><div>{fmt(m.joinedAt)}</div><div className="text-xs text-slate-400">{ago(m.joinedAt)}</div></td>
                  <td className="px-4 py-3 text-slate-600"><div>{fmt(m.createdAt)}</div><div className="text-xs text-slate-400">{ago(m.createdAt)}</div></td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {data && <div className="mt-3 flex items-center justify-between text-sm text-slate-600">
        <span>{data.total.toLocaleString()} {kind === 'bots' ? 'bots' : 'members'}</span>
        <div className="flex items-center gap-2">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40">Previous</button>
          <span>Page {data.page} of {data.pages}</span>
          <button disabled={page >= data.pages} onClick={() => setPage(page + 1)} className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40">Next</button>
        </div>
      </div>}
    </div>
  );
}
