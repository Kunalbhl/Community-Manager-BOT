import React, { useCallback, useEffect, useState } from 'react';
import { Route } from 'lucide-react';
import { useApi } from './ServerToolsView';
import { RoleSelect } from '../../common/DiscordPickers';

const card = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';
const ta = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900';
const btn = 'inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500';
const NUDGES: [string, string, string][] = [['welcome', 'Welcome message', 'Sent privately when someone joins.'], ['buddy', 'Buddy introduction', 'A veteran is matched with each newcomer. Both get a message. Use {buddy} for their name.'], ['firstEvent', 'First-event invite', 'Sent 3 days after joining.'], ['checkIn', 'Quiet check-in', 'Sent once a month to members who have gone quiet.']];

export function JourneyView({ communityId }: { communityId: string }) {
  const api = useApi(communityId);
  const [d, setD] = useState<any>(null);
  const [c, setC] = useState<any>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(async () => { try { const r = await api('/journey'); setD(r); setC(r.config); } catch (e: any) { setMsg({ ok: false, text: e.message }); } }, [api]);
  useEffect(() => { load(); }, [load]);
  const save = async () => { try { await api('/journey', 'PUT', c); setMsg({ ok: true, text: 'Saved.' }); await load(); } catch (e: any) { setMsg({ ok: false, text: e.message }); } };
  if (!c || !d) return <div className="text-sm text-slate-500">{msg?.text || 'Loading…'}</div>;
  const rate = (r: number | null) => (r == null ? '—' : `${r}%`);
  return (
    <div className="space-y-5">
      {msg && <div className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>{msg.text}</div>}
      <section className={card}>
        <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900"><Route size={16} /> Where your members are</h3>
        <div className="mt-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {d.stages.map((s: any) => <div key={s.key} className={`rounded-xl border p-3 ${s.key === 'atRisk' ? 'border-amber-200 bg-amber-50' : 'border-slate-200'}`} title={s.hint}><div className="text-2xl font-bold text-slate-900">{d.counts[s.key]}</div><div className="text-xs text-slate-600">{s.label}</div></div>)}
        </div>
        {!!d.atRisk.length && <div className="mt-3 text-sm text-slate-700"><span className="font-semibold">Gone quiet:</span> {d.atRisk.map((m: any) => `${m.name}${m.lastSeenDays != null ? ` (${m.lastSeenDays}d)` : ''}`).join(', ')}</div>}
      </section>

      <section className={card}>
        <div className="flex items-start justify-between gap-3"><div><h3 className="text-lg font-bold text-slate-900">Autopilot messages</h3><p className="mt-1 text-sm text-slate-500">Sent by DM, each member once. Use {'{name}'} and {'{server}'}.</p></div>
          <label className="flex items-center gap-2 text-sm text-slate-800"><input type="checkbox" checked={c.enabled} onChange={(e) => setC({ ...c, enabled: e.target.checked })} /> {c.enabled ? 'On' : 'Off'}</label></div>
        <div className="mt-3 space-y-3">{NUDGES.map(([k, l, h]) => (
          <div key={k}><label className="flex items-center gap-2 text-sm font-medium text-slate-900"><input type="checkbox" checked={c[k].on} onChange={(e) => setC({ ...c, [k]: { ...c[k], on: e.target.checked } })} />{l}</label><p className="text-xs text-slate-500">{h}</p><textarea className={`${ta} mt-1`} rows={2} value={c[k].text} maxLength={1500} onChange={(e) => setC({ ...c, [k]: { ...c[k], text: e.target.value } })} /></div>
        ))}</div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 text-sm text-slate-700">
          <div>Buddy role (optional). Without one, the bot picks active members of 60+ days.<RoleSelect communityId={communityId} value={c.buddy.roleId || ''} onChange={(v) => setC({ ...c, buddy: { ...c.buddy, roleId: v } })} placeholder="No buddy role" /></div>
          <label>Counts as quiet after (days)<input type="number" min={3} max={90} className={`${ta} mt-1`} value={c.quietDays} onChange={(e) => setC({ ...c, quietDays: Number(e.target.value) })} /></label>
        </div>
        <div className="mt-4"><button className={btn} onClick={save}>Save</button></div>
      </section>

      <section className={card}>
        <h3 className="text-lg font-bold text-slate-900">What keeps people</h3>
        <p className="mt-1 text-sm text-slate-500">“Kept” means still in the server and active in the last 14 days, at least 14 days after joining.</p>
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <div><div className="text-xs font-semibold uppercase text-slate-500">Recruiters</div>{!d.recruiters.length && <p className="text-sm text-slate-500">Not enough data yet.</p>}{d.recruiters.slice(0, 10).map((r: any) => <div key={r.id} className="flex justify-between border-b border-slate-100 py-1.5 text-sm"><span className="text-slate-900">{r.name}</span><span className="text-slate-600">{r.kept} of {r.joined} kept · <b>{rate(r.rate)}</b></span></div>)}</div>
          <div><div className="text-xs font-semibold uppercase text-slate-500">Buddies</div>{!d.buddies.length && <p className="text-sm text-slate-500">No buddy matches old enough yet.</p>}{d.buddies.slice(0, 10).map((r: any) => <div key={r.id} className="flex justify-between border-b border-slate-100 py-1.5 text-sm"><span className="text-slate-900">{r.name}</span><span className="text-slate-600">{r.kept} of {r.matched} kept · <b>{rate(r.rate)}</b></span></div>)}</div>
        </div>
        <p className="mt-3 text-sm text-slate-700">Members with a buddy: <b>{rate(d.buddyEffect.withBuddy.rate)}</b> kept ({d.buddyEffect.withBuddy.n} people). Without: <b>{rate(d.buddyEffect.without.rate)}</b> ({d.buddyEffect.without.n}).</p>
      </section>
    </div>
  );
}
