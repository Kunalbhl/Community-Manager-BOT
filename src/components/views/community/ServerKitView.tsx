import React, { useCallback, useEffect, useState } from 'react';
import { Wand2, LayoutTemplate, Archive, RotateCcw, Trash2, Check, Plus } from 'lucide-react';
import { useApi } from './ServerToolsView';

type Tpl = { id: string; name: string; description: string; roles: number; channels: number };
type Backup = { id: string; label: string; createdAt: string; auto: boolean; counts: { roles: number; channels: number } };
const fmt = (s: string) => { const d = new Date(s); const p = (n: number) => String(n).padStart(2, '0'); return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const card = 'rounded-xl border border-slate-700/60 bg-slate-900/50 p-4';
const btn = 'inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50';
const ghost = 'inline-flex items-center gap-1.5 rounded-lg border border-slate-600 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800 disabled:opacity-50';

export function ServerKitView({ communityId }: { communityId: string }) {
  const api = useApi(communityId);
  const [tpls, setTpls] = useState<Tpl[]>([]);
  const [backups, setBackups] = useState<Backup[]>([]);
  const [auto, setAuto] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [preview, setPreview] = useState<any>(null);
  const [source, setSource] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmRestore, setConfirmRestore] = useState<string | null>(null);
  const [withSettings, setWithSettings] = useState(false);

  const load = useCallback(async () => {
    try { const t = await api('/kit/templates'); setTpls(t.templates); setAuto(t.autoBackup); setBackups(await api('/kit/backups')); } catch (e: any) { setMsg({ ok: false, text: e.message }); }
  }, [api]);
  useEffect(() => { load(); }, [load]);

  const run = async (fn: () => Promise<void>) => { setBusy(true); setMsg(null); try { await fn(); } catch (e: any) { setMsg({ ok: false, text: e.message }); } finally { setBusy(false); } };
  const plan = (body: any) => run(async () => { const r = await api('/kit/plan', 'POST', body); setPreview(r); setSource(body.templateId ? { templateId: body.templateId } : { plan: r.plan }); });
  const apply = () => run(async () => {
    const r = await api('/kit/apply', 'POST', source);
    setMsg({ ok: !r.errors.length, text: `Added ${r.made.roles} roles, ${r.made.categories} categories and ${r.made.channels} channels. Skipped ${r.reused.roles + r.reused.categories + r.reused.channels} that already existed.${r.errors.length ? ' Problems: ' + r.errors.slice(0, 3).join('; ') : ''} A backup was taken first.` });
    setPreview(null); await load();
  });

  return (
    <div className="space-y-5">
      {msg && <div className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-900/40 text-emerald-200' : 'bg-rose-900/40 text-rose-200'}`}>{msg.text}</div>}

      <section className={card}>
        <h3 className="flex items-center gap-2 font-semibold text-slate-100"><Wand2 size={16} /> Build with AI</h3>
        <p className="mt-1 text-sm text-slate-400">Describe the server in one sentence. You see the plan first; nothing is created until you press Build. Existing roles and channels are never touched.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <input value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="e.g. a Valorant clan with scrims, a recruitment area and a staff room" className="min-w-[260px] flex-1 rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-slate-100" maxLength={400} />
          <button className={btn} disabled={busy || prompt.trim().length < 5} onClick={() => plan({ prompt })}>Make a plan</button>
        </div>
      </section>

      <section className={card}>
        <h3 className="flex items-center gap-2 font-semibold text-slate-100"><LayoutTemplate size={16} /> Ready-made templates</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {tpls.map((t) => (
            <div key={t.id} className="rounded-lg border border-slate-700 p-3">
              <div className="font-medium text-slate-100">{t.name}</div>
              <div className="mt-0.5 text-xs text-slate-400">{t.description}</div>
              <div className="mt-2 text-xs text-slate-500">{t.roles} roles · {t.channels} channels</div>
              <button className={`${ghost} mt-2`} disabled={busy} onClick={() => plan({ templateId: t.id })}>Preview</button>
            </div>
          ))}
        </div>
      </section>

      {preview && (
        <section className={card}>
          <h3 className="font-semibold text-slate-100">Plan: {preview.plan.title}</h3>
          {!preview.preview && <p className="mt-1 text-sm text-amber-300">The bot is not connected to this server right now, so existing items cannot be checked.</p>}
          <div className="mt-2 grid gap-4 md:grid-cols-2">
            <div>
              <div className="text-xs uppercase text-slate-500">Roles</div>
              {(preview.preview?.roles || preview.plan.roles).map((r: any) => <div key={r.name} className="text-sm text-slate-200">{r.exists ? <Check size={12} className="mr-1 inline text-emerald-400" /> : <Plus size={12} className="mr-1 inline text-indigo-400" />}{r.name}{r.exists && <span className="ml-1 text-xs text-slate-500">(already there)</span>}</div>)}
              {!preview.plan.roles.length && <div className="text-sm text-slate-500">No new roles.</div>}
            </div>
            <div>
              <div className="text-xs uppercase text-slate-500">Channels</div>
              {(preview.preview?.categories || preview.plan.categories).map((c: any) => (
                <div key={c.name} className="mb-1.5">
                  <div className="text-sm font-medium text-slate-200">{c.name}{c.staffOnly && <span className="ml-1 text-xs text-amber-300">staff only</span>}</div>
                  {c.channels.map((ch: any) => <div key={ch.name} className="pl-3 text-sm text-slate-300">{ch.exists ? <Check size={11} className="mr-1 inline text-emerald-400" /> : <Plus size={11} className="mr-1 inline text-indigo-400" />}{ch.type === 'voice' ? '🔊 ' : ''}{ch.name}</div>)}
                </div>
              ))}
            </div>
          </div>
          <div className="mt-3 flex gap-2"><button className={btn} disabled={busy} onClick={apply}>Build it</button><button className={ghost} onClick={() => setPreview(null)}>Cancel</button></div>
        </section>
      )}

      <section className={card}>
        <h3 className="flex items-center gap-2 font-semibold text-slate-100"><Archive size={16} /> Backups</h3>
        <p className="mt-1 text-sm text-slate-400">Saves your roles, channels, categories, permissions and the bot’s settings. Restoring only puts back what is missing; it never deletes or changes what is there.</p>
        <label className="mt-3 flex items-center gap-2 text-sm text-slate-200">
          <input type="checkbox" checked={auto} onChange={(e) => run(async () => { await api('/kit/settings', 'PUT', { autoBackup: e.target.checked }); setAuto(e.target.checked); })} />
          Back up automatically every day (keeps the last 7)
        </label>
        <div className="mt-3"><button className={btn} disabled={busy} onClick={() => run(async () => { await api('/kit/backups', 'POST', { label: 'Manual backup' }); setMsg({ ok: true, text: 'Backup saved.' }); await load(); })}>Back up now</button></div>
        <div className="mt-3 divide-y divide-slate-800">
          {!backups.length && <div className="py-2 text-sm text-slate-500">No backups yet.</div>}
          {backups.map((b) => (
            <div key={b.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <div className="min-w-[200px] flex-1"><div className="text-slate-100">{b.label}{b.auto && <span className="ml-1 text-xs text-slate-500">(automatic)</span>}</div><div className="text-xs text-slate-500">{fmt(b.createdAt)} · {b.counts.roles} roles · {b.counts.channels} channels</div></div>
              {confirmRestore === b.id ? (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-xs text-slate-300"><input type="checkbox" checked={withSettings} onChange={(e) => setWithSettings(e.target.checked)} /> also restore bot settings</label>
                  <button className={btn} disabled={busy} onClick={() => run(async () => { const r = await api(`/kit/backups/${b.id}/restore`, 'POST', { withSettings }); setMsg({ ok: !r.errors.length, text: `Restored ${r.roles} roles and ${r.channels} channels${r.settings ? ' and the bot settings' : ''}.${r.errors.length ? ' Problems: ' + r.errors.slice(0, 3).join('; ') : ''}` }); setConfirmRestore(null); })}>Yes, restore</button>
                  <button className={ghost} onClick={() => setConfirmRestore(null)}>Cancel</button>
                </div>
              ) : (
                <>
                  <button className={ghost} disabled={busy} onClick={() => setConfirmRestore(b.id)}><RotateCcw size={13} /> Restore</button>
                  <button className={ghost} disabled={busy} onClick={() => run(async () => { await api(`/kit/backups/${b.id}`, 'DELETE'); await load(); })}><Trash2 size={13} /></button>
                </>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
