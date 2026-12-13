import React, { useCallback, useEffect, useState } from 'react';
import { ThumbsUp, ThumbsDown } from 'lucide-react';
import { MemberName } from '../../common/DiscordPickers.js';
import { Card, Toggle, SaveBar, MultiPick, useApi, input, ghost } from './ServerToolsView.js';

const STATUS: [string, string][] = [['', 'All'], ['NEW', 'New'], ['CONSIDERING', 'Considering'], ['APPROVED', 'Approved'], ['DECLINED', 'Declined'], ['DONE', 'Done']];
const TONE: Record<string, string> = { NEW: 'bg-indigo-50 text-indigo-700', CONSIDERING: 'bg-amber-50 text-amber-800', APPROVED: 'bg-emerald-50 text-emerald-700', DECLINED: 'bg-rose-50 text-rose-700', DONE: 'bg-teal-50 text-teal-700' };

/** Members send ideas and feedback with /suggest and /feedback; staff follow them up here or in Discord. */
export function SuggestionsView({ communityId }: { communityId: string }) {
  const api = useApi(communityId);
  const [cfg, setCfg] = useState<any>(null);
  const [res, setRes] = useState<any>(null);
  const [rows, setRows] = useState<any[] | null>(null);
  const [status, setStatus] = useState('');
  const [kind, setKind] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => { api('').then((d: any) => { setCfg(d.config.suggestions); setRes(d.resources); }).catch((e: any) => setErr(e.message)); }, [api]);
  const load = useCallback(() => api(`/suggestions?${new URLSearchParams({ ...(status ? { status } : {}), ...(kind ? { kind } : {}) })}`).then(setRows).catch(() => setRows([])), [api, status, kind]);
  useEffect(() => { setRows(null); load(); }, [load]);

  const change = async (id: string, to: string) => {
    let reason = '';
    if (to === 'DECLINED') {
      const r = window.prompt('Reason for declining (required, the member and staff will see it).');
      if (r === null) return;
      if (r.trim().length < 3) { setErr('Add a short reason to decline.'); return; }
      reason = r.trim();
    }
    setErr('');
    try { await api(`/suggestions/${encodeURIComponent(id)}/status`, 'POST', { status: to, reason }); load(); } catch (e: any) { setErr(e.message); }
  };

  if (!cfg || !res) return <div className="h-64 animate-pulse rounded-2xl bg-slate-100" />;
  const set = (p: any) => setCfg({ ...cfg, ...p });
  return (
    <div className="space-y-6">
      <Card title="Suggestions and feedback" desc="Members use /suggest (an idea others can vote on) or /feedback (a note for staff). Each one is posted once in the channel you choose, and staff mark it Considering, Approved, Declined (with a reason) or Done. The member gets a DM."
        right={<Toggle module="suggestions" moduleLabel="Suggestions" on={cfg.enabled} onChange={(v) => set({ enabled: v })} label={cfg.enabled ? 'On' : 'Off'} />}>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="text-sm font-medium text-slate-700">Post them in this channel<select className={`${input} mt-1`} value={cfg.channelId || ''} onChange={(e) => set({ channelId: e.target.value })}><option value="">Choose a channel</option>{res.textChannels.map((c: any) => <option key={c.id} value={c.id}>#{c.name}</option>)}</select></label>
          <label className="text-sm font-medium text-slate-700">One per member every (minutes)<input type="number" min={0} className={`${input} mt-1`} value={cfg.cooldownMinutes} onChange={(e) => set({ cooldownMinutes: Number(e.target.value) })} /></label>
          <div className="text-sm font-medium text-slate-700 md:col-span-2">Staff who can change the status <span className="font-normal text-slate-500">(empty = people with Manage Server)</span><div className="mt-1"><MultiPick options={res.roles} value={cfg.staffRoleIds || []} onChange={(v) => set({ staffRoleIds: v })} placeholder="Add a role" prefix="@" /></div></div>
          <Toggle on={cfg.voting} onChange={(v) => set({ voting: v })} label="Members can vote 👍 / 👎 on suggestions" />
          <Toggle on={cfg.allowAnonymous} onChange={(v) => set({ allowAnonymous: v })} label="Allow sending without showing the name" />
          <Toggle on={cfg.dmAuthor} onChange={(v) => set({ dmAuthor: v })} label="DM the member when the status changes" />
        </div>
        <div className="mt-5"><SaveBar onSave={async () => { const saved = await api('/settings/suggestions', 'PUT', cfg); setCfg(saved.suggestions); }} /></div>
      </Card>

      <Card title="Everything sent" desc="Newest first. You can also change the status with the Staff button under each post in Discord.">
        <div className="mb-4 flex flex-wrap gap-2">
          {STATUS.map(([v, l]) => <button key={v} className={`rounded-lg border px-3 py-1.5 text-sm font-semibold ${status === v ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-200 text-slate-600'}`} onClick={() => setStatus(v)}>{l}</button>)}
          <select className="ml-auto rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">Suggestions and feedback</option><option value="SUGGESTION">Suggestions</option><option value="FEEDBACK">Feedback</option></select>
        </div>
        {err && <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{err}</p>}
        {!rows ? <div className="h-24 animate-pulse rounded-xl bg-slate-100" /> : !rows.length ? <p className="rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">Nothing here yet.</p> : (
          <ul className="space-y-3">
            {rows.map((r) => (
              <li key={r.id} className="rounded-xl border border-slate-200 p-4">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <b className="text-slate-900">{r.kind === 'FEEDBACK' ? '💬 Feedback' : '💡 Suggestion'} #{r.number}</b>
                  <span className={`rounded-full px-2 py-0.5 font-bold ${TONE[r.status]}`}>{r.status.toLowerCase()}</span>
                  <span className="text-slate-500">from <MemberName id={r.authorId} communityId={communityId} fallback={r.authorName} />{r.anonymous ? ' (anonymous in Discord)' : ''}</span>
                  <span className="text-slate-400">{new Date(r.createdAt).toLocaleDateString()}</span>
                  {r.kind === 'SUGGESTION' && <span className="ml-auto inline-flex items-center gap-2 text-slate-500"><ThumbsUp className="h-3.5 w-3.5" />{r.up}<ThumbsDown className="h-3.5 w-3.5" />{r.down}</span>}
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800">{r.text}</p>
                {r.statusReason && <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600"><b>{r.status === 'DECLINED' ? 'Why it was declined:' : 'Staff note:'}</b> {r.statusReason}</p>}
                <div className="mt-3 flex flex-wrap gap-2">
                  {[['CONSIDERING', '🤔 Considering'], ['APPROVED', '✅ Approve'], ['DECLINED', '❌ Decline'], ['DONE', '🎉 Done']].filter(([k]) => k !== r.status).map(([k, l]) => <button key={k} className={ghost} onClick={() => change(r.id, k)}>{l}</button>)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
