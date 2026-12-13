import React, { useEffect, useState } from 'react';
import { Smartphone, Download, Share, MoreVertical, CheckCircle2 } from 'lucide-react';
import { SiteHeader, SiteFooter, WRAP } from './SiteChrome.js';

/** "/install": put the dashboard on the phone's home screen like an app. No sign-in needed to install. */
export function InstallPage() {
  const [prompt, setPrompt] = useState<any>(null);
  const [done, setDone] = useState(false);
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isStandalone = typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone);

  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); setPrompt(e); };
    const onInstalled = () => setDone(true);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled); };
  }, []);

  const install = async () => {
    if (!prompt) return;
    prompt.prompt();
    try { const r = await prompt.userChoice; if (r?.outcome === 'accepted') setDone(true); } catch { /* ignore */ }
    setPrompt(null);
  };

  return (
    <div className="cm-site">
      <SiteHeader />
      <main>
        <section className={`${WRAP} mx-auto max-w-xl py-16 text-center`}>
          <Smartphone className="mx-auto h-12 w-12 text-indigo-500" />
          <h1 className="mt-4 text-3xl font-extrabold">Install on your phone</h1>
          <p className="mt-3 text-[var(--site-muted)]">Opens full screen with its own icon, like a normal app. You don't need to sign in to install it. You sign in with Discord the first time you open it.</p>

          {(done || isStandalone) ? (
            <p className="mt-8 flex items-center justify-center gap-2 font-semibold text-emerald-600"><CheckCircle2 className="h-5 w-5" /> Installed. Open it from your home screen.</p>
          ) : prompt ? (
            <button onClick={install} className="mt-8 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-base font-semibold text-white shadow hover:bg-indigo-500">
              <Download className="h-5 w-5" /> Install app
            </button>
          ) : isIos ? (
            <ol className="mx-auto mt-8 max-w-sm space-y-3 text-left text-sm">
              <li>1. Open this page in <b>Safari</b> (not inside Discord).</li>
              <li>2. Tap the <b>Share</b> button <Share className="inline h-4 w-4" />.</li>
              <li>3. Tap <b>Add to Home Screen</b>, then <b>Add</b>.</li>
            </ol>
          ) : (
            <ol className="mx-auto mt-8 max-w-sm space-y-3 text-left text-sm">
              <li>1. Open this page in <b>Chrome</b> (the in-Discord browser can't install apps: tap ⋮ then <b>Open in browser</b>).</li>
              <li>2. Tap the menu <MoreVertical className="inline h-4 w-4" />.</li>
              <li>3. Tap <b>Install app</b> or <b>Add to Home screen</b>.</li>
            </ol>
          )}
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
