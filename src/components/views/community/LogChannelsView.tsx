import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { Card, Pick, useApi } from './ServerToolsView.js';

/**
 * Settings -> Log channels: every place the bot writes a log or report, in one table.
 * Each value is saved to the setting that feature already uses; feature pages only point here.
 */
const ROWS = [
  { key: 'serverLogs', title: 'Server logs', hint: 'Joins, leaves, deleted and edited messages, role changes. Turn it on and choose events in Moderation → Server logs.' },
  { key: 'recruitment', title: 'Recruitment log', hint: 'Every application, score, decision and recruiter credit.' },
  { key: 'tickets', title: 'Tickets log', hint: 'Tickets opened and closed.' },
  { key: 'automod', title: 'Auto-moderation reports', hint: 'Each message or account the bot catches. Empty means the Server logs channel.' },
] as const;

export function LogChannelsView({ communityId }: { communityId: string }) {
  const api = useApi(communityId);
  const [res, setRes] = useState<any>(null);
  const [v, setV] = useState<Record<string, string> | null>(null);
  const [all, setAll] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([api(''), api('/log-channels')]).then(([t, l]: any[]) => { setRes(t.resources); setV(l); }).catch((e: any) => setMsg({ ok: false, text: e.message }));
  }, [communityId]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!v) return;
    setBusy(true); setMsg(null);
    try { setV(await api('/log-channels', 'PUT', v)); setMsg({ ok: true, text: 'Saved.' }); }
    catch (e: any) { setMsg({ ok: false, text: e.message }); }
    finally { setBusy(false); setTimeout(() => setMsg(null), 4000); }
  };

  if (!v || !res) return <div className="h-40 animate-pulse rounded-2xl bg-slate-200/60" />;
  return (
    <div className="space-y-6">
      <Card title="Log channels" desc="Where the bot writes its logs and reports. Use a channel only your staff can see."
        right={<button onClick={save} disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-50"><Save className="h-4 w-4" />{busy ? 'Saving…' : 'Save'}</button>}>
        <div className="mb-5 flex flex-wrap items-end gap-3 rounded-xl border border-indigo-200 bg-indigo-50 p-4">
          <div className="min-w-[240px] flex-1">
            <div className="text-sm font-semibold text-slate-800">Send everything to one channel</div>
            <div className="mt-1"><Pick options={res.textChannels} value={all} onChange={setAll} placeholder="Choose a channel" /></div>
          </div>
          <button disabled={!all} onClick={() => setV({ ...v, ...Object.fromEntries(ROWS.map((r) => [r.key, all])) })} className="rounded-xl border border-indigo-300 bg-white px-4 py-2 text-sm font-bold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50">Use it for all four</button>
          <p className="w-full text-xs text-slate-600">Then change any row below, for example a private channel just for tickets. Nothing is saved until you press Save.</p>
        </div>
        <div className="divide-y divide-slate-100">
          {ROWS.map((r) => (
            <div key={r.key} className="grid gap-2 py-4 md:grid-cols-[1fr_320px] md:items-center">
              <div><div className="font-semibold text-slate-900">{r.title}</div><p className="text-xs text-slate-500">{r.hint}</p></div>
              <Pick options={res.textChannels} value={v[r.key]} onChange={(x) => setV({ ...v, [r.key]: x })} placeholder="Not set" />
            </div>
          ))}
        </div>
        <p className="mt-4 text-xs text-slate-500">Rewards wallet: each reward item has its own log channel, set on the item in Recruitment → Rewards.</p>
        {msg && <p role="status" className={`mt-3 text-sm font-semibold ${msg.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{msg.text}</p>}
      </Card>
    </div>
  );
}
