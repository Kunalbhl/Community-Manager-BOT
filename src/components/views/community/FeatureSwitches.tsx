import React, { useEffect, useState } from 'react';
import { ChannelSelect } from '../../common/DiscordPickers.js';

interface PlanNeed { id: string; label: string; why: string; optional: boolean; lazy: boolean; kind: 'text' | 'category'; current: { id: string; name: string } | null; candidates: { id: string; name: string; isPublic: boolean; best: boolean }[]; suggestion: { name: string; permissions: string[] } }
interface Plan { ask: boolean; connected: boolean; canCreate: boolean; missing: string[]; needs: PlanNeed[]; allReady: boolean }
type Pick = { mode: 'use' | 'create' | 'skip' | 'other'; channelId?: string };

interface Mod { key: string; label: string; description: string; enabled: boolean; group: string }

/** Every feature starts off. Switching one on creates the channels it needs (reusing any that already exist). */
export function FeatureSwitches({ communityId }: { communityId: string }) {
  const [mods, setMods] = useState<Mod[] | null>(null);
  const [busy, setBusy] = useState('');
  const [all, setAll] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const url = `/api/v1/communities/${encodeURIComponent(communityId)}/modules`;
  const h = { 'Content-Type': 'application/json', 'x-community-id': communityId };

  useEffect(() => {
    fetch(url, { credentials: 'include', headers: h }).then((r) => r.json()).then((j) => setMods(j.success ? j.data : [])).catch(() => setMods([]));
  }, [communityId]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (m: Mod, channels?: Record<string, any>) => {
    setBusy(m.key); setNote(null);
    try {
      const r = await fetch(`${url}/${m.key}`, { method: 'PUT', credentials: 'include', headers: h, body: JSON.stringify({ enabled: !m.enabled, channels }) });
      const j = await r.json();
      if (!r.ok || !j.success) throw new Error(j?.error?.message || j?.message || 'Could not change this feature.');
      setMods(j.data.modules);
      const made: string[] = j.data.made || [];
      const used: string[] = j.data.used || [];
      const errs: string[] = j.data.errors || [];
      setNote(errs.length ? { ok: false, text: errs[0] } : { ok: true, text: `${m.label} is ${m.enabled ? 'off' : 'on'}.${used.length ? ` Using: ${used.length} existing channel(s).` : ''}${made.length ? ` Created: ${made.length} new channel(s).` : ''}` });
    } catch (e: any) { setNote({ ok: false, text: e.message }); }
    setBusy('');
  };

  const [ask, setAsk] = useState<{ mod: Mod; plan: Plan; picks: Record<string, Pick> } | null>(null);
  const toggle = async (m: Mod) => {
    if (m.enabled) return send(m);
    setBusy(m.key); setNote(null);
    try {
      const r = await fetch(`${url}/${m.key}/channel-plan`, { credentials: 'include', headers: h });
      const j = await r.json();
      const plan: Plan | undefined = j?.data;
      if (!plan || !plan.ask || !plan.connected || !plan.needs.length) { setBusy(''); return send(m); }
      const picks: Record<string, Pick> = {};
      for (const n of plan.needs) {
        if (n.current) picks[n.id] = { mode: 'use', channelId: n.current.id };
        else if (n.candidates[0] && n.candidates[0].best) picks[n.id] = { mode: 'use', channelId: n.candidates[0].id };
        else picks[n.id] = { mode: n.lazy || !plan.canCreate ? 'skip' : 'create' };
      }
      setAsk({ mod: m, plan, picks });
    } catch { return send(m); }
    setBusy('');
  };
  const confirm = async () => {
    if (!ask) return;
    const channels: Record<string, any> = {};
    for (const n of ask.plan.needs) {
      const p = ask.picks[n.id];
      if (!p) continue;
      if (p.mode === 'use' || p.mode === 'other') { if (p.channelId) channels[n.id] = { mode: 'use', channelId: p.channelId }; }
      else channels[n.id] = { mode: p.mode };
    }
    const m = ask.mod; setAsk(null);
    await send(m, channels);
  };
  const setPick = (id: string, p: Pick) => setAsk((a) => (a ? { ...a, picks: { ...a.picks, [id]: p } } : a));

  const [clean, setClean] = useState<{ items: { id: string; name: string; feature: string; removed?: boolean; error?: string }[]; skipped: string[] } | null>(null);
  const cleanup = async (apply: boolean) => {
    setBusy('cleanup'); setNote(null);
    try {
      const r = await fetch(`/api/v1/communities/${encodeURIComponent(communityId)}/cleanup-channels`, { method: 'POST', credentials: 'include', headers: h, body: JSON.stringify({ apply }) });
      const j = await r.json();
      if (!r.ok || !j.success) throw new Error(j?.error?.message || j?.message || 'Could not check the channels.');
      setClean(j.data);
      if (apply) setNote({ ok: true, text: `Removed ${j.data.items.filter((i: any) => i.removed).length} unused channel(s).` });
    } catch (e: any) { setNote({ ok: false, text: e.message }); }
    setBusy('');
  };

  if (!mods) return <div className="h-24 animate-pulse rounded-2xl bg-slate-200/60" />;
  const groups = all ? ['Core', 'Moderation', 'Community'] : ['Core'];
  const onCount = mods.filter((m) => m.enabled).length;
  return (
    <section id="feature-switches" className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <h2 className="text-base font-bold text-slate-900">Choose your features</h2>
      <p className="mt-1 text-sm text-slate-600">Everything starts off. Switch on only what you want. Turning a feature on checks your server for a channel it can use, asks you to confirm it, and creates one only if none exists. Turning it off never deletes anything.</p>
      {note && <p className={`mt-3 text-sm font-semibold ${note.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{note.text}</p>}
      {ask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label={`Channels for ${ask.mod.label}`}>
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">Channels for {ask.mod.label}</h3>
            <p className="mt-1 text-sm text-slate-600">I looked in your server. Confirm which channel to use, or let me create a new one.</p>
            {ask.plan.missing.length > 0 && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">The bot needs {ask.plan.missing.join(' and ')} to create channels. You can still pick existing ones.</p>}
            <div className="mt-3 space-y-4">
              {ask.plan.needs.map((n) => {
                const p = ask.picks[n.id];
                return (
                  <fieldset key={n.id} className="rounded-xl border border-slate-200 p-3">
                    <legend className="px-1 text-sm font-bold text-slate-900">{n.label}{n.optional ? ' (optional)' : ''}</legend>
                    <p className="text-xs text-slate-500">{n.why}</p>
                    <div className="mt-2 space-y-1.5 text-sm text-slate-700">
                      {n.current && <label className="flex items-start gap-2"><input type="radio" name={n.id} checked={p?.mode === 'use' && p.channelId === n.current.id} onChange={() => setPick(n.id, { mode: 'use', channelId: n.current!.id })} className="mt-1" /><span>Keep <b>#{n.current.name}</b> <span className="text-emerald-700">(already set)</span></span></label>}
                      {n.candidates.map((c) => (
                        <label key={c.id} className="flex items-start gap-2"><input type="radio" name={n.id} checked={p?.mode === 'use' && p.channelId === c.id} onChange={() => setPick(n.id, { mode: 'use', channelId: c.id })} className="mt-1" />
                          <span>Use existing <b>#{c.name}</b>{c.isPublic && n.suggestion.permissions[0]?.startsWith('Hidden') ? <span className="text-amber-700"> (everyone can see it, not recommended)</span> : null}</span></label>
                      ))}
                      {ask.plan.canCreate && <label className="flex items-start gap-2"><input type="radio" name={n.id} checked={p?.mode === 'create'} onChange={() => setPick(n.id, { mode: 'create' })} className="mt-1" />
                        <span>Create new <b>{n.kind === 'category' ? '' : '#'}{n.suggestion.name}</b>
                          <ul className="mt-0.5 list-disc pl-4 text-xs text-slate-500">{n.suggestion.permissions.map((x) => <li key={x}>{x}</li>)}</ul></span></label>}
                      <label className="flex items-start gap-2"><input type="radio" name={n.id} checked={p?.mode === 'other'} onChange={() => setPick(n.id, { mode: 'other' })} className="mt-1" />
                        <span className="flex-1">Choose a different {n.kind === 'category' ? 'category' : 'channel'}
                          {p?.mode === 'other' && <span className="mt-1 block"><ChannelSelect communityId={communityId} kind={n.kind} value={p.channelId || ''} onChange={(v: string) => setPick(n.id, { mode: 'other', channelId: v })} /></span>}</span></label>
                      {n.optional && <label className="flex items-start gap-2"><input type="radio" name={n.id} checked={p?.mode === 'skip'} onChange={() => setPick(n.id, { mode: 'skip' })} className="mt-1" /><span>Leave it as it is</span></label>}
                    </div>
                  </fieldset>
                );
              })}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setAsk(null)} className="rounded-lg bg-slate-100 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-200">Cancel</button>
              <button type="button" onClick={confirm} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-700">Switch on</button>
            </div>
          </div>
        </div>
      )}
      {groups.map((g) => (
        <div key={g} className="mt-4">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{g}</p>
          <div className="mt-1 divide-y divide-slate-100 rounded-xl border border-slate-100">
            {mods.filter((m) => m.group === g).map((m) => (
              <div key={m.key} className="flex items-center justify-between gap-4 px-4 py-3">
                <div className="min-w-0"><p className="text-sm font-semibold text-slate-900">{m.label}</p><p className="text-xs text-slate-500">{m.description}</p></div>
                <button type="button" role="switch" aria-checked={m.enabled} aria-label={`${m.label} ${m.enabled ? 'on' : 'off'}`} disabled={busy === m.key} onClick={() => toggle(m)}
                  className={`relative h-6 w-11 shrink-0 rounded-full transition ${m.enabled ? 'bg-emerald-500' : 'bg-slate-300'} ${busy === m.key ? 'opacity-60' : ''}`}>
                  <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${m.enabled ? 'left-[22px]' : 'left-0.5'}`} />
                </button>
              </div>
            ))}
          </div>
        </div>
      ))}
      <button type="button" onClick={() => setAll(!all)} className="mt-3 inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-3 py-1.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-100">
        {all ? 'Show fewer' : `Expand all ${mods.length} features`} <span className="font-normal text-indigo-500">· {onCount} on</span>
      </button>
      {all && <div className="mt-5 rounded-xl border border-slate-100 p-4">
        <p className="text-sm font-semibold text-slate-900">Unused channels</p>
        <p className="text-xs text-slate-500">Finds channels the bot created for a feature that is off and that nobody has used, so you can remove them. Channels people have written in are never touched.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" disabled={busy === 'cleanup'} onClick={() => cleanup(false)} className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-200">Check for unused channels</button>
          {clean && clean.items.some((i) => !i.removed) && <button type="button" disabled={busy === 'cleanup'} onClick={() => cleanup(true)} className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700">Remove {clean.items.filter((i) => !i.removed).length} channel(s)</button>}
        </div>
        {clean && <ul className="mt-2 space-y-1 text-xs text-slate-600">
          {clean.items.map((i) => <li key={i.id}>{i.removed ? '🗑️ Removed' : i.error ? '⚠️' : '•'} #{i.name} <span className="text-slate-400">({i.feature}{i.error ? `: ${i.error}` : ''})</span></li>)}
          {clean.skipped.map((x, n) => <li key={n} className="text-slate-400">Kept: {x}</li>)}
          {!clean.items.length && !clean.skipped.length && <li>Nothing to remove.</li>}
        </ul>}
      </div>}
    </section>
  );
}
