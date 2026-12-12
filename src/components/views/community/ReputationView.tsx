import React, { useCallback, useEffect, useState } from 'react';
import { Star, Plus, X } from 'lucide-react';
import { useApi } from './ServerToolsView';
import { RoleSelect } from '../../common/DiscordPickers';

const card = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';
const inp = 'w-20 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900';
const btn = 'inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50';
const ghost = 'inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50';
const WL: [string, string, string][] = [['tenure', 'Time in the server', 'Full points after 180 days'], ['level', 'Level', 'Full points at level 20'], ['voice', 'Time in voice', 'Full points at 50 hours'], ['referrals', 'People they brought in', 'Full points at 5 approved'], ['warnings', 'Warnings (taken away)', 'Full loss at 8 active warning points']];

export function ReputationView({ communityId }: { communityId: string }) {
  const api = useApi(communityId);
  const [c, setC] = useState<any>(null);
  const [board, setBoard] = useState<any>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [open, setOpen] = useState('');
  const load = useCallback(async () => { try { const r = await api('/reputation'); setC(r.config); setBoard(r.board); } catch (e: any) { setMsg({ ok: false, text: e.message }); } }, [api]);
  useEffect(() => { load(); }, [load]);
  const save = async () => { try { await api('/reputation', 'PUT', c); setMsg({ ok: true, text: 'Saved.' }); await load(); } catch (e: any) { setMsg({ ok: false, text: e.message }); } };
  if (!c) return <div className="text-sm text-slate-500">{msg?.text || 'Loading…'}</div>;
  return (
    <div className="space-y-5">
      {msg && <div className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>{msg.text}</div>}
      <section className={card}>
        <div className="flex items-start justify-between gap-3">
          <div><h3 className="flex items-center gap-2 text-lg font-bold text-slate-900"><Star size={16} /> Reputation score</h3><p className="mt-1 text-sm text-slate-500">Every member gets 0 to 100 points from things anyone can see. Nothing is hidden or guessed.</p></div>
          <label className="flex items-center gap-2 text-sm text-slate-800"><input type="checkbox" checked={c.enabled} onChange={(e) => setC({ ...c, enabled: e.target.checked })} /> {c.enabled ? 'On' : 'Off'}</label>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {WL.map(([k, l, h]) => <label key={k} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700"><span>{l}<span className="block text-xs text-slate-400">{h}</span></span><span className="flex items-center gap-1">{k === 'warnings' ? '−' : 'up to'} <input type="number" min={0} max={k === 'warnings' ? 80 : 50} className={inp} value={c.weights[k]} onChange={(e) => setC({ ...c, weights: { ...c.weights, [k]: Number(e.target.value) } })} /></span></label>)}
        </div>
        <h4 className="mt-5 text-sm font-semibold text-slate-900">Roles that unlock at a score</h4>
        {c.unlocks.map((u: any, i: number) => (
          <div key={i} className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-700">At <input type="number" min={1} max={100} className={inp} value={u.score} onChange={(e) => setC({ ...c, unlocks: c.unlocks.map((x: any, j: number) => (j === i ? { ...x, score: Number(e.target.value) } : x)) })} /> points give <div className="w-56"><RoleSelect communityId={communityId} value={u.roleId} onChange={(v) => setC({ ...c, unlocks: c.unlocks.map((x: any, j: number) => (j === i ? { ...x, roleId: v } : x)) })} /></div><button className={ghost} onClick={() => setC({ ...c, unlocks: c.unlocks.filter((_: any, j: number) => j !== i) })}><X size={13} /></button></div>
        ))}
        <div className="mt-2"><button className={ghost} onClick={() => setC({ ...c, unlocks: [...c.unlocks, { score: 70, roleId: '' }] })}><Plus size={13} /> Add a role</button></div>
        <label className="mt-3 flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={c.takeBack} onChange={(e) => setC({ ...c, takeBack: e.target.checked })} /> Take the role back if the score drops 5 or more points below</label>
        <div className="mt-3 flex items-center gap-2 text-sm text-slate-700">Show “could be staff” hint at <input type="number" min={50} max={100} className={inp} value={c.promoteHint} onChange={(e) => setC({ ...c, promoteHint: Number(e.target.value) })} /> points</div>
        <div className="mt-4"><button className={btn} onClick={save}>Save</button></div>
      </section>
      {c.enabled && board && (
        <section className={card}>
          <h3 className="text-lg font-bold text-slate-900">Top members</h3>
          <p className="mt-1 text-sm text-slate-500">{board.count} members scored · {board.low} below 15. Click a row to see where the points come from. Roles are given every few hours.</p>
          <div className="mt-3 divide-y divide-slate-100">{board.top.map((r: any) => (
            <div key={r.id} className="py-2 text-sm">
              <button className="flex w-full items-center gap-3 text-left" onClick={() => setOpen(open === r.id ? '' : r.id)}>
                {r.avatar && <img src={r.avatar} alt="" className="h-6 w-6 rounded-full" />}<span className="flex-1 text-slate-900">{r.name}{r.score >= c.promoteHint && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">could be staff</span>}</span>
                <span className="h-2 w-32 overflow-hidden rounded bg-slate-100"><span className="block h-2 bg-indigo-500" style={{ width: `${r.score}%` }} /></span><span className="w-8 text-right font-semibold text-slate-900">{r.score}</span>
              </button>
              {open === r.id && <div className="mt-2 grid gap-1 pl-9 text-xs text-slate-600 sm:grid-cols-2">{r.parts.map((p: any) => <div key={p.key} className="flex justify-between"><span>{p.label} <span className="text-slate-400">({p.detail})</span></span><span className={p.points < 0 ? 'text-rose-600' : 'text-slate-800'}>{p.points > 0 ? '+' : ''}{p.points}</span></div>)}</div>}
            </div>
          ))}</div>
        </section>
      )}
    </div>
  );
}
