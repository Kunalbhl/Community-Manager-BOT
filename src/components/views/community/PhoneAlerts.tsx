import React, { useEffect, useState } from 'react';
import { Smartphone } from 'lucide-react';

const KINDS: { key: string; label: string }[] = [
  { key: 'application', label: 'New applications' },
  { key: 'ticket', label: 'Tickets and modmail' },
  { key: 'alert', label: 'Security alerts (raid, scam, anti-nuke)' },
];
const b64 = (s: string) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };
const deviceName = () => { const u = navigator.userAgent; return /iPhone|iPad/.test(u) ? 'iPhone / iPad' : /Android/.test(u) ? 'Android phone' : /Windows/.test(u) ? 'Windows computer' : /Mac/.test(u) ? 'Mac' : 'This device'; };

/** Lets each staff member switch on phone/desktop push for this device and choose what they get. */
export function PhoneAlerts() {
  const [devices, setDevices] = useState<{ id: string; kinds: string[]; device?: string }[]>([]);
  const [here, setHere] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const supported = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const ios = /iPhone|iPad/.test(navigator.userAgent);
  const standalone = (window.matchMedia?.('(display-mode: standalone)').matches) || (navigator as any).standalone;
  const j = (path: string, init?: RequestInit) => fetch(`/api/v1/push${path}`, { credentials: 'include', headers: { 'Content-Type': 'application/json' }, ...init }).then((r) => r.json());

  const load = async () => {
    const r = await j('/devices').catch(() => null);
    setDevices(r?.data?.devices || []);
    if (supported) { const reg = await navigator.serviceWorker.getRegistration('/'); const s = await reg?.pushManager.getSubscription(); if (s) { const id = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s.endpoint)).then((b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')); setHere(id); } else setHere(null); }
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const enable = async () => {
    setBusy(true); setMsg(null);
    try {
      if (Notification.permission === 'denied') throw new Error('Notifications are blocked for this site. Allow them in your browser or phone settings, then try again.');
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('You did not allow notifications.');
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;
      const key = (await j('/key'))?.data?.publicKey;
      if (!key) throw new Error('Push is not available right now.');
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
      const r = await j('/subscribe', { method: 'POST', body: JSON.stringify({ subscription: sub.toJSON(), device: deviceName() }) });
      if (!r.success) throw new Error(r?.error?.message || 'Could not save this device.');
      await j('/test', { method: 'POST' });
      setMsg({ ok: true, text: 'Done. A test alert was sent to this device.' });
      await load();
    } catch (e: any) { setMsg({ ok: false, text: e.message }); }
    setBusy(false);
  };
  const toggleKind = async (d: { id: string; kinds: string[] }, k: string) => {
    const kinds = d.kinds.includes(k) ? d.kinds.filter((x) => x !== k) : [...d.kinds, k];
    await j(`/devices/${d.id}`, { method: 'PUT', body: JSON.stringify({ kinds }) }); load();
  };
  const remove = async (id: string) => {
    if (id === here) { const reg = await navigator.serviceWorker.getRegistration('/'); await (await reg?.pushManager.getSubscription())?.unsubscribe(); }
    await j(`/devices/${id}`, { method: 'DELETE' }); load();
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="flex items-center gap-2"><Smartphone className="h-5 w-5 text-indigo-600" /><h3 className="text-base font-bold text-slate-900">Phone and desktop alerts</h3></div>
      <p className="mt-1 text-sm text-slate-600">Get a push for new applications, tickets, modmail and security alerts, even when Discord is closed. Only you see your own devices.</p>
      {!supported && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">This browser cannot show push alerts. Use Chrome, Edge or Safari (on iPhone, first install the app).</p>}
      {supported && ios && !standalone && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">On iPhone: tap Share, then “Add to Home Screen”, open the app from your home screen, and come back here.</p>}
      {supported && <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy || (!!here && devices.some((d) => d.id === here))} onClick={enable} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-50">{here && devices.some((d) => d.id === here) ? 'This device is on' : 'Turn on for this device'}</button>
        {here && devices.some((d) => d.id === here) && <button type="button" onClick={async () => { const r = await j('/test', { method: 'POST' }); setMsg({ ok: true, text: `Test alert sent to ${r?.data?.sent ?? 0} device(s).` }); }} className="rounded-xl bg-slate-100 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-200">Send a test</button>}
      </div>}
      {msg && <p role="status" className={`mt-3 text-sm font-semibold ${msg.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{msg.text}</p>}
      {devices.length > 0 && <div className="mt-4 space-y-3">
        {devices.map((d) => (
          <div key={d.id} className="rounded-xl border border-slate-100 p-3">
            <div className="flex items-center justify-between"><p className="text-sm font-semibold text-slate-800">{d.device || 'Device'}{d.id === here ? ' (this one)' : ''}</p><button type="button" onClick={() => remove(d.id)} className="text-xs font-bold text-rose-600 hover:underline">Remove</button></div>
            <div className="mt-2 flex flex-wrap gap-4 text-sm text-slate-700">{KINDS.map((k) => <label key={k.key} className="flex items-center gap-2"><input type="checkbox" checked={d.kinds.includes(k.key)} onChange={() => toggleKind(d, k.key)} />{k.label}</label>)}</div>
          </div>
        ))}
      </div>}
      <p className="mt-3 text-xs text-slate-500">Application alerts go to owners, controllers, recruiters and interviewers. Tickets and security alerts go to owners and controllers.</p>
    </div>
  );
}
