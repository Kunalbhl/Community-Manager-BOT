import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Toggle } from './ServerToolsView';
import { requestEnable, disableModule } from '../../common/ChannelPromptHost.js';

const SHIELDS: { key: string; name: string; what: string; where: string }[] = [
  { key: 'automod', name: 'Auto-moderation', what: 'Catches spam, invite links, mass mentions and bad words, and guards against raids.', where: 'Auto-moderation tab' },
  { key: 'scamShield', name: 'Scam & phishing shield', what: 'Deletes known scam and phishing links, look-alike domains and fake gift offers.', where: 'Auto-moderation tab' },
  { key: 'altGuard', name: 'Alt & fake-account guard', what: 'Flags brand-new, empty or suspicious accounts when they join.', where: 'Auto-moderation tab' },
  { key: 'antiNuke', name: 'Anti-nuke', what: 'Stops mass deleting of channels or roles, mass bans, webhooks and sneaky permission grants.', where: 'Auto-moderation tab' },
  { key: 'verification', name: 'Verification', what: 'New members press Verify before they can see the server.', where: 'Members → Verification' },
  { key: 'warnings', name: 'Warnings', what: 'Points for each rule broken, with an action at each level.', where: 'Warnings tab' },
  { key: 'modmail', name: 'Modmail', what: 'Members message the bot privately and staff answer from a ticket.', where: 'Tickets tab' },
  { key: 'logs', name: 'Server logs', what: 'A record of joins, leaves, deleted and edited messages and role changes.', where: 'Server logs tab' },
];

export function ProtectionView({ communityId }: { communityId: string }) {
  const [state, setState] = useState<Record<string, boolean>>({});
  const [msg, setMsg] = useState('');
  const h = { 'x-community-id': communityId, 'Content-Type': 'application/json' };
  const load = useCallback(async () => {
    try {
      const j = await fetch(`/api/v1/communities/${communityId}/modules`, { credentials: 'include', headers: h }).then((r) => r.json());
      const list = j?.data?.modules || j?.data || [];
      const m: Record<string, boolean> = {}; for (const x of list) m[x.key] = Boolean(x.enabled ?? x.on);
      setState(m);
    } catch (e: any) { setMsg(e.message); }
  }, [communityId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  const set = async (key: string, enabled: boolean) => {
    setMsg('');
    try {
      if (enabled) {
        const res = await requestEnable(communityId, key, SHIELDS.find((x) => x.key === key)?.name || key);
        if (res.message === 'cancelled') return;
        if (!res.ok) throw new Error(res.message || 'Could not switch this on.');
      } else {
        const res = await disableModule(communityId, key);
        if (!res.ok) throw new Error(res.message || 'Could not switch this off.');
      }
      await load();
    } catch (e: any) { setMsg(e.message); }
  };
  const on = SHIELDS.filter((s) => state[s.key]).length;
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900"><ShieldCheck size={18} /> Server protection</h3>
      <p className="mt-1 text-sm text-slate-500">{on} of {SHIELDS.length} shields are on. Switch one on here, then fine-tune it in the tab named beside it.</p>
      {msg && <div className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{msg}</div>}
      <div className="mt-3 divide-y divide-slate-100">
        {SHIELDS.map((s) => (
          <div key={s.key} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-[240px] flex-1"><div className="font-semibold text-slate-900">{s.name}</div><div className="text-sm text-slate-500">{s.what}</div><div className="mt-0.5 text-xs text-slate-400">Settings: {s.where}</div></div>
            <Toggle on={Boolean(state[s.key])} onChange={(v) => set(s.key, v)} label={state[s.key] ? 'On' : 'Off'} />
          </div>
        ))}
      </div>
    </section>
  );
}
