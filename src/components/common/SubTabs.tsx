import React from 'react';

export interface SubTabItem { id: string; label: string; icon?: React.ComponentType<{ className?: string }>; n?: number; warn?: boolean; dot?: boolean | null; iconClass?: string }

/** The one tab style used everywhere in the dashboard (the same as Rewards): pills with an icon, an optional count and an optional on/off dot. */
export function SubTabs({ tabs, value, onChange, className = '', right }: { tabs: SubTabItem[]; value: string; onChange: (id: string) => void; className?: string; right?: React.ReactNode }) {
  return (
    <div role="tablist" className={`flex flex-wrap items-center gap-2 ${className}`}>
      {tabs.map((t) => {
        const on = value === t.id;
        return (
          <button key={t.id} role="tab" aria-selected={on} onClick={() => onChange(t.id)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-bold transition ${on ? 'bg-indigo-600 text-white' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>
            {t.icon && <t.icon className={`h-4 w-4 ${on ? '' : t.iconClass || ''}`} />}{t.label}
            {t.n ? <span className={`rounded-full px-1.5 text-xs ${on ? 'bg-white/20' : t.warn ? 'bg-amber-100 text-amber-800' : 'bg-slate-100'}`}>{t.n}</span> : null}
            {t.dot != null && <span className={`h-2 w-2 rounded-full ${t.dot ? 'bg-emerald-400' : 'bg-slate-300'}`} aria-label={t.dot ? 'on' : 'off'} />}
          </button>
        );
      })}
      {right}
    </div>
  );
}
