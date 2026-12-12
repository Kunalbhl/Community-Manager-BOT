import React, { useCallback, useEffect, useState } from 'react';
import { Send, Clock, Pin, Trash2, Megaphone, Plus, X } from 'lucide-react';
import { useApi } from './ServerToolsView';
import { ChannelSelect } from '../../common/DiscordPickers';

type Field = { name: string; value: string; inline?: boolean };
type Design = { title?: string; description?: string; color?: string; imageUrl?: string; thumbnailUrl?: string; footer?: string; author?: string; fields?: Field[]; timestamp?: boolean; content?: string };
const card = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';
const inp = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900';
const btn = 'inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50';
const ghost = 'inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50';
const fmt = (s: string) => { const d = new Date(s); const p = (n: number) => String(n).padStart(2, '0'); return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`; };

function Preview({ d }: { d: Design }) {
  const has = d.title || d.description || d.fields?.length || d.imageUrl;
  return (
    <div className="rounded-lg bg-[#313338] p-4 text-sm text-slate-100">
      {d.content && <div className="mb-2 whitespace-pre-wrap">{d.content}</div>}
      {has ? (
        <div className="max-w-md rounded border-l-4 bg-[#2b2d31] p-3" style={{ borderColor: d.color || '#5865F2' }}>
          {d.author && <div className="mb-1 text-xs font-semibold">{d.author}</div>}
          {d.title && <div className="font-semibold">{d.title}</div>}
          {d.description && <div className="mt-1 whitespace-pre-wrap text-slate-300">{d.description}</div>}
          {!!d.fields?.length && <div className="mt-2 grid grid-cols-2 gap-2">{d.fields.filter((f) => f.name || f.value).map((f, i) => <div key={i} className={f.inline ? '' : 'col-span-2'}><div className="text-xs font-semibold">{f.name}</div><div className="text-slate-300">{f.value}</div></div>)}</div>}
          {d.imageUrl && <img src={d.imageUrl} alt="" className="mt-2 max-h-48 rounded" />}
          {(d.footer || d.timestamp) && <div className="mt-2 text-xs text-slate-400">{d.footer}{d.footer && d.timestamp ? ' • ' : ''}{d.timestamp ? 'now' : ''}</div>}
        </div>
      ) : !d.content && <div className="text-slate-400">Your post appears here as you type.</div>}
    </div>
  );
}

export function EmbedKitView({ communityId }: { communityId: string }) {
  const api = useApi(communityId);
  const [d, setD] = useState<Design>({ color: '#5865F2', fields: [] });
  const [channelId, setChannelId] = useState('');
  const [when, setWhen] = useState('');
  const [publish, setPublish] = useState(false);
  const [kit, setKit] = useState<any>(null);
  const [posts, setPosts] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [apChannel, setApChannel] = useState('');

  const load = useCallback(async () => { try { const r = await api('/embeds'); setKit(r.kit); setPosts(r.posts); } catch (e: any) { setMsg({ ok: false, text: e.message }); } }, [api]);
  useEffect(() => { load(); }, [load]);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setMsg(null); try { await fn(); } catch (e: any) { setMsg({ ok: false, text: e.message }); } finally { setBusy(false); } };
  const set = (p: Partial<Design>) => setD({ ...d, ...p });
  const need = () => { if (!channelId) throw new Error('Choose a channel first.'); };
  const saveAuto = (autoPublish: any) => run(async () => { await api('/embeds/auto-publish', 'PUT', autoPublish); await load(); });

  return (
    <div className="space-y-5">
      {msg && <div className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>{msg.text}</div>}
      <section className={card}>
        <h3 className="text-lg font-bold text-slate-900">Design a post</h3>
        <p className="mt-1 text-sm text-slate-500">Build a good-looking message with a live preview. Send it now, schedule it, or keep it at the bottom of a channel.</p>
        <div className="mt-4 grid gap-5 lg:grid-cols-2">
          <div className="space-y-2">
            <input className={inp} placeholder="Title" value={d.title || ''} maxLength={256} onChange={(e) => set({ title: e.target.value })} />
            <textarea className={inp} rows={5} placeholder="Text (supports **bold**, links, @role mentions as written in Discord)" value={d.description || ''} maxLength={4000} onChange={(e) => set({ description: e.target.value })} />
            <textarea className={inp} rows={2} placeholder="Message above the box (optional, e.g. @everyone)" value={d.content || ''} maxLength={1900} onChange={(e) => set({ content: e.target.value })} />
            <div className="flex flex-wrap items-center gap-3 text-sm text-slate-700">
              <label className="flex items-center gap-2">Colour <input type="color" value={d.color || '#5865F2'} onChange={(e) => set({ color: e.target.value })} /></label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={Boolean(d.timestamp)} onChange={(e) => set({ timestamp: e.target.checked })} /> Show time</label>
            </div>
            <input className={inp} placeholder="Big picture link (https://…)" value={d.imageUrl || ''} onChange={(e) => set({ imageUrl: e.target.value })} />
            <input className={inp} placeholder="Small picture link (https://…)" value={d.thumbnailUrl || ''} onChange={(e) => set({ thumbnailUrl: e.target.value })} />
            <div className="grid gap-2 sm:grid-cols-2"><input className={inp} placeholder="Small heading above" value={d.author || ''} maxLength={200} onChange={(e) => set({ author: e.target.value })} /><input className={inp} placeholder="Footer" value={d.footer || ''} maxLength={200} onChange={(e) => set({ footer: e.target.value })} /></div>
            {(d.fields || []).map((f, i) => (
              <div key={i} className="flex gap-2"><input className={inp} placeholder="Label" value={f.name} onChange={(e) => set({ fields: d.fields!.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} /><input className={inp} placeholder="Value" value={f.value} onChange={(e) => set({ fields: d.fields!.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })} /><label className="flex items-center gap-1 text-xs text-slate-600"><input type="checkbox" checked={Boolean(f.inline)} onChange={(e) => set({ fields: d.fields!.map((x, j) => (j === i ? { ...x, inline: e.target.checked } : x)) })} />side</label><button className={ghost} onClick={() => set({ fields: d.fields!.filter((_, j) => j !== i) })}><X size={13} /></button></div>
            ))}
            {(d.fields?.length || 0) < 10 && <button className={ghost} onClick={() => set({ fields: [...(d.fields || []), { name: '', value: '', inline: true }] })}><Plus size={13} /> Add a label and value</button>}
          </div>
          <div className="space-y-3">
            <Preview d={d} />
            <ChannelSelect communityId={communityId} value={channelId} onChange={setChannelId} placeholder="Choose where to post" />
            <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} /> Also publish to followers (announcement channels only)</label>
            <div className="flex flex-wrap gap-2">
              <button className={btn} disabled={busy} onClick={() => run(async () => { need(); const r = await api('/embeds/send', 'POST', { channelId, design: d, publish }); setMsg({ ok: true, text: r.published ? 'Posted and published to followers.' : 'Posted.' }); })}><Send size={14} /> Send now</button>
              <button className={ghost} disabled={busy} onClick={() => run(async () => { need(); await api('/embeds/sticky', 'POST', { channelId, design: d }); setMsg({ ok: true, text: 'Sticky message set. It stays at the bottom of that channel.' }); await load(); })}><Pin size={14} /> Keep at the bottom</button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input type="datetime-local" className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm" value={when} onChange={(e) => setWhen(e.target.value)} />
              <button className={ghost} disabled={busy || !when} onClick={() => run(async () => { need(); await api('/embeds/schedule', 'POST', { channelId, design: d, at: new Date(when).toISOString(), publish }); setMsg({ ok: true, text: 'Scheduled.' }); setWhen(''); await load(); })}><Clock size={14} /> Schedule</button>
            </div>
          </div>
        </div>
      </section>

      <section className={card}>
        <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900"><Clock size={16} /> Scheduled posts</h3>
        {!posts.length && <p className="mt-2 text-sm text-slate-500">Nothing scheduled.</p>}
        <div className="mt-2 divide-y divide-slate-100">{posts.map((p) => (
          <div key={p.id} className="flex items-center gap-3 py-2 text-sm"><div className="flex-1"><div className="text-slate-900">{p.design.title || p.design.description?.slice(0, 60) || 'Post'}</div><div className="text-xs text-slate-500">{fmt(p.at)} · {p.status === 'WAITING' ? 'waiting' : p.status === 'SENT' ? 'sent' : `failed: ${p.error || ''}`}</div></div>{p.status === 'WAITING' && <button className={ghost} onClick={() => run(async () => { await api(`/embeds/posts/${p.id}`, 'DELETE'); await load(); })}><Trash2 size={13} /> Cancel</button>}</div>
        ))}</div>
      </section>

      <section className={card}>
        <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900"><Pin size={16} /> Sticky messages</h3>
        <p className="mt-1 text-sm text-slate-500">The bot reposts these at the bottom of the channel after people chat, so they never scroll away.</p>
        {!kit?.stickies?.length && <p className="mt-2 text-sm text-slate-500">None yet. Design a post above and press “Keep at the bottom”.</p>}
        <div className="mt-2 divide-y divide-slate-100">{(kit?.stickies || []).map((st: any) => (
          <div key={st.id} className="flex items-center gap-3 py-2 text-sm"><div className="flex-1"><div className="text-slate-900">{st.design.title || st.design.description?.slice(0, 60) || 'Sticky'}</div><div className="text-xs text-slate-500">Channel {st.channelId}</div></div><button className={ghost} onClick={() => { setD(st.design); setChannelId(st.channelId); }}>Edit</button><button className={ghost} onClick={() => run(async () => { await api(`/embeds/sticky/${st.id}`, 'DELETE'); await load(); })}><Trash2 size={13} /> Remove</button></div>
        ))}</div>
      </section>

      <section className={card}>
        <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900"><Megaphone size={16} /> Auto-publish announcements</h3>
        <p className="mt-1 text-sm text-slate-500">In an announcement channel, every new message is published to servers that follow it, without pressing Publish.</p>
        <label className="mt-3 flex items-center gap-2 text-sm text-slate-800"><input type="checkbox" checked={Boolean(kit?.autoPublish?.enabled)} onChange={(e) => saveAuto({ enabled: e.target.checked, channelIds: kit?.autoPublish?.channelIds || [] })} /> Publish automatically</label>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <div className="min-w-[220px]"><ChannelSelect communityId={communityId} value={apChannel} onChange={setApChannel} placeholder="Only these channels (empty = all announcement channels)" /></div>
          <button className={ghost} disabled={!apChannel} onClick={() => { saveAuto({ enabled: true, channelIds: [...new Set([...(kit?.autoPublish?.channelIds || []), apChannel])] }); setApChannel(''); }}>Add</button>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">{(kit?.autoPublish?.channelIds || []).map((c: string) => <span key={c} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700">{c}<button onClick={() => saveAuto({ enabled: kit.autoPublish.enabled, channelIds: kit.autoPublish.channelIds.filter((x: string) => x !== c) })}><X size={11} /></button></span>)}</div>
      </section>
    </div>
  );
}
