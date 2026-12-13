import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';

/** "Install app" in the top bar. Shows only while the browser says the app can be installed (never when already installed). */
export function InstallButton() {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    window.addEventListener('cm:install-ready', f);
    return () => window.removeEventListener('cm:install-ready', f);
  }, []);
  const ev = (window as any).__cmInstall;
  if (!ev) return null;
  const go = async () => {
    try { ev.prompt(); await ev.userChoice; } catch { /* ignore */ }
    (window as any).__cmInstall = null; tick((n) => n + 1);
  };
  return (
    <button onClick={go} title="Install Community Manager as an app" aria-label="Install app" className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 sm:px-2.5">
      <Download className="h-4 w-4" /><span className="max-sm:hidden">Install app</span>
    </button>
  );
}
