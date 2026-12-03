import React, { useCallback, useEffect, useState } from 'react';
import { Trash2, Plus, Clock } from 'lucide-react';
import { MemberName, RoleSelect } from '../../common/DiscordPickers.js';
import { Card, useApi, MembersPick, input, btn, ghost } from './ServerToolsView.js';

const left = (iso: string) => {
  const ms = Date.parse(iso) - Date.now();
  if (ms <= 0) return 'ending now';
  const m = Math.floor(ms / 60000);
  return m < 60 ? `${m} min` : m < 2880 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} days`;
};

/** Give a role for a limited time. The bot takes it back by itself. */
export function TempRolesView({ communityId }: { communityId: string }) {
  const api = useApi(communityId);
  const [rows, setRows] = useState<any[] | null>(null);
  const [mode, setMode] = useState<'members' | 'role'>('members');
  const [picked, setPicked] = useState<any[]>([]);
  const [fromRole, setFromRole] = useState('');
  const [role, setRole] = useState('');
  const [amount, setAmount] = useState(7);
  const [unit, setUnit] = useState('days');
  const [reason, setReason] = useState('');
  const [dm, setDm] = useState(true);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => { api('').then((d: any) => setNames(Object.fromEntries((d.resources?.roles || []).map((r: any) => [r.id, r.name])))).catch(() => undefined); }, [api]);

  const load = useCallback(() => api('/temp-roles').then(setRows).catch(() => setRows([])), [api]);
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);

  const give = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await api('/temp-roles', 'POST', { roleId: role, userIds: mode === 'members' ? picked.map((m) => m.id) : [], fromRoleId: mode === 'role' ? fromRole : '', amount, unit, reason, dm });
      setMsg({ ok: true, t: `Given to ${r.given} member${r.given === 1 ? '' : 's'}${r.failed ? ` (${r.failed} could not be given it)` : ''}.` });
      setPicked([]); setReason(''); load();
    } catch (e: any) { setMsg({ ok: false, t: e.message }); } finally { setBusy(false); }
  };
  const act = (path: string, body?: any) => api(path, 'POST', body).then(load).catch((e: any) => setMsg({ ok: false, t: e.message }));

  return (
    <div className="grid gap-6 2xl:grid-cols-[1fr_1.2fr]">
      <Card title="Give a role for a limited time" desc="Pick who gets it, which role, and for how long. The bot adds the role now and takes it back when the time is up.">
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 text-sm font-semibold">
            {([['members', 'Chosen members'], ['role', 'Everyone who has a role']] as const).map(([k, l]) => <button key={k} className={`rounded-lg border px-3 py-2 ${mode === k ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-200 text-slate-600'}`} onClick={() => setMode(k)}>{l}</button>)}
          </div>
          {mode === 'members'
            ? <div className="text-sm font-medium text-slate-700">Members<div className="mt-1"><MembersPick communityId={communityId} value={picked} onChange={setPicked} /></div></div>
            : <div className="text-sm font-medium text-slate-700">Everyone who has this role<div className="mt-1"><RoleSelect communityId={communityId} value={fromRole} onChange={(v: any) => setFromRole(v || '')} placeholder="Choose a role" /></div></div>}
          <div className="text-sm font-medium text-slate-700">Role to give<div className="mt-1"><RoleSelect communityId={communityId} value={role} onChange={(v: any) => setRole(v || '')} placeholder="Choose the temporary role" /></div></div>
          <div className="flex items-end gap-2 text-sm font-medium text-slate-700">
            <label className="w-28">For<input type="number" min={1} className={`${input} mt-1`} value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></label>
            <select className={`${input} !w-auto`} value={unit} onChange={(e) => setUnit(e.target.value)}><option value="minutes">minutes</option><option value="hours">hours</option><option value="days">days</option></select>
          </div>
          <label className="block text-sm font-medium text-slate-700">Reason (optional)<input className={`${input} mt-1`} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Event helper, trial moderator" /></label>
          <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={dm} onChange={(e) => setDm(e.target.checked)} />Tell the member by DM</label>
          <button className={btn} disabled={busy || !role || (mode === 'members' ? !picked.length : !fromRole)} onClick={give}><Plus className="h-4 w-4" />{busy ? 'Giving…' : 'Give the role'}</button>
          {msg && <p className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>{msg.t}</p>}
          <p className="text-xs text-slate-500">Giving the same role again simply restarts the time. In Discord staff can also use <b>/temprole</b>. The bot’s own role must be above the role it gives.</p>
        </div>
      </Card>
      <Card title="Active temporary roles" desc="Ends by itself. You can end one now or add more time.">
        {!rows ? <div className="h-32 animate-pulse rounded-xl bg-slate-100" /> : !rows.length ? <p className="rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">No temporary roles right now.</p> : (
          <ul className="divide-y divide-slate-100">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                <div className="min-w-0 flex-1"><div className="font-semibold text-slate-900"><MemberName id={r.userId} communityId={communityId} /></div><div className="text-xs text-slate-500">Role <b>{names[r.roleId] ? `@${names[r.roleId]}` : r.roleId}</b>{r.reason ? ` · ${r.reason}` : ''}</div></div>
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700"><Clock className="h-3 w-3" />{left(r.expiresAt)}</span>
                <button className={ghost} onClick={() => act(`/temp-roles/${encodeURIComponent(r.id)}/extend`, { amount: 1, unit: 'days' })}>+1 day</button>
                <button className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label="End now" onClick={() => act(`/temp-roles/${encodeURIComponent(r.id)}/end`)}><Trash2 className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
