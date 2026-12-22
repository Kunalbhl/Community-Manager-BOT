import React, { useState } from 'react';
import { BellRing } from 'lucide-react';
import { enablePush, isInstalledApp, pushSupported } from '../../lib/pushDevice.js';

const KEY = 'cm_device_setup_done';
const seen = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return true; } };
const mark = () => { try { localStorage.setItem(KEY, '1'); } catch { /* ignore */ } };

/**
 * First time the installed app is opened on a device: ask for alert permission before going in.
 * Browsers only show the permission prompt after a tap, so this screen holds that tap.
 */
export function DeviceSetupGate({ signedIn }: { signedIn: boolean }) {
  const [open, setOpen] = useState(() => pushSupported() && isInstalledApp() && !seen() && Notification.permission === 'default');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!open || !signedIn) return null;
  const done = () => { mark(); setOpen(false); };
  const allow = async () => { setBusy(true); setErr(''); try { await enablePush(); done(); } catch (e: any) { setErr(e.message); } setBusy(false); };
  return (
    <div role="dialog" aria-modal="true" aria-label="Set up this device" className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xl">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600"><BellRing className="h-7 w-7" /></div>
        <h2 className="mt-4 text-xl font-bold text-slate-900">Turn on alerts for this device</h2>
        <p className="mt-2 text-sm text-slate-600">Get a notification for new applications, tickets, modmail and security alerts, even when the app is closed. You can change what you receive any time in Settings.</p>
        {err && <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">{err}</p>}
        <button type="button" disabled={busy} onClick={allow} className="mt-6 w-full rounded-xl bg-indigo-600 px-4 py-3 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-50">{busy ? 'Waiting…' : 'Allow alerts'}</button>
        <button type="button" onClick={done} className="mt-2 w-full rounded-xl px-4 py-2 text-sm font-semibold text-slate-500 hover:bg-slate-100">Not now</button>
      </div>
    </div>
  );
}
