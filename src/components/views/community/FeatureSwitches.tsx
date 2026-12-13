import React, { useEffect, useState } from 'react';
import { requestEnable } from '../../common/ChannelPromptHost.js';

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

  const toggle = async (m: Mod) => {
    if (m.enabled) return send(m);
    setBusy(m.key); setNote(null);
    const res = await requestEnable(communityId, m.key, m.label);
    if (res.message !== 'cancelled') {
      try { const j = await fetch(url, { credentials: 'include', headers: h, cache: 'no-store' }).then((r) => r.json()); if (j.success) setMods(j.data); } catch { /* keep list */ }
      setNote(res.ok ? { ok: true, text: `${m.label} is on.${res.used.length ? ` Using: ${res.used.length} existing channel(s).` : ''}${res.made.length ? ` Created: ${res.made.length} new channel(s).` : ''}` } : { ok: false, text: res.message || 'Could not switch this on.' });
    }
    setBusy('');
  };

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
