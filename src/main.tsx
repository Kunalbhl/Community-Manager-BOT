import {StrictMode, Suspense, lazy} from 'react';
import {createRoot} from 'react-dom/client';
import './lib/resilientFetch.js';
import './lib/dateFormat.js';
import App from './App.tsx';
import './index.css';
import { initTheme } from './lib/theme.js';
import { initRefreshSpin } from './lib/refreshSpin.js';
initRefreshSpin();
initTheme();
// Lets the browser offer "Install app" (address bar on desktop, menu on phones). Also keeps the install button ready.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); (window as any).__cmInstall = e; window.dispatchEvent(new Event('cm:install-ready')); });
  window.addEventListener('appinstalled', () => { (window as any).__cmInstall = null; window.dispatchEvent(new Event('cm:install-ready')); });
  if ('serviceWorker' in navigator && import.meta.env.PROD) window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined); });
}

const JoinPage = lazy(() => import('./pages/JoinPage.tsx'));
const GiveawayPage = lazy(() => import('./pages/GiveawayPage.tsx'));
const isJoin = window.location.pathname.startsWith('/join/');
const isGiveaway = window.location.pathname.startsWith('/g/');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isJoin ? <Suspense fallback={<div className="min-h-screen bg-[#0b0d17]" />}><JoinPage /></Suspense> : isGiveaway ? <Suspense fallback={<div className="min-h-screen bg-[#0b0d17]" />}><GiveawayPage /></Suspense> : <App />}
  </StrictMode>,
);
