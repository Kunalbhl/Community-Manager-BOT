/**
 * The website can be mid-reconnect to the bot for a second or two (a bot update, a network blip).
 * Instead of showing "Something went wrong" or "offline" for that blink, retry the request quietly.
 *
 *  - GET/HEAD: retried on a network error and on 502/503/504.
 *  - Anything else: retried only when the server says nothing was processed (retrySafe: true).
 */
const nativeFetch = window.fetch.bind(window);
const MAX_RETRIES = 5;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function isApi(input: RequestInfo | URL): boolean {
  try {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
    const u = new URL(raw, window.location.origin);
    return u.origin === window.location.origin && u.pathname.startsWith('/api/');
  } catch { return false; }
}

/**
 * Opening a tab again, or two screens asking for the same thing, should not wait on the network again.
 * Identical GETs share one request, and a good answer is reused for a few seconds. Any change (POST, PUT, DELETE, PATCH)
 * clears everything, so edits always show up at once.
 */
const GET_TTL_MS = 8_000;
// Lists that rarely change (channels, roles, servers) are kept a little longer so pickers open instantly.
const SLOW_LISTS = /\/(channels|roles|workspaces)(\/|\?|$)|\/discord\/guilds\/list|\/community$/;
const ttlFor = (key: string) => (SLOW_LISTS.test(key.split('|')[0]) ? 60_000 : GET_TTL_MS);
const getCache = new Map<string, { at: number; status: number; headers: [string, string][]; body: string }>();
const inflight = new Map<string, Promise<Response>>();
const NO_CACHE = /\/(auth|health|session|logout|login|setup-guide)\b|\/stream\b|\/events\/live\b/;
function cacheKey(input: RequestInfo | URL, init?: RequestInit): string | null {
  if (input instanceof Request) return null;
  const raw = typeof input === 'string' ? input : (input as URL).href;
  const u = new URL(raw, window.location.origin);
  if (NO_CACHE.test(u.pathname)) return null;
  const h = new Headers(init?.headers || {});
  return `${u.pathname}${u.search}|${h.get('x-community-id') || ''}|${h.get('authorization') || ''}`;
}
const rebuild = (c: { status: number; headers: [string, string][]; body: string }) => new Response(c.body, { status: c.status, headers: c.headers });

window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  if (!isApi(input)) return nativeFetch(input, init);
  const method = String(init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') { getCache.clear(); }
  else if (method === 'GET' && !init?.signal && (init?.cache as string | undefined) !== 'no-store') {
    const key = cacheKey(input, init);
    if (key) {
      const hit = getCache.get(key);
      if (hit && Date.now() - hit.at < ttlFor(key)) return rebuild(hit);
      const pending = inflight.get(key);
      if (pending) return pending.then((r) => r.clone());
      const p = (async () => {
        const res = await resilient(input, init, method);
        if (res.status === 200) {
          const body = await res.clone().text();
          if (getCache.size > 300) getCache.clear();
          getCache.set(key, { at: Date.now(), status: 200, headers: Array.from(res.headers.entries()), body });
        }
        return res;
      })().finally(() => inflight.delete(key));
      inflight.set(key, p);
      return p.then((r) => r.clone());
    }
  }
  return resilient(input, init, method);
};

async function resilient(input: RequestInfo | URL, init: RequestInit | undefined, method: string): Promise<Response> {
  const idempotent = method === 'GET' || method === 'HEAD';
  const body = init?.body;
  // A body that can only be read once cannot be sent twice.
  const replayable = idempotent || body == null || typeof body === 'string';
  if (!replayable || input instanceof Request) return nativeFetch(input, init);

  for (let attempt = 0; ; attempt++) {
    try {
      const res = await nativeFetch(input, init);
      const transient = res.status === 502 || res.status === 503 || res.status === 504;
      if (!transient || attempt >= MAX_RETRIES) return res;
      let safe = idempotent;
      if (!safe) safe = Boolean((await res.clone().json().catch(() => null))?.retrySafe);
      if (!safe) return res;
      const ra = Number(res.headers.get('Retry-After'));
      await sleep(Math.min(4000, (ra > 0 ? ra * 1000 : 800) + attempt * 400));
    } catch (err) {
      if (!idempotent || attempt >= MAX_RETRIES) throw err;
      await sleep(Math.min(4000, 600 + attempt * 500));
    }
  }
}
