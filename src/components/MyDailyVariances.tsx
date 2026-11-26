import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, TrendingUp, TrendingDown, Scale } from 'lucide-react';
import clsx from 'clsx';
import { safeFormat } from '../lib/formatDate';
import { PaginationBar, paginate } from './PaginationBar';
import { Period, PERIOD_OPTIONS, getPeriodRange, inRange } from '../lib/period';

const selectCls = 'bg-[#112240] border border-[#1e345e] rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-emerald-500';
const labelCls = 'block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1';

const STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pending review',
  APPROVED: 'Approved',
  FLAGGED: 'Flagged',
  AMENDMENT_REQUESTED: 'Being amended',
  AMENDMENT_PENDING_HEAD_ACCOUNTANT: 'Being amended',
  AMENDMENT_PENDING_DIRECTOR: 'Being amended',
  AMENDMENT_APPROVED: 'Amended',
};

type DayRow = { id: string; date: string; branchId: string; status: string; tills: string; expected: number; actual: number; variance: number };
type Result = 'ALL' | 'SHORT' | 'OVER' | 'BALANCED';

const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = (n: number) => (n > 0 ? '+' : '') + money(n);
// Tiny float noise from the till maths should not show up as a shortage.
const isZero = (n: number) => Math.abs(n) < 0.005;

/**
 * Read-only list of a till operator's own variance per day. The server already reduces each
 * cash-up to this cashier's tills, and the cashierId filter below keeps it that way regardless.
 */
export function MyDailyVariances({ reconciliations, branches, userId }: { reconciliations: any[]; branches: any[]; userId?: string }) {
  const [period, setPeriod] = useState<Period>('MONTH');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [result, setResult] = useState<Result>('ALL');
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [period, from, to, result, pageSize]);

  const days: DayRow[] = useMemo(() => (reconciliations || [])
    .map((r: any): DayRow | null => {
      const own = (Array.isArray(r.tillVariances) ? r.tillVariances : []).filter((tv: any) => tv && tv.cashierId === userId);
      if (!userId || own.length === 0) return null;
      return {
        id: r.id,
        date: String(r.date || '').substring(0, 10),
        branchId: r.branchId,
        status: r.status,
        tills: own.map((tv: any) => tv.tillName).filter(Boolean).join(', '),
        expected: own.reduce((a: number, tv: any) => a + (Number(tv.expected) || 0), 0),
        actual: own.reduce((a: number, tv: any) => a + (Number(tv.actual) || 0), 0),
        variance: own.reduce((a: number, tv: any) => a + (Number(tv.variance) || 0), 0),
      };
    })
    .filter((d): d is DayRow => d !== null)
    .sort((a, b) => b.date.localeCompare(a.date)), [reconciliations, userId]);

  const range = getPeriodRange(period, from, to);
  const inPeriod = days.filter(d => inRange(d.date, range));
  const filtered = inPeriod.filter(d =>
    result === 'ALL' ? true : result === 'SHORT' ? d.variance < 0 && !isZero(d.variance) : result === 'OVER' ? d.variance > 0 && !isZero(d.variance) : isZero(d.variance)
  );
  const view = paginate<DayRow>(filtered, page, pageSize);

  const overs = inPeriod.reduce((a, d) => a + (d.variance > 0 ? d.variance : 0), 0);
  const unders = inPeriod.reduce((a, d) => a + (d.variance < 0 ? d.variance : 0), 0);
  const net = overs + unders;
  const shortDays = inPeriod.filter(d => d.variance < 0 && !isZero(d.variance)).length;
  const branchLabel = (id: string) => (branches || []).find((b: any) => b.id === id)?.name || 'Unknown branch';
  const filtersActive = period !== 'MONTH' || result !== 'ALL';

  const card = (label: string, value: string, tone: string, Icon: any, sub?: string) => (
    <div className="bg-[#112240] border border-[#1e345e] rounded-lg p-3">
      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500"><Icon className="w-3.5 h-3.5" />{label}</div>
      <div className={clsx('mt-1 font-mono font-bold text-lg', tone)}>{value}</div>
      {sub && <div className="text-[11px] text-slate-500">{sub}</div>}
    </div>
  );

  return (
    <div className="bg-[#0a192f] border border-[#1e345e] rounded-xl shadow-xl overflow-hidden max-w-4xl mx-auto">
      <div className="p-4 border-b border-[#1e345e] bg-[#061121] flex items-center justify-between gap-3 flex-wrap">
        <h2 className="text-lg font-bold text-white flex items-center gap-2">
          <CalendarDays className="w-5 h-5 text-emerald-400" /> My daily variances
        </h2>
        <span className="text-xs text-slate-500">Read-only · USD</span>
      </div>
      <p className="px-4 pt-3 text-xs text-slate-400">Your own till results for each day your Supervisor cashed up. Overs are positive, shortages are negative.</p>

      <div className="px-4 py-3 grid grid-cols-2 sm:grid-cols-4 gap-3">
        {card('Days worked', String(inPeriod.length), 'text-white', CalendarDays, shortDays ? `${shortDays} short` : 'No short days')}
        {card('Total overs', signed(overs), 'text-emerald-400', TrendingUp)}
        {card('Total shortages', signed(unders), 'text-rose-400', TrendingDown)}
        {card('Net', signed(net), isZero(net) ? 'text-blue-400' : net > 0 ? 'text-emerald-400' : 'text-rose-400', Scale)}
      </div>

      <div className="px-4 pb-3 flex flex-wrap items-end gap-3">
        <div>
          <label className={labelCls}>Period</label>
          <select value={period} onChange={e => setPeriod(e.target.value as Period)} className={selectCls}>
            {PERIOD_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        {period === 'CUSTOM' && (
          <>
            <div><label className={labelCls}>From</label><input type="date" value={from} onChange={e => setFrom(e.target.value)} className={selectCls} /></div>
            <div><label className={labelCls}>To</label><input type="date" value={to} onChange={e => setTo(e.target.value)} className={selectCls} /></div>
          </>
        )}
        <div>
          <label className={labelCls}>Result</label>
          <select value={result} onChange={e => setResult(e.target.value as Result)} className={selectCls}>
            <option value="ALL">All days</option>
            <option value="SHORT">Short</option>
            <option value="OVER">Over</option>
            <option value="BALANCED">Balanced</option>
          </select>
        </div>
        <div>
          <label className={labelCls}>Rows</label>
          <select value={pageSize} onChange={e => setPageSize(Number(e.target.value))} className={selectCls}>
            {[10, 25, 50].map(n => <option key={n} value={n}>{n} per page</option>)}
          </select>
        </div>
        {filtersActive && (
          <button onClick={() => { setPeriod('MONTH'); setFrom(''); setTo(''); setResult('ALL'); }} className="text-xs text-slate-400 hover:text-white px-3 py-2 border border-[#1e345e] rounded-lg transition-colors">Reset filters</button>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-[#061121] text-slate-400 text-xs uppercase tracking-wider">
            <tr>
              <th className="px-4 py-3 font-medium">Date</th>
              <th className="px-4 py-3 font-medium">Branch / Till</th>
              <th className="px-4 py-3 font-medium text-right">Expected</th>
              <th className="px-4 py-3 font-medium text-right">Counted</th>
              <th className="px-4 py-3 font-medium text-right">Variance</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1e345e]">
            {days.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">No cash-ups with your tills yet.</td></tr>
            )}
            {days.length > 0 && filtered.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">No days match the filters.</td></tr>
            )}
            {view.pageItems.map(d => (
              <tr key={d.id} className="hover:bg-[#112240]/50">
                <td className="px-4 py-3 text-white font-medium whitespace-nowrap">{safeFormat(d.date || new Date(), 'EEE, MMM d, yyyy')}</td>
                <td className="px-4 py-3 text-slate-300">
                  <div>{branchLabel(d.branchId)}</div>
                  {d.tills && <div className="text-xs text-slate-500">{d.tills}</div>}
                </td>
                <td className="px-4 py-3 text-right font-mono text-slate-300">{money(d.expected)}</td>
                <td className="px-4 py-3 text-right font-mono text-slate-300">{money(d.actual)}</td>
                <td className={clsx('px-4 py-3 text-right font-mono font-bold', isZero(d.variance) ? 'text-blue-400' : d.variance > 0 ? 'text-emerald-400' : 'text-rose-400')}>
                  {isZero(d.variance) ? '0.00' : signed(d.variance)}
                </td>
                <td className="px-4 py-3 text-xs text-slate-400 whitespace-nowrap">{STATUS_LABELS[d.status] || d.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="px-4 py-3">
        <PaginationBar page={view.currentPage} totalPages={view.totalPages} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} />
      </div>
    </div>
  );
}
