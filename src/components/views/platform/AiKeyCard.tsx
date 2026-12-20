import React, { useEffect, useState } from 'react';
import { KeyRound, CheckCircle, AlertCircle } from 'lucide-react';

/** Platform Owner only: paste the AI key here instead of on the server. The key is never shown again, only its last 4 characters. */
export const AiKeyCard: React.FC<{ platformKey: string }> = ({ platformKey }) => {
  const [info, setInfo] = useState<{ configured: boolean; source: string; last4: string | null; updatedAt: string | null } | null>(null);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const headers = { 'x-platform-key': platformKey || 'cr_platform_verified_claim_token', 'Content-Type': 'application/json' };

  const load = async () => {
    try { const r = await fetch('/api/v1/platform/ai-key', { headers }); const j = await r.json(); if (j.success) setInfo(j.data); } catch { /* ignore */ }
  };
  useEffect(() => { load(); }, [platformKey]);

  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch('/api/v1/platform/ai-key', { method: 'PUT', headers, body: JSON.stringify({ apiKey: value }) });
      const j = await r.json();
      if (j.success) { setInfo(j.data); setValue(''); setMsg({ ok: true, text: j.message || 'Saved.' }); }
      else setMsg({ ok: false, text: j.error?.message || j.message || 'Could not save the key.' });
    } catch { setMsg({ ok: false, text: 'Could not reach the server. Try again.' }); }
    setBusy(false);
  };
  const remove = async () => {
    setBusy(true); setMsg(null);
    try { const r = await fetch('/api/v1/platform/ai-key', { method: 'DELETE', headers }); const j = await r.json(); if (j.success) { setInfo(j.data); setMsg({ ok: true, text: 'Saved key removed.' }); } } catch { /* ignore */ }
    setBusy(false);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center gap-2"><KeyRound className="h-5 w-5 text-indigo-600" /><h3 className="text-base font-bold text-slate-900">AI key</h3>
        <span className={`ml-auto rounded-full px-2 py-0.5 text-xs font-semibold ${info?.configured ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
          {info?.configured ? `Set · ends ${info.last4}${info.source === 'server' ? ' (from server)' : ''}` : 'Not set'}
        </span>
      </div>
      <p className="mt-1 text-sm text-slate-500">Turns on translation and "Build with AI" for every server. Only you (Platform Owner) can see or change this. Use a free Google AI Studio key from a project with no billing.</p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <input type="password" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Paste the key here" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        <button onClick={save} disabled={busy || value.trim().length < 20} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">{busy ? 'Checking...' : 'Test & save'}</button>
        {info?.source === 'dashboard' && <button onClick={remove} disabled={busy} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Remove</button>}
      </div>
      {msg && <p className={`mt-2 flex items-center gap-1.5 text-sm ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{msg.ok ? <CheckCircle className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}{msg.text}</p>}
    </div>
  );
};
