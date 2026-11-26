import React, { useMemo } from 'react';
import { DailyReconciliation } from '../lib/types';
import { Users, Search, ArrowUp, ArrowDown, ArrowUpDown } from 'lucide-react';
import { CashierHistoryModal } from './CashierHistoryModal';
import { Branch } from '../lib/types';
import { useState } from 'react';
import clsx from 'clsx';
import { PaginationBar, paginate } from './PaginationBar';
import { Period, PERIOD_OPTIONS, getPeriodRange, inRange } from '../lib/period';

type SortKey = 'UNDERS' | 'OVERS' | 'SHIFTS' | 'NAME';
type SortDir = 'asc' | 'desc';

// Dropdown presets; the Total Overs / Total Unders headers can also be clicked to sort and toggle direction.
const SORT_PRESETS: { value: string; label: string }[] = [
  { value: 'UNDERS:desc', label: 'Sort: Biggest shortage' },
  { value: 'UNDERS:asc', label: 'Sort: Smallest shortage' },
  { value: 'OVERS:desc', label: 'Sort: Biggest overs' },
  { value: 'OVERS:asc', label: 'Sort: Smallest overs' },
  { value: 'SHIFTS:desc', label: 'Sort: Most shifts' },
  { value: 'NAME:asc', label: 'Sort: Name A-Z' },
];

export function CashierPerformance({ reconciliations, branches }: { reconciliations: DailyReconciliation[], branches: Branch[] }) {
  const [selectedCashier, setSelectedCashier] = useState<{id: string, name: string} | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [resultFilter, setResultFilter] = useState<'ALL' | 'SHORT' | 'OVER' | 'BALANCED'>('ALL');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [period, setPeriod] = useState<Period>('ALL');
  const [periodFrom, setPeriodFrom] = useState('');
  const [periodTo, setPeriodTo] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('UNDERS');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);

  const range = getPeriodRange(period, periodFrom, periodTo);

  const cashierStats = useMemo(() => {
    const stats: Record<string, { id: string, name: string, branchName: string, sales: number, cash: number, variance: number, totalOvers: number, totalUnders: number, counts: number }> = {};

    reconciliations.forEach(r => {
      if (!inRange(String(r.date || '').substring(0, 10), range)) return;
      if (r.tillVariances && Array.isArray(r.tillVariances)) {
        r.tillVariances.forEach(tv => {
          if (!tv.cashierId) return;
          const b = (branches || []).find(b => b.id === r.branchId);
          const bName = b ? b.name : 'Unknown';
          if (!stats[tv.cashierId]) {
            stats[tv.cashierId] = { id: tv.cashierId, name: tv.cashierName || 'Unknown', branchName: bName, sales: 0, cash: 0, variance: 0, totalOvers: 0, totalUnders: 0, counts: 0 };
          }
          stats[tv.cashierId].sales += (tv.expected || 0);
          stats[tv.cashierId].cash += (tv.actual || 0);
          const v = tv.variance || 0;
          stats[tv.cashierId].variance += v;
          if (v > 0) stats[tv.cashierId].totalOvers += v;
          if (v < 0) stats[tv.cashierId].totalUnders += v;
          stats[tv.cashierId].counts += 1;
        });
      }
    });

    return Object.values(stats);
  }, [reconciliations, branches, range.from, range.to]);

  // Hide the table only when there is no till data at all, not when the chosen period happens to be empty.
  const hasAnyTillData = useMemo(
    () => reconciliations.some(r => Array.isArray(r.tillVariances) && r.tillVariances.some(tv => tv && tv.cashierId)),
    [reconciliations]
  );
  if (!hasAnyTillData) return null;

  const setSort = (key: SortKey, dir: SortDir) => { setSortKey(key); setSortDir(dir); setPage(1); };
  // Clicking a header sorts by it (largest first); clicking it again flips the direction.
  const toggleSort = (key: SortKey) => setSort(key, sortKey === key && sortDir === 'desc' ? 'asc' : 'desc');

  const visible = cashierStats
    .filter(c => c.name.toLowerCase().includes(searchTerm.toLowerCase()))
    .filter(c => branchFilter === 'ALL' || c.branchName === branchFilter)
    .filter(c => resultFilter === 'ALL' || (resultFilter === 'SHORT' ? c.totalUnders < 0 : resultFilter === 'OVER' ? c.totalOvers > 0 : c.totalUnders === 0 && c.totalOvers === 0));
  // Unders are stored as negative numbers, so they are compared by size (a -50 shortage is "bigger" than -10).
  const sortValue = (c: typeof cashierStats[number]) =>
    sortKey === 'UNDERS' ? -c.totalUnders : sortKey === 'OVERS' ? c.totalOvers : c.counts;
  const sorted = [...visible].sort((a, b) => {
    if (sortKey === 'NAME') return sortDir === 'asc' ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name);
    const diff = sortDir === 'desc' ? sortValue(b) - sortValue(a) : sortValue(a) - sortValue(b);
    return diff !== 0 ? diff : a.name.localeCompare(b.name);
  });
  const branchNames = Array.from(new Set<string>(cashierStats.map(c => c.branchName))).sort();
  const view = paginate<typeof cashierStats[number]>(sorted, page, pageSize);
  const selCls = 'bg-[#112240] border border-[#1e345e] rounded-lg py-1.5 px-3 text-white text-sm focus:outline-none focus:border-blue-500';
  const presetValue = SORT_PRESETS.some(p => p.value === `${sortKey}:${sortDir}`) ? `${sortKey}:${sortDir}` : 'CUSTOM';

  const SortHeader = ({ label, sortFor, className }: { label: string; sortFor: SortKey; className: string }) => {
    const active = sortKey === sortFor;
    const Icon = !active ? ArrowUpDown : sortDir === 'desc' ? ArrowDown : ArrowUp;
    return (
      <th className={clsx('px-6 py-4 font-medium text-right', className)} aria-sort={active ? (sortDir === 'desc' ? 'descending' : 'ascending') : 'none'}>
        <button
          type="button"
          onClick={() => toggleSort(sortFor)}
          className="inline-flex items-center gap-1.5 hover:text-white transition-colors"
          title={active ? `Sorted ${sortDir === 'desc' ? 'largest' : 'smallest'} first. Click to reverse.` : 'Click to sort'}
        >
          {label}
          <Icon className={clsx('w-3.5 h-3.5', active ? 'opacity-100' : 'opacity-50')} />
        </button>
      </th>
    );
  };

  return (
    <div className="bg-[#0a192f] border border-[#1e345e] rounded-xl shadow-xl overflow-hidden mt-6">
      <div className="p-4 sm:p-6 border-b border-[#1e345e] bg-[#061121] flex flex-wrap gap-3 justify-between items-center">
        <h2 className="text-lg font-bold text-white flex items-center gap-2">
          <Users className="w-5 h-5 text-indigo-400" /> Cashier Performance (Shortages per Till Operator)
        </h2>
        <div className="flex flex-wrap items-center gap-2">
        <select value={period} onChange={e => { setPeriod(e.target.value as Period); setPage(1); }} className={selCls} aria-label="Period">
          {PERIOD_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        {period === 'CUSTOM' && (
          <>
            <input type="date" value={periodFrom} onChange={e => { setPeriodFrom(e.target.value); setPage(1); }} className={selCls} aria-label="From date" style={{ colorScheme: 'dark' }} />
            <input type="date" value={periodTo} onChange={e => { setPeriodTo(e.target.value); setPage(1); }} className={selCls} aria-label="To date" style={{ colorScheme: 'dark' }} />
          </>
        )}
        <select value={branchFilter} onChange={e => { setBranchFilter(e.target.value); setPage(1); }} className={selCls}>
          <option value="ALL">All Branches</option>
          {branchNames.map(n => <option key={n} value={n}>{n}</option>)}
        </select>
        <select
          value={presetValue}
          onChange={e => { const [k, d] = e.target.value.split(':'); setSort(k as SortKey, d as SortDir); }}
          className={selCls}
        >
          {SORT_PRESETS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
          {presetValue === 'CUSTOM' && <option value="CUSTOM">Sort: Custom</option>}
        </select>
        <select value={resultFilter} onChange={e => { setResultFilter(e.target.value as any); setPage(1); }} className={selCls}>
          <option value="ALL">All Results</option>
          <option value="SHORT">With Shortages</option>
          <option value="OVER">With Overs</option>
          <option value="BALANCED">Fully Balanced</option>
        </select>
        <select value={pageSize} onChange={e => { setPageSize(Number(e.target.value)); setPage(1); }} className={selCls}>
          {[5, 10, 25, 50].map(n => <option key={n} value={n}>{n} / page</option>)}
        </select>
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
          <input
            type="text"
            placeholder="Search operator..."
            value={searchTerm}
            onChange={e => { setSearchTerm(e.target.value); setPage(1); }}
            className="bg-[#112240] border border-[#1e345e] rounded-lg py-1.5 pl-9 pr-4 text-white text-sm focus:outline-none focus:border-blue-500 w-48 sm:w-64"
          />
        </div>
        </div>
      </div>
      <div className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm whitespace-nowrap">
            <thead className="bg-[#112240] text-slate-400 border-b border-[#1e345e]">
              <tr>
                <th className="px-6 py-4 font-medium">Cashier Name</th>
                <th className="px-6 py-4 font-medium">Branch</th>
                <th className="px-6 py-4 font-medium text-right">Shifts/Tills Manned</th>
                <th className="px-6 py-4 font-medium text-right">Total Expected Sales (USD)</th>
                <th className="px-6 py-4 font-medium text-right">Total Actual Cash (USD)</th>
                <SortHeader label="Total Overs (USD)" sortFor="OVERS" className="text-emerald-400" />
                <SortHeader label="Total Unders (USD)" sortFor="UNDERS" className="text-rose-400" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e345e]">
              {view.pageItems.map((c) => (
                <tr key={c.id} className="hover:bg-[#1e345e] transition-colors cursor-pointer" onClick={() => setSelectedCashier({ id: c.id, name: c.name })}>

                  <td className="px-6 py-4 font-bold text-white">{c.name}</td>
                  <td className="px-6 py-4 text-slate-300">{c.branchName}</td>
                  <td className="px-6 py-4 text-right text-slate-400">{c.counts}</td>
                  <td className="px-6 py-4 text-right font-mono text-slate-300">${c.sales.toFixed(2)}</td>
                  <td className="px-6 py-4 text-right font-mono text-slate-300">${c.cash.toFixed(2)}</td>
                  <td className="px-6 py-4 text-right font-mono font-bold text-emerald-400">
                    {c.totalOvers > 0 ? "+" : ""}{c.totalOvers.toFixed(2)}
                  </td>
                  <td className="px-6 py-4 text-right font-mono font-bold text-rose-400">
                    {c.totalUnders < 0 ? c.totalUnders.toFixed(2) : "0.00"}
                  </td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr><td colSpan={7} className="px-6 py-8 text-center text-slate-500">{cashierStats.length === 0 ? 'No till activity in this period.' : 'No operators match the filters.'}</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 sm:px-6 pb-4">
          <PaginationBar page={view.currentPage} totalPages={view.totalPages} totalItems={visible.length} pageSize={pageSize} onPageChange={setPage} />
        </div>
      </div>
      {selectedCashier && (
        <CashierHistoryModal
          cashierId={selectedCashier.id}
          cashierName={selectedCashier.name}
          reconciliations={reconciliations}
          branches={branches}
          onClose={() => setSelectedCashier(null)}
        />
      )}
    </div>
  );
}
