import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, TrendingUp, TrendingDown, Scale, FileText, FileSpreadsheet } from 'lucide-react';
import clsx from 'clsx';
import { safeFormat } from '../lib/formatDate';
import { PaginationBar, paginate } from './PaginationBar';
import { CashierHistoryModal } from './CashierHistoryModal';
import { exportVariancesPdf, exportVariancesXlsx, VarianceExportOptions } from '../lib/varianceExport';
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

type DayRow = { id: string; cashierId: string; cashierName: string; date: string; branchId: string; status: string; tills: string; expected: number; actual: number; variance: number };
type Result = 'ALL' | 'SHORT' | 'OVER' | 'BALANCED';

const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = (n: number) => (n > 0 ? '+' : '') + money(n);
// Tiny float noise from the till maths should not show up as a shortage.
const isZero = (n: number) => Math.abs(n) < 0.005;

/**
 * Read-only daily till variances.
 * scope "self": a till operator's own tills only. The server already reduces each cash-up to this
 *   cashier's tills, and the cashierId filter below keeps it that way regardless.
 * scope "branch": one row per cashier per cash-up for whatever reconciliations are passed in
 *   (the Supervisor dashboard passes only its own branch), with a cashier filter.
 * scope "all": same as "branch" plus a branch filter, for roles that see every branch (Auditor).
 */
export function MyDailyVariances({ reconciliations, branches, userId, scope = 'self' }: { reconciliations: any[]; branches: any[]; userId?: string; scope?: 'self' | 'branch' | 'all' }) {
  const isBranch = scope !== 'self';
  const isAll = scope === 'all';
  const [cashierFilter, setCashierFilter] = useState('ALL');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [period, setPeriod] = useState<Period>('MONTH');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [result, setResult] = useState<Result>('ALL');
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const [historyFor, setHistoryFor] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => { setPage(1); }, [period, from, to, result, pageSize, cashierFilter, branchFilter]);

  const days: DayRow[] = useMemo(() => (reconciliations || [])
    .flatMap((r: any): DayRow[] => {
      if (!isBranch && !userId) return [];
      const tills = (Array.isArray(r.tillVariances) ? r.tillVariances : []).filter((tv: any) => tv && tv.cashierId);
      // Group a cash-up's tills by cashier, so someone who ran two tills gets one combined row for the day.
      const byCashier = new Map<string, any[]>();
      for (const tv of tills) {
        if (!isBranch && tv.cashierId !== userId) continue;
        byCashier.set(tv.cashierId, [...(byCashier.get(tv.cashierId) || []), tv]);
      }
      return [...byCashier.entries()].map(([cashierId, own]): DayRow => ({
        id: `${r.id}:${cashierId}`,
        cashierId,
        cashierName: own.find((tv: any) => tv.cashierName && tv.cashierName !== 'Unknown')?.cashierName || 'Unknown cashier',
        date: String(r.date || '').substring(0, 10),
        branchId: r.branchId,
        status: r.status,
        tills: own.map((tv: any) => tv.tillName).filter(Boolean).join(', '),
        expected: own.reduce((a: number, tv: any) => a + (Number(tv.expected) || 0), 0),
        actual: own.reduce((a: number, tv: any) => a + (Number(tv.actual) || 0), 0),
        variance: own.reduce((a: number, tv: any) => a + (Number(tv.variance) || 0), 0),
      }));
    })
    .sort((a, b) => b.date.localeCompare(a.date) || a.cashierName.localeCompare(b.cashierName)), [reconciliations, userId, isBranch]);

  // Cashier list follows the branch filter, so picking a branch narrows the cashiers to that branch.
  const cashierOptions = useMemo(() => {
    const m = new Map<string, string>();
    days.forEach(d => { if ((branchFilter === 'ALL' || d.branchId === branchFilter) && !m.has(d.cashierId)) m.set(d.cashierId, d.cashierName); });
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [days, branchFilter]);
  const branchOptions = useMemo(() => {
    const ids = new Set(days.map(d => d.branchId));
    return (branches || []).filter((b: any) => ids.has(b.id)).sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)));
  }, [days, branches]);

  const range = getPeriodRange(period, from, to);
  const inPeriod = days.filter(d => inRange(d.date, range) && (cashierFilter === 'ALL' || d.cashierId === cashierFilter) && (branchFilter === 'ALL' || d.branchId === branchFilter));
  const filtered = inPeriod.filter(d =>
    result === 'ALL' ? true : result === 'SHORT' ? d.variance < 0 && !isZero(d.variance) : result === 'OVER' ? d.variance > 0 && !isZero(d.variance) : isZero(d.variance)
  );
  const view = paginate<DayRow>(filtered, page, pageSize);

  const overs = inPeriod.reduce((a, d) => a + (d.variance > 0 ? d.variance : 0), 0);
  const unders = inPeriod.reduce((a, d) => a + (d.variance < 0 ? d.variance : 0), 0);
  const net = overs + unders;
  const shortDays = inPeriod.filter(d => d.variance < 0 && !isZero(d.variance)).length;
  const branchLabel = (id: string) => (branches || []).find((b: any) => b.id === id)?.name || 'Unknown branch';
  const filtersActive = period !== 'MONTH' || result !== 'ALL' || cashierFilter !== 'ALL' || branchFilter !== 'ALL';
  const cols = isBranch ? 7 : 6;

  // Exports cover every row matching the filters (all pages), in the same newest-first order as the table.
  const exportOptions = (): VarianceExportOptions => {
    const parts = [
      period === 'CUSTOM' ? `Period: ${from || 'start'} to ${to || 'today'}` : `Period: ${PERIOD_OPTIONS.find(o => o.value === period)?.label}`,
      ...(isAll ? [`Branch: ${branchFilter === 'ALL' ? 'All branches' : branchLabel(branchFilter)}`] : []),
      ...(isBranch ? [`Cashier: ${cashierFilter === 'ALL' ? 'All cashiers' : cashierOptions.find(([id]) => id === cashierFilter)?.[1] || cashierFilter}`] : []),
      `Result: ${result === 'ALL' ? 'All' : result === 'SHORT' ? 'Short' : result === 'OVER' ? 'Over' : 'Balanced'}`,
    ];
    return {
      title: isBranch ? 'Daily Variances' : `Daily Variances - ${days[0]?.cashierName || ''}`,
      filters: parts.join('  |  '),
      includeCashier: isBranch,
      rows: filtered.map(d => ({
        date: d.date,
        cashier: d.cashierName,
        branch: branchLabel(d.branchId),
        tills: d.tills,
        expected: d.expected,
        counted: d.actual,
        variance: isZero(d.variance) ? 0 : d.variance,
        status: STATUS_LABELS[d.status] || d.status,
      })),
    };
  };
  const runExport = (exporter: (o: VarianceExportOptions) => void) => {
    try {
      exporter(exportOptions());
    } catch (e) {
      console.error(e);
      alert('The export could not be created. Please try again.');
    }
  };
  const exportBtnCls = 'inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 border border-[#1e345e] rounded-lg text-slate-300 hover:text-white hover:bg-[#112240] transition-colors disabled:opacity-40 disabled:cursor-not-allowed';

  const card = (label: string, value: string, tone: string, Icon: any, sub?: string) => (
    <div className="bg-[#112240] border border-[#1e345e] rounded-lg p-3">
      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500"><Icon className="w-3.5 h-3.5" />{label}</div>
      <div className={clsx('mt-1 font-mono font-bold text-lg', tone)}>{value}</div>
      {sub && <div className="text-[11px] text-slate-500">{sub}</div>}
    </div>
  );

  return (
    <div className={clsx('bg-[#0a192f] border border-[#1e345e] rounded-xl shadow-xl overflow-hidden', !isBranch && 'max-w-4xl mx-auto')}>
      <div className="p-4 border-b border-[#1e345e] bg-[#061121] flex items-center justify-between gap-3 flex-wrap">
        <h2 className="text-lg font-bold text-white flex items-center gap-2">
          <CalendarDays className="w-5 h-5 text-emerald-400" /> {isBranch ? 'Daily variances' : 'My daily variances'}
        </h2>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-slate-500 mr-1">Read-only · USD</span>
          <button type="button" onClick={() => runExport(exportVariancesPdf)} disabled={filtered.length === 0} className={exportBtnCls} title="Download the filtered list as a PDF">
            <FileText className="w-3.5 h-3.5 text-rose-400" /> PDF
          </button>
          <button type="button" onClick={() => runExport(exportVariancesXlsx)} disabled={filtered.length === 0} className={exportBtnCls} title="Download the filtered list as an Excel file">
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" /> Excel
          </button>
        </div>
      </div>
      <p className="px-4 pt-3 text-xs text-slate-400">{isAll ? "Each till operator's result for every cash-up, across all branches." : isBranch ? "Each till operator's result for every cash-up in your branch." : 'Your own till results for each day your Supervisor cashed up.'} Overs are positive, shortages are negative.</p>

      <div className="px-4 py-3 grid grid-cols-2 sm:grid-cols-4 gap-3">
        {card(isBranch ? 'Cashier shifts' : 'Days worked', String(inPeriod.length), 'text-white', CalendarDays, shortDays ? `${shortDays} short` : (isBranch ? 'No short shifts' : 'No short days'))}
        {card('Total overs', signed(overs), 'text-emerald-400', TrendingUp)}
        {card('Total shortages', signed(unders), 'text-rose-400', TrendingDown)}
        {card('Net', signed(net), isZero(net) ? 'text-blue-400' : net > 0 ? 'text-emerald-400' : 'text-rose-400', Scale)}
      </div>

      <div className="px-4 pb-3 flex flex-wrap items-end gap-3">
        {isAll && (
          <div>
            <label className={labelCls}>Branch</label>
            <select value={branchFilter} onChange={e => { setBranchFilter(e.target.value); setCashierFilter('ALL'); }} className={selectCls}>
              <option value="ALL">All branches</option>
              {branchOptions.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
        )}
        {isBranch && (
          <div>
            <label className={labelCls}>Cashier</label>
            <select value={cashierFilter} onChange={e => setCashierFilter(e.target.value)} className={selectCls}>
              <option value="ALL">All cashiers</option>
              {cashierOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </div>
        )}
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
          <button onClick={() => { setPeriod('MONTH'); setFrom(''); setTo(''); setResult('ALL'); setCashierFilter('ALL'); setBranchFilter('ALL'); }} className="text-xs text-slate-400 hover:text-white px-3 py-2 border border-[#1e345e] rounded-lg transition-colors">Reset filters</button>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-[#061121] text-slate-400 text-xs uppercase tracking-wider">
            <tr>
              <th className="px-4 py-3 font-medium">Date</th>
              {isBranch && <th className="px-4 py-3 font-medium">Cashier</th>}
              <th className="px-4 py-3 font-medium">Branch / Till</th>
              <th className="px-4 py-3 font-medium text-right">Expected</th>
              <th className="px-4 py-3 font-medium text-right">Counted</th>
              <th className="px-4 py-3 font-medium text-right">Variance</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1e345e]">
            {days.length === 0 && (
              <tr><td colSpan={cols} className="px-4 py-8 text-center text-slate-500">{isBranch ? 'No cash-ups with till results yet.' : 'No cash-ups with your tills yet.'}</td></tr>
            )}
            {days.length > 0 && filtered.length === 0 && (
              <tr><td colSpan={cols} className="px-4 py-8 text-center text-slate-500">{isBranch ? 'No shifts match the filters.' : 'No days match the filters.'}</td></tr>
            )}
            {view.pageItems.map(d => (
              <tr key={d.id} className="hover:bg-[#112240]/50">
                <td className="px-4 py-3 text-white font-medium whitespace-nowrap">{safeFormat(d.date || new Date(), 'EEE, MMM d, yyyy')}</td>
                {isBranch && (
                  <td className="px-4 py-3">
                    <button type="button" onClick={() => setHistoryFor({ id: d.cashierId, name: d.cashierName })} className="text-left text-blue-400 hover:text-blue-300 underline underline-offset-2 decoration-blue-400/40" title={`View all variances for ${d.cashierName}`}>
                      {d.cashierName}
                    </button>
                  </td>
                )}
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

      {historyFor && (
        <CashierHistoryModal
          cashierId={historyFor.id}
          cashierName={historyFor.name}
          reconciliations={reconciliations as any}
          branches={branches as any}
          onClose={() => setHistoryFor(null)}
        />
      )}
    </div>
  );
}
