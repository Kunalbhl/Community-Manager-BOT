import { AiNotice } from '../../common/AiNotice.js';
import React, { useCallback, useEffect, useState } from 'react';
import { useApi, Toggle } from './ServerToolsView';

const card = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';
const btn = 'inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50';

export function LanguagesView({ communityId }: { communityId: string }) {
  const api = useApi(communityId);
  const [d, setD] = useState<any>(null);
  const [c, setC] = useState<any>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sample, setSample] = useState('Welcome to our server! Say hello in the general channel.');
  const [lang, setLang] = useState('es');
  const [out, setOut] = useState('');
  const load = useCallback(async () => { try { const r = await api('/languages'); setD(r); setC(r.config); } catch (e: any) { setMsg({ ok: false, text: e.message }); } }, [api]);
  useEffect(() => { load(); }, [load]);
  if (!c || !d) return <div className="text-sm text-slate-500">{msg?.text || 'Loading…'}</div>;
  const toggle = (k: string) => setC({ ...c, offered: c.offered.includes(k) ? c.offered.filter((x: string) => x !== k) : [...c.offered, k] });
  return (
    <div className="space-y-5">
      {msg && <div className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>{msg.text}</div>}
      <section className={card}>
        <div className="flex items-start justify-between gap-3"><div><h3 className="text-lg font-bold text-slate-900">Languages</h3><p className="mt-1 text-sm text-slate-500">Members choose with <b>/language</b>. The bot’s private messages to them (welcome, buddy, check-in) arrive in their language, with your original underneath. <b>/translate</b> translates any text for them. Translation uses the AI key.</p></div>
        <AiNotice communityId={communityId} what="Translation" />
          <Toggle on={c.enabled} onChange={(v) => setC({ ...c, enabled: v })} label={c.enabled ? 'On' : 'Off'} /></div>
        <label className="mt-3 block text-sm text-slate-700">Your server’s own language<select className="mt-1 block rounded-lg border border-slate-300 px-3 py-1.5 text-sm" value={c.defaultLang} onChange={(e) => setC({ ...c, defaultLang: e.target.value })}>{Object.entries(d.all).map(([k, n]) => <option key={k} value={k}>{n as string}</option>)}</select></label>
        <div className="mt-3 text-sm text-slate-700">Languages members can choose</div>
        <div className="mt-1 flex flex-wrap gap-2">{Object.entries(d.all).map(([k, n]) => <label key={k} className={`cursor-pointer rounded-full border px-3 py-1 text-xs ${c.offered.includes(k) ? 'border-indigo-300 bg-indigo-50 text-indigo-800' : 'border-slate-200 text-slate-600'}`}><input type="checkbox" className="mr-1" checked={c.offered.includes(k)} onChange={() => toggle(k)} />{n as string}</label>)}</div>
        <div className="mt-4"><button className={btn} onClick={async () => { try { await api('/languages', 'PUT', c); setMsg({ ok: true, text: 'Saved.' }); await load(); } catch (e: any) { setMsg({ ok: false, text: e.message }); } }}>Save</button></div>
      </section>
      <section className={card}>
        <h3 className="text-lg font-bold text-slate-900">Try it</h3>
        <textarea className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" rows={2} value={sample} onChange={(e) => setSample(e.target.value)} />
        <div className="mt-2 flex items-center gap-2"><select className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm" value={lang} onChange={(e) => setLang(e.target.value)}>{Object.entries(d.all).map(([k, n]) => <option key={k} value={k}>{n as string}</option>)}</select><button className={btn} onClick={async () => { try { setOut((await api('/languages/test', 'POST', { text: sample, lang })).text); } catch (e: any) { setOut(e.message); } }}>Translate</button></div>
        {out && <div className="mt-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-800">{out}</div>}
      </section>
      <section className={card}>
        <h3 className="text-lg font-bold text-slate-900">What members chose</h3>
        {!d.stats.length ? <p className="mt-2 text-sm text-slate-500">Nobody has chosen a language yet.</p> : <div className="mt-2 flex flex-wrap gap-2">{d.stats.map((s: any) => <span key={s.lang} className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-700">{s.name}: {s.members}</span>)}</div>}
      </section>
    </div>
  );
}
