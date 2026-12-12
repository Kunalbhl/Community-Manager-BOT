import React, { useCallback, useEffect, useState } from 'react';
import { useApi } from './ServerToolsView';

const card = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';
export function StaffReportView({ communityId }: { communityId: string }) {
  const api = useApi(communityId);
  const [days, setDays] = useState(30);
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const load = useCallback(async () => { try { setErr(''); setData(await api(`/staff-report?days=${days}`)); } catch (e: any) { setErr(e.message); } }, [api, days]);
  useEffect(() => { load(); }, [load]);
  const th = 'px-2 py-2 text-left text-xs font-semibold uppercase text-slate-500';
  return (
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h3 className="text-lg font-bold text-slate-900">Staff activity report</h3><p className="mt-1 text-sm text-slate-500">What each person on your team did. Shows only people with activity in the period.</p></div>
        <select className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 30, 90, 365].map((d) => <option key={d} value={d}>Last {d} days</option>)}</select>
      </div>
      {err && <div className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{err}</div>}
      {data && !data.rows.length && <p className="mt-4 text-sm text-slate-500">No staff activity in this period yet.</p>}
      {data?.rows?.length > 0 && (
        <div className="mt-3 overflow-x-auto"><table className="w-full text-sm"><thead><tr><th className={th}>Person</th><th className={th}>Reviewed</th><th className={th}>Approved / rejected</th><th className={th}>Average decision time</th><th className={th}>Warnings given</th><th className={th}>Tickets claimed</th><th className={th}>Recruited (joined)</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{data.rows.map((r: any) => (
            <tr key={r.id}><td className="px-2 py-2"><span className="flex items-center gap-2">{r.avatar && <img src={r.avatar} className="h-6 w-6 rounded-full" alt="" />}<span className="text-slate-900">{r.name}</span></span></td>
              <td className="px-2 py-2">{r.reviewed}</td><td className="px-2 py-2">{r.approved} / {r.rejected}</td><td className="px-2 py-2">{r.avgHours == null ? '—' : r.avgHours < 1 ? `${Math.round(r.avgHours * 60)} min` : `${r.avgHours} h`}</td><td className="px-2 py-2">{r.warnings}</td><td className="px-2 py-2">{r.tickets}</td><td className="px-2 py-2">{r.recruited} ({r.joined})</td></tr>
          ))}</tbody></table></div>
      )}
    </section>
  );
}
