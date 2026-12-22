import React, { useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';

/**
 * One import box for every "bring your old data" file: template download, .xlsx/.csv upload,
 * progress, and a list of rows that need attention. Used by recruiter codes and by member data.
 */
export interface ImportColumn { key: string; title: string; hint: string }
export interface ImportResult { row: number; label?: string; result: string; message?: string }

const btn = 'inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:border-indigo-400 hover:text-indigo-700 disabled:opacity-50';
const primary = 'inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-50';

export function FileImportCard({ columns, requiredKey, fillKeys, onTemplate, send, summarize, modeLabel, children }: {
  columns: readonly ImportColumn[]; requiredKey: string; fillKeys?: string[]; onTemplate: () => void | Promise<void>;
  send: (rows: any[], mode: 'skip' | 'update') => Promise<ImportResult[]>;
  summarize: (all: ImportResult[]) => string;
  modeLabel?: string;
  children?: React.ReactNode;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<'skip' | 'update'>('skip');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [results, setResults] = useState<ImportResult[] | null>(null);
  const [done, setDone] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const template = async () => { setErr(''); setBusy(true); try { await onTemplate(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } };

  const run = async (file: File) => {
    setErr(''); setResults(null); setDone('');
    try {
      let rows: any[][];
      if (/\.csv$/i.test(file.name)) {
        const text = await file.text();
        rows = text.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split(',').map((x) => x.replace(/^"|"$/g, '').trim()));
      } else {
        const { default: readXlsxFile } = await import('read-excel-file');
        rows = (await readXlsxFile(file)).map((r: any[]) => r.map((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v == null ? '' : String(v).trim())));
      }
      const head = (rows[0] || []).map((h) => String(h).toLowerCase());
      const idx = columns.map((c) => head.findIndex((h: string) => h === c.title.toLowerCase() || h === c.key.toLowerCase()));
      if (idx.every((i) => i < 0)) throw new Error('The first row must have the column titles. Download the template to see them.');
      const objs = rows.slice(1).map((r, i) => {
        const o: any = { __row: i + 2 };
        columns.forEach((c, j) => { if (idx[j] >= 0) o[c.key] = r[idx[j]]; });
        return o;
      }).filter((o: any) => (fillKeys || Object.keys(o).filter((k) => k !== '__row')).some((k) => o[k] !== '' && o[k] != null));
      if (!objs.length) throw new Error('The file has no rows to import.');
      const all: ImportResult[] = [];
      setProgress({ done: 0, total: objs.length });
      try {
        for (let i = 0; i < objs.length; i += 20) {
          const part = objs.slice(i, i + 20);
          let got: ImportResult[] | null = null;
          // A busy server answers with an error but may still finish: asking again is safe (existing rows are skipped or just updated).
          for (let tryNo = 0; tryNo < 3 && !got; tryNo++) {
            try { got = await send(part, mode); } catch (e) { if (tryNo === 2) throw e; await new Promise((r) => setTimeout(r, 3000)); }
          }
          all.push(...(got || []));
          setProgress({ done: Math.min(objs.length, i + 20), total: objs.length });
        }
        setResults(all); setDone(summarize(all));
      } catch (e: any) {
        if (all.length) { setResults(all); setDone(summarize(all)); }
        throw new Error(`${e.message} ${all.length ? `Stopped after ${all.length} rows. Upload the same file again to carry on: rows already imported are skipped.` : ''}`.trim());
      }
    } catch (e: any) { setErr(e.message); }
    finally { setTimeout(() => setProgress(null), 1500); if (fileRef.current) fileRef.current.value = ''; }
  };

  const bad = (results || []).filter((r) => r.result === 'error');
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <button className={btn} onClick={template} disabled={busy}><Download className="h-4 w-4" />{busy ? 'Preparing…' : 'Download template'}</button>
        <label className={`${primary} cursor-pointer`}><Upload className="h-4 w-4" />Upload file<input ref={fileRef} type="file" accept=".xlsx,.csv" className="hidden" onChange={(e) => e.target.files?.[0] && run(e.target.files[0])} /></label>
        {modeLabel && (
          <label className="flex items-center gap-2 text-sm text-slate-700">{modeLabel}
            <select value={mode} onChange={(e) => setMode(e.target.value as any)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"><option value="skip">skip it</option><option value="update">update it</option></select>
          </label>
        )}
      </div>
      <details className="mt-3 text-sm text-slate-600"><summary className="cursor-pointer font-semibold text-indigo-600">Columns in the file</summary>
        <ul className="mt-2 grid gap-1 sm:grid-cols-2">{columns.map((c) => <li key={c.key}><b>{c.title}</b> · {c.hint}</li>)}</ul>
      </details>
      {children}
      {progress && (
        <div className="mt-4" aria-live="polite">
          <div className="mb-1 flex justify-between text-xs font-semibold text-slate-600"><span>Importing…</span><span>{progress.done} / {progress.total}</span></div>
          <div className="h-2.5 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }} /></div>
        </div>
      )}
      {done && <p role="status" className="mt-3 text-sm font-semibold text-emerald-700">{done}</p>}
      {err && <p className="mt-3 text-sm font-semibold text-rose-700">{err}</p>}
      {!!bad.length && (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
          <div className="font-bold text-amber-800">{bad.length} row{bad.length > 1 ? 's' : ''} need attention</div>
          <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto text-amber-900">{bad.map((r) => <li key={r.row}>Row {r.row}{r.label ? ` (${r.label})` : ''}: {r.message}</li>)}</ul>
        </div>
      )}
    </>
  );
}
