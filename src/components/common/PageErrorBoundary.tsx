import React from 'react';

/**
 * Catches a page that fails to load or crashes, so the rest of the app stays usable.
 * After a new version goes live, an open tab can ask for a page file that no longer exists; reloading once fixes it.
 */
export class PageErrorBoundary extends React.Component<{ children: React.ReactNode; resetKey?: string }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidUpdate(prev: { resetKey?: string }) { if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null }); }
  componentDidCatch(error: Error) {
    const stale = /dynamically imported module|Importing a module script failed|Loading chunk|ChunkLoadError/i.test(String(error?.message || error));
    if (stale) {
      try { if (!sessionStorage.getItem('cm_reloaded_once')) { sessionStorage.setItem('cm_reloaded_once', '1'); window.location.reload(); return; } } catch { /* ignore */ }
    }
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="mx-auto mt-10 max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm" role="alert">
        <h2 className="text-lg font-bold text-slate-900">This page could not load</h2>
        <p className="mt-2 text-sm text-slate-600">The app may have just been updated. Reloading usually fixes it. Your settings are safe.</p>
        <div className="mt-4 flex justify-center gap-2">
          <button onClick={() => { try { sessionStorage.removeItem('cm_reloaded_once'); } catch { /* ignore */ } window.location.reload(); }} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">Reload page</button>
          <button onClick={() => this.setState({ error: null })} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Try again</button>
        </div>
      </div>
    );
  }
}
