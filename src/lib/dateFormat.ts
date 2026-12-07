/**
 * Show every date in the dashboard as DD/MM/YYYY (and times with am/pm).
 * Runs once at start-up: where a screen does not pick a language itself, use en-GB
 * instead of the browser default, so 7 December 2026 reads 07/12/2026, never 12/7/2026.
 */
const proto = Date.prototype as any;
for (const name of ['toLocaleDateString', 'toLocaleTimeString', 'toLocaleString'] as const) {
  const original = proto[name];
  if (original.__ddmmyyyy) continue;
  const wrapped = function (this: Date, locales?: any, options?: any) {
    if (locales !== undefined) return original.call(this, locales, options);
    const wantsTime = name !== 'toLocaleDateString' && !(options && (options.hour12 !== undefined || options.hourCycle !== undefined || options.timeStyle));
    return original.call(this, 'en-GB', wantsTime ? { ...(options || {}), hour12: true } : options);
  };
  (wrapped as any).__ddmmyyyy = true;
  proto[name] = wrapped;
}
