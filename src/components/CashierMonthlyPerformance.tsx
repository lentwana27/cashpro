import { safeFormat } from '../lib/formatDate';
import React, { useMemo, useState } from 'react';
import { DailyReconciliation } from '../lib/types';
import { CalendarRange, Search, ArrowUp, ArrowDown, ArrowUpDown } from 'lucide-react';
import { CashierHistoryModal } from './CashierHistoryModal';
import { Branch } from '../lib/types';
import clsx from 'clsx';
import { PaginationBar, paginate } from './PaginationBar';
import { format, parseISO } from 'date-fns';

type SortKey = 'NAME' | 'BRANCH' | 'OVER_USD' | 'UNDER_USD' | 'OVER_ZAR' | 'UNDER_ZAR';
type SortDir = 'asc' | 'desc';

// Dropdown presets; every column heading can also be clicked to sort and toggle direction.
const SORT_PRESETS: { value: string; label: string }[] = [
  { value: 'UNDER_USD:desc', label: 'Sort: Biggest shortage' },
  { value: 'UNDER_USD:asc', label: 'Sort: Smallest shortage' },
  { value: 'OVER_USD:desc', label: 'Sort: Biggest overs' },
  { value: 'OVER_USD:asc', label: 'Sort: Smallest overs' },
  { value: 'NAME:asc', label: 'Sort: Name A-Z' },
  { value: 'BRANCH:asc', label: 'Sort: Branch A-Z' },
];

export function CashierMonthlyPerformance({ reconciliations, branches }: { reconciliations: DailyReconciliation[], branches: Branch[] }) {
  const [selectedCashier, setSelectedCashier] = useState<{id: string, name: string} | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedMonth, setSelectedMonth] = useState<string>(safeFormat(new Date(), 'yyyy-MM'));
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [resultFilter, setResultFilter] = useState<'ALL' | 'SHORT' | 'OVER' | 'BALANCED'>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('UNDER_USD');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  React.useEffect(() => { setPage(1); }, [searchTerm, selectedMonth, branchFilter, resultFilter, pageSize, sortKey, sortDir]);

  const monthlyStats = useMemo(() => {
    const stats: Record<string, { id: string, name: string, branchName: string, overUSD: number, underUSD: number, overZAR: number, underZAR: number }> = {};
    
    reconciliations.forEach(r => {
      const rMonth = r.date.substring(0, 7); // yyyy-MM
      if (rMonth !== selectedMonth) return;

      if (r.tillVariances && Array.isArray(r.tillVariances)) {
        r.tillVariances.forEach(tv => {
          if (!tv.cashierId) return;
          const b = (branches || []).find(b => b.id === r.branchId);
          const bName = b ? b.name : 'Unknown';
          if (!stats[tv.cashierId]) {
            stats[tv.cashierId] = { id: tv.cashierId, name: tv.cashierName || 'Unknown', branchName: bName, overUSD: 0, underUSD: 0, overZAR: 0, underZAR: 0 };
          }
          
          const v = tv.variance || 0;
          if (v > 0) stats[tv.cashierId].overUSD += v;
          if (v < 0) stats[tv.cashierId].underUSD += v;

          // If we had ZAR variance separately, we could compute it here. For now, estimate or zero it.
          // Since it wasn't captured independently per till in earlier steps, we just set ZAR to 0 or derive from exchange rate.
          // Let's assume ZAR is 0 for now as it's not present in tillVariances.
        });
      }
    });
    
    return Object.values(stats).sort((a, b) => a.underUSD - b.underUSD);
  }, [reconciliations, selectedMonth]);

  const availableMonths = useMemo(() => {
    const m = new Set<string>();
    reconciliations.forEach(r => m.add(r.date.substring(0, 7)));
    return Array.from(m).sort((a, b) => b.localeCompare(a));
  }, [reconciliations]);

  const branchNames = Array.from(new Set<string>(monthlyStats.map(c => c.branchName))).sort();
  const visible = monthlyStats
    .filter(c => c.name.toLowerCase().includes(searchTerm.toLowerCase()))
    .filter(c => branchFilter === 'ALL' || c.branchName === branchFilter)
    .filter(c => resultFilter === 'ALL' || (resultFilter === 'SHORT' ? c.underUSD < 0 : resultFilter === 'OVER' ? c.overUSD > 0 : c.underUSD === 0 && c.overUSD === 0));
  type Row = typeof monthlyStats[number];
  // Unders are negative numbers, so they are compared by size (a -50 shortage is "bigger" than -10).
  const numericValue = (c: Row) =>
    sortKey === 'OVER_USD' ? c.overUSD : sortKey === 'UNDER_USD' ? -c.underUSD : sortKey === 'OVER_ZAR' ? c.overZAR : -c.underZAR;
  const sorted = [...visible].sort((a, b) => {
    if (sortKey === 'NAME' || sortKey === 'BRANCH') {
      const av = sortKey === 'NAME' ? a.name : a.branchName;
      const bv = sortKey === 'NAME' ? b.name : b.branchName;
      const cmp = sortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
      return cmp !== 0 ? cmp : a.name.localeCompare(b.name);
    }
    const diff = sortDir === 'desc' ? numericValue(b) - numericValue(a) : numericValue(a) - numericValue(b);
    return diff !== 0 ? diff : a.name.localeCompare(b.name);
  });
  const view = paginate<Row>(sorted, page, pageSize);
  const presetValue = SORT_PRESETS.some(p => p.value === `${sortKey}:${sortDir}`) ? `${sortKey}:${sortDir}` : 'CUSTOM';

  // Text columns start A-Z, number columns start largest first; clicking the same heading again reverses it.
  const toggleSort = (key: SortKey) => {
    const firstDir: SortDir = key === 'NAME' || key === 'BRANCH' ? 'asc' : 'desc';
    if (sortKey === key) setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir(firstDir); }
  };
  const sortButton = (label: string, key: SortKey, rightAligned: boolean) => {
    const active = sortKey === key;
    const Icon = !active ? ArrowUpDown : sortDir === 'desc' ? ArrowDown : ArrowUp;
    return (
      <button
        type="button"
        onClick={() => toggleSort(key)}
        className={clsx('inline-flex items-center gap-1.5 hover:text-white transition-colors', rightAligned && 'flex-row-reverse')}
        title={active ? 'Click to reverse the order' : 'Click to sort'}
      >
        <Icon className={clsx('w-3.5 h-3.5', active ? 'opacity-100' : 'opacity-50')} />
        {label}
      </button>
    );
  };
  const ariaSort = (key: SortKey) => sortKey === key ? (sortDir === 'desc' ? 'descending' : 'ascending') : 'none';

  return (
    <div className="bg-[#0a192f] border border-[#1e345e] rounded-xl shadow-xl overflow-hidden mt-6">
      <div className="p-4 sm:p-6 border-b border-[#1e345e] bg-[#061121] flex justify-between items-center flex-wrap gap-4">
        <h2 className="text-lg font-bold text-white flex items-center gap-2">
          <CalendarRange className="w-5 h-5 text-indigo-400" /> Monthly Variance Aggregation
        </h2>
        <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto mt-3 sm:mt-0">
          <div className="relative flex-1 sm:flex-none">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search operator..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="w-full bg-[#112240] border border-[#1e345e] rounded-lg py-1.5 pl-9 pr-4 text-white text-sm focus:outline-none focus:border-blue-500 sm:w-64"
            />
          </div>
          <select value={branchFilter} onChange={e => setBranchFilter(e.target.value)} className="bg-[#112240] border border-[#1e345e] rounded-lg py-1.5 px-3 text-white text-sm focus:outline-none focus:border-blue-500">
            <option value="ALL">All Branches</option>
            {branchNames.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
          <select value={resultFilter} onChange={e => setResultFilter(e.target.value as any)} className="bg-[#112240] border border-[#1e345e] rounded-lg py-1.5 px-3 text-white text-sm focus:outline-none focus:border-blue-500">
            <option value="ALL">All Results</option>
            <option value="SHORT">With Shortages</option>
            <option value="OVER">With Overs</option>
            <option value="BALANCED">Fully Balanced</option>
          </select>
          <select
            value={presetValue}
            onChange={e => { const [k, d] = e.target.value.split(':'); setSortKey(k as SortKey); setSortDir(d as SortDir); }}
            className="bg-[#112240] border border-[#1e345e] rounded-lg py-1.5 px-3 text-white text-sm focus:outline-none focus:border-blue-500"
          >
            {SORT_PRESETS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
            {presetValue === 'CUSTOM' && <option value="CUSTOM">Sort: Custom</option>}
          </select>
          <select value={pageSize} onChange={e => setPageSize(Number(e.target.value))} className="bg-[#112240] border border-[#1e345e] rounded-lg py-1.5 px-3 text-white text-sm focus:outline-none focus:border-blue-500">
            {[5, 10, 25, 50].map(n => <option key={n} value={n}>{n} / page</option>)}
          </select>
          <select
            value={selectedMonth} 
            onChange={e => setSelectedMonth(e.target.value)}
            className="bg-[#112240] border border-[#1e345e] text-white rounded py-1.5 px-3 text-sm focus:outline-none flex-1 sm:flex-none"
          >
            {availableMonths.map(m => (
              <option key={m} value={m}>{safeFormat(parseISO(m + "-01"), "MMMM yyyy")}</option>
            ))}
            {availableMonths.length === 0 && <option value={selectedMonth}>{safeFormat(parseISO(selectedMonth + "-01"), "MMMM yyyy")}</option>}
          </select>
        </div>
      </div>
      <div className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm whitespace-nowrap">
            <thead className="bg-[#112240] text-slate-400 border-b border-[#1e345e]">
              <tr>
                <th className="px-6 py-4 font-medium" rowSpan={2} aria-sort={ariaSort('NAME')}>{sortButton('Cashier Name', 'NAME', false)}</th>
                <th className="px-6 py-4 font-medium" rowSpan={2} aria-sort={ariaSort('BRANCH')}>{sortButton('Branch', 'BRANCH', false)}</th>
                <th className="px-6 py-2 font-medium text-center border-b border-[#1e345e]" colSpan={2}>USD Variances</th>
                <th className="px-6 py-2 font-medium text-center border-b border-[#1e345e] border-l" colSpan={2}>ZAR Variances</th>
              </tr>
              <tr>
                <th className="px-6 py-2 font-medium text-right text-emerald-400" aria-sort={ariaSort('OVER_USD')}>{sortButton('Total Overs', 'OVER_USD', true)}</th>
                <th className="px-6 py-2 font-medium text-right text-rose-400" aria-sort={ariaSort('UNDER_USD')}>{sortButton('Total Unders', 'UNDER_USD', true)}</th>
                <th className="px-6 py-2 font-medium text-right text-emerald-400 border-l border-[#1e345e]" aria-sort={ariaSort('OVER_ZAR')}>{sortButton('Total Overs', 'OVER_ZAR', true)}</th>
                <th className="px-6 py-2 font-medium text-right text-rose-400" aria-sort={ariaSort('UNDER_ZAR')}>{sortButton('Total Unders', 'UNDER_ZAR', true)}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e345e]">
              {monthlyStats.length === 0 ? (
                 <tr>
                    <td colSpan={5} className="px-6 py-8 text-center text-slate-400">
                      No records for this month.
                    </td>
                  </tr>
              ) : view.pageItems.map((c) => (
                <tr key={c.id} className="hover:bg-[#1e345e] transition-colors cursor-pointer" onClick={() => setSelectedCashier({ id: c.id, name: c.name })}>

                  <td className="px-6 py-4 font-bold text-white">{c.name}</td>
                  <td className="px-6 py-4 text-slate-300">{c.branchName}</td>
                  <td className="px-6 py-4 text-right font-mono font-bold text-emerald-400">
                    {c.overUSD > 0 ? "+" : ""}{c.overUSD.toFixed(2)}
                  </td>
                  <td className="px-6 py-4 text-right font-mono font-bold text-rose-400">
                    {c.underUSD < 0 ? c.underUSD.toFixed(2) : "0.00"}
                  </td>
                  <td className="px-6 py-4 text-right font-mono font-bold text-emerald-400 border-l border-[#1e345e]">
                    {c.overZAR > 0 ? "+" : ""}{c.overZAR.toFixed(2)}
                  </td>
                  <td className="px-6 py-4 text-right font-mono font-bold text-rose-400">
                    {c.underZAR < 0 ? c.underZAR.toFixed(2) : "0.00"}
                  </td>
                </tr>
              ))}
              {monthlyStats.length > 0 && visible.length === 0 && (
                <tr><td colSpan={6} className="px-6 py-8 text-center text-slate-400">No operators match the filters.</td></tr>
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
