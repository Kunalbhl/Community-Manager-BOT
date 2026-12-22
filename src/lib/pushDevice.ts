/** Shared by Settings → Phone and desktop alerts and the first-run device screen. */
export const api = (path: string, init?: RequestInit) => fetch(`/api/v1/push${path}`, { credentials: 'include', headers: { 'Content-Type': 'application/json' }, ...init }).then((r) => r.json());
export const b64 = (s: string) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };
export const deviceName = () => { const u = navigator.userAgent; return /iPhone|iPad/.test(u) ? 'iPhone / iPad' : /Android/.test(u) ? 'Android phone' : /Windows/.test(u) ? 'Windows computer' : /Mac/.test(u) ? 'Mac' : 'This device'; };
export const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const isInstalledApp = () => Boolean(window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone);

/** Must be called from a tap: asks for permission, subscribes this device and saves it. Throws a plain-language error. */
export async function enablePush(): Promise<void> {
  if (Notification.permission === 'denied') throw new Error('Notifications are blocked for this site. Allow them in your browser or phone settings, then try again.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('You did not allow notifications.');
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  const key = (await api('/key'))?.data?.publicKey;
  if (!key) throw new Error('Push is not available right now.');
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
  const r = await api('/subscribe', { method: 'POST', body: JSON.stringify({ subscription: sub.toJSON(), device: deviceName() }) });
  if (!r.success) throw new Error(r?.error?.message || 'Could not save this device.');
}
