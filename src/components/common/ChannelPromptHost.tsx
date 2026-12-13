import React, { useEffect, useRef, useState } from 'react';
import { ChannelSelect } from './DiscordPickers.js';

interface PlanNeed { id: string; label: string; why: string; optional: boolean; lazy: boolean; kind: 'text' | 'category'; current: { id: string; name: string } | null; candidates: { id: string; name: string; isPublic: boolean; best: boolean }[]; suggestion: { name: string; permissions: string[] } }
interface Plan { ask: boolean; connected: boolean; canCreate: boolean; missing: string[]; needs: PlanNeed[]; allReady: boolean }
type Pick = { mode: 'use' | 'create' | 'skip' | 'other'; channelId?: string };
export interface EnableResult { ok: boolean; message?: string; made: string[]; used: string[]; errors: string[] }
interface Req { communityId: string; key: string; label: string; resolve: (r: EnableResult) => void }

const EVENT = 'cm:enable-module';
let hostReady = false;
const headers = (communityId: string) => ({ 'Content-Type': 'application/json', 'x-community-id': communityId });
const none = (ok: boolean, message?: string): EnableResult => ({ ok, message, made: [], used: [], errors: [] });

async function put(communityId: string, key: string, enabled: boolean, channels?: Record<string, any>): Promise<EnableResult> {
  try {
    const r = await fetch(`/api/v1/communities/${encodeURIComponent(communityId)}/modules/${key}`, { method: 'PUT', credentials: 'include', headers: headers(communityId), body: JSON.stringify({ enabled, channels }) });
    const j = await r.json();
    if (!r.ok || !j.success) return none(false, j?.error?.message || j?.message || 'Could not change this feature.');
    const errors: string[] = j.data?.errors || [];
    return { ok: !errors.length, message: errors[0], made: j.data?.made || [], used: j.data?.used || [], errors };
  } catch { return none(false, 'Could not reach the server. Check your connection and try again.'); }
}

/** Switch a feature on. Checks the server for the channels it needs and asks first, from any page. */
export function requestEnable(communityId: string, key: string, label: string): Promise<EnableResult> {
  if (!hostReady) return put(communityId, key, true);
  return new Promise((resolve) => window.dispatchEvent(new CustomEvent(EVENT, { detail: { communityId, key, label, resolve } as Req })));
}
export const disableModule = (communityId: string, key: string) => put(communityId, key, false);

/** Mounted once in the app. Shows the "which channel should I use?" pop-up for any feature switched on anywhere. */
export function ChannelPromptHost() {
  const [ask, setAsk] = useState<{ req: Req; plan: Plan; picks: Record<string, Pick> } | null>(null);
  const [busy, setBusy] = useState(false);
  const queue = useRef<Req[]>([]);
  const active = useRef(false);

  const next = async () => {
    if (active.current) return;
    const req = queue.current.shift();
    if (!req) return;
    active.current = true;
    try {
      const r = await fetch(`/api/v1/communities/${encodeURIComponent(req.communityId)}/modules/${req.key}/channel-plan`, { credentials: 'include', headers: headers(req.communityId), cache: 'no-store' });
      const plan: Plan | undefined = (await r.json())?.data;
      if (!plan || !plan.ask || !plan.connected || !plan.needs.length) { req.resolve(await put(req.communityId, req.key, true)); active.current = false; return next(); }
      const picks: Record<string, Pick> = {};
      for (const n of plan.needs) {
        if (n.current) picks[n.id] = { mode: 'use', channelId: n.current.id };
        else if (n.candidates[0] && n.candidates[0].best) picks[n.id] = { mode: 'use', channelId: n.candidates[0].id };
        else picks[n.id] = { mode: n.lazy || !plan.canCreate ? 'skip' : 'create' };
      }
      setAsk({ req, plan, picks });
    } catch { req.resolve(await put(req.communityId, req.key, true)); active.current = false; next(); }
  };

  useEffect(() => {
    hostReady = true;
    const on = (e: Event) => { queue.current.push((e as CustomEvent).detail as Req); next(); };
    window.addEventListener(EVENT, on);
    return () => { hostReady = false; window.removeEventListener(EVENT, on); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const finish = (res: EnableResult) => { ask?.req.resolve(res); setAsk(null); setBusy(false); active.current = false; next(); };
  const cancel = () => finish(none(false, 'cancelled'));
  const confirm = async () => {
    if (!ask) return;
    setBusy(true);
    const channels: Record<string, any> = {};
    for (const n of ask.plan.needs) {
      const p = ask.picks[n.id];
      if (!p) continue;
      if (p.mode === 'use' || p.mode === 'other') { if (p.channelId) channels[n.id] = { mode: 'use', channelId: p.channelId }; }
      else channels[n.id] = { mode: p.mode };
    }
    finish(await put(ask.req.communityId, ask.req.key, true, channels));
  };
  const setPick = (id: string, p: Pick) => setAsk((a) => (a ? { ...a, picks: { ...a.picks, [id]: p } } : a));

  if (!ask) return null;
  const { req, plan, picks } = ask;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label={`Channels for ${req.label}`}>
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
        <h3 className="text-base font-bold text-slate-900">Channels for {req.label}</h3>
        <p className="mt-1 text-sm text-slate-600">I looked in your server. Confirm which channel to use, or let me create a new one.</p>
        {plan.missing.length > 0 && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">The bot needs {plan.missing.join(' and ')} to create channels. You can still pick existing ones.</p>}
        <div className="mt-3 space-y-4">
          {plan.needs.map((n) => {
            const p = picks[n.id];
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
                  {plan.canCreate && <label className="flex items-start gap-2"><input type="radio" name={n.id} checked={p?.mode === 'create'} onChange={() => setPick(n.id, { mode: 'create' })} className="mt-1" />
                    <span>Create new <b>{n.kind === 'category' ? '' : '#'}{n.suggestion.name}</b>
                      <ul className="mt-0.5 list-disc pl-4 text-xs text-slate-500">{n.suggestion.permissions.map((x) => <li key={x}>{x}</li>)}</ul></span></label>}
                  <label className="flex items-start gap-2"><input type="radio" name={n.id} checked={p?.mode === 'other'} onChange={() => setPick(n.id, { mode: 'other' })} className="mt-1" />
                    <span className="flex-1">Choose a different {n.kind === 'category' ? 'category' : 'channel'}
                      {p?.mode === 'other' && <span className="mt-1 block"><ChannelSelect communityId={req.communityId} kind={n.kind} value={p.channelId || ''} onChange={(v: string) => setPick(n.id, { mode: 'other', channelId: v })} /></span>}</span></label>
                  {n.optional && <label className="flex items-start gap-2"><input type="radio" name={n.id} checked={p?.mode === 'skip'} onChange={() => setPick(n.id, { mode: 'skip' })} className="mt-1" /><span>Leave it as it is</span></label>}
                </div>
              </fieldset>
            );
          })}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={cancel} disabled={busy} className="rounded-lg bg-slate-100 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-200">Cancel</button>
          <button type="button" onClick={confirm} disabled={busy} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-60">{busy ? 'Switching on…' : 'Switch on'}</button>
        </div>
      </div>
    </div>
  );
}
