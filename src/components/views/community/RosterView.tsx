import React, { useCallback, useEffect, useState } from 'react';
import { Plus, X, Wand2 } from 'lucide-react';
import { useApi } from './ServerToolsView';
import { MemberSelect } from '../../common/DiscordPickers';

const card = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';
const inp = 'rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900';
const btn = 'inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50';
const ghost = 'inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50';

export function RosterView({ communityId }: { communityId: string }) {
  const api = useApi(communityId);
  const [d, setD] = useState<any>(null);
  const [cfg, setCfg] = useState<any>(null);
  const [e, setE] = useState<any>({ userId: '', role: '', rank: '', availability: '' });
  const [sugg, setSugg] = useState<any[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(async () => { try { const r = await api('/roster'); setD(r); setCfg({ ...r.config, ranksText: (r.config.ranks || []).join(', ') }); } catch (x: any) { setMsg({ ok: false, text: x.message }); } }, [api]);
  useEffect(() => { load(); }, [load]);
  const run = async (fn: () => Promise<void>) => { try { setMsg(null); await fn(); } catch (x: any) { setMsg({ ok: false, text: x.message }); } };
  if (!cfg || !d) return <div className="text-sm text-slate-500">{msg?.text || 'Loading…'}</div>;
  const saveCfg = () => run(async () => { await api('/roster/config', 'PUT', { enabled: cfg.enabled, slots: cfg.slots, ranks: cfg.ranksText }); setMsg({ ok: true, text: 'Saved.' }); await load(); });
  const saveEntry = (x: any) => run(async () => { await api('/roster/entry', 'PUT', x); setE({ userId: '', role: '', rank: '', availability: '' }); await load(); });
  return (
    <div className="space-y-5">
      {msg && <div className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>{msg.text}</div>}
      <section className={card}>
        <div className="flex items-start justify-between gap-3"><div><h3 className="text-lg font-bold text-slate-900">Spots your team needs</h3><p className="mt-1 text-sm text-slate-500">For example Support × 2, Sniper × 1. The roster shows which spots are still open.</p></div>
          <label className="flex items-center gap-2 text-sm text-slate-800"><input type="checkbox" checked={cfg.enabled} onChange={(x) => setCfg({ ...cfg, enabled: x.target.checked })} /> {cfg.enabled ? 'On' : 'Off'}</label></div>
        {cfg.slots.map((s: any, i: number) => <div key={i} className="mt-2 flex items-center gap-2 text-sm text-slate-700"><input className={`${inp} w-48`} placeholder="Role" value={s.role} onChange={(x) => setCfg({ ...cfg, slots: cfg.slots.map((y: any, j: number) => (j === i ? { ...y, role: x.target.value } : y)) })} />needs<input type="number" min={0} className={`${inp} w-20`} value={s.target} onChange={(x) => setCfg({ ...cfg, slots: cfg.slots.map((y: any, j: number) => (j === i ? { ...y, target: Number(x.target.value) } : y)) })} /><button className={ghost} onClick={() => setCfg({ ...cfg, slots: cfg.slots.filter((_: any, j: number) => j !== i) })}><X size={13} /></button></div>)}
        <div className="mt-2"><button className={ghost} onClick={() => setCfg({ ...cfg, slots: [...cfg.slots, { role: '', target: 1 }] })}><Plus size={13} /> Add a spot</button></div>
        <label className="mt-3 block text-sm text-slate-700">Ranks you use (optional, comma separated)<input className={`${inp} mt-1 w-full`} value={cfg.ranksText} onChange={(x) => setCfg({ ...cfg, ranksText: x.target.value })} placeholder="Bronze, Silver, Gold" /></label>
        <div className="mt-3"><button className={btn} onClick={saveCfg}>Save</button></div>
      </section>

      <section className={card}>
        <h3 className="text-lg font-bold text-slate-900">Coverage</h3>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{d.slots.map((s: any) => <div key={s.role} className={`rounded-xl border p-3 ${s.gap ? 'border-amber-200 bg-amber-50' : 'border-emerald-200 bg-emerald-50'}`}><div className="font-semibold text-slate-900">{s.role}: {s.have} of {s.target}</div><div className="text-xs text-slate-600">{s.gap ? `Need ${s.gap} more` : 'Covered'}{s.people.length ? ` · ${s.people.join(', ')}` : ''}</div></div>)}{!d.slots.length && <p className="text-sm text-slate-500">Add the spots above to see coverage.</p>}</div>
        {!!d.unlisted.length && <p className="mt-2 text-xs text-slate-500">Roles used by members but not listed as a spot: {d.unlisted.join(', ')}</p>}
      </section>

      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-bold text-slate-900">People</h3><button className={ghost} onClick={() => run(async () => setSugg(await api('/roster/suggest')))}><Wand2 size={13} /> Fill from applications</button></div>
        {sugg && <div className="mt-2 rounded-lg bg-indigo-50 p-3 text-sm">{!sugg.length ? 'No new answers to use.' : sugg.map((x) => <div key={x.userId} className="flex items-center justify-between gap-2 py-1 text-slate-800"><span>{x.name}: {x.role || '—'} · {x.rank || '—'} · {x.availability || '—'}</span><button className={ghost} disabled={!x.role} onClick={() => saveEntry(x).then(() => setSugg(sugg.filter((y) => y.userId !== x.userId)))}>Add</button></div>)}</div>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="w-60"><MemberSelect communityId={communityId} value={e.userId} onChange={(id) => setE({ ...e, userId: id })} placeholder="Choose a member" /></div>
          <input className={`${inp} w-36`} list="roster-roles" placeholder="Role" value={e.role} onChange={(x) => setE({ ...e, role: x.target.value })} />
          <input className={`${inp} w-32`} list="roster-ranks" placeholder="Rank" value={e.rank} onChange={(x) => setE({ ...e, rank: x.target.value })} />
          <input className={`${inp} w-48`} placeholder="Availability (e.g. weekdays 8-11pm)" value={e.availability} onChange={(x) => setE({ ...e, availability: x.target.value })} />
          <button className={btn} disabled={!e.userId || !e.role} onClick={() => saveEntry(e)}>Save</button>
          <datalist id="roster-roles">{d.config.slots.map((s: any) => <option key={s.role} value={s.role} />)}</datalist><datalist id="roster-ranks">{d.config.ranks.map((r: string) => <option key={r} value={r} />)}</datalist>
        </div>
        <div className="mt-3 divide-y divide-slate-100">{d.rows.map((r: any) => <div key={r.userId} className="flex items-center gap-3 py-2 text-sm"><span className="flex flex-1 items-center gap-2 text-slate-900">{r.avatar && <img src={r.avatar} className="h-6 w-6 rounded-full" alt="" />}{r.name}{!r.inServer && <span className="text-xs text-rose-600">left the server</span>}</span><span className="w-28 text-slate-700">{r.role}</span><span className="w-24 text-slate-500">{r.rank || '—'}</span><span className="w-48 text-slate-500">{r.availability || '—'}</span><button className={ghost} onClick={() => run(async () => { await api(`/roster/entry/${r.userId}`, 'DELETE'); await load(); })}><X size={13} /></button></div>)}{!d.rows.length && <p className="py-2 text-sm text-slate-500">Nobody on the roster yet.</p>}</div>
      </section>
    </div>
  );
}
