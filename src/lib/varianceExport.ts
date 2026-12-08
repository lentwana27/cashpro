import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { format } from 'date-fns';

export type VarianceExportRow = {
  date: string;
  cashier: string;
  branch: string;
  tills: string;
  expected: number;
  counted: number;
  variance: number;
  status: string;
};

export type VarianceExportOptions = {
  title: string;
  /** Human-readable description of the filters in effect, printed with the data. */
  filters: string;
  includeCashier: boolean;
  rows: VarianceExportRow[];
};

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function totalsOf(rows: VarianceExportRow[]) {
  return rows.reduce(
    (a, r) => ({
      expected: a.expected + r.expected,
      counted: a.counted + r.counted,
      variance: a.variance + r.variance,
      overs: a.overs + (r.variance > 0 ? r.variance : 0),
      unders: a.unders + (r.variance < 0 ? r.variance : 0),
    }),
    { expected: 0, counted: 0, variance: 0, overs: 0, unders: 0 }
  );
}

const headersFor = (includeCashier: boolean) =>
  ['Date', ...(includeCashier ? ['Cashier'] : []), 'Branch', 'Till(s)', 'Expected (USD)', 'Counted (USD)', 'Variance (USD)', 'Status'];

const fileName = (ext: string) => `Daily_Variances_${format(new Date(), 'yyyy-MM-dd')}.${ext}`;

export function exportVariancesXlsx({ title, filters, includeCashier, rows }: VarianceExportOptions) {
  const t = totalsOf(rows);
  const headers = headersFor(includeCashier);
  const lead = (first: string) => [first, ...(includeCashier ? [''] : []), '', ''];
  const aoa: (string | number)[][] = [
    [title],
    [filters],
    [`Generated ${format(new Date(), 'yyyy-MM-dd HH:mm')}`],
    [],
    headers,
    ...rows.map(r => [r.date, ...(includeCashier ? [r.cashier] : []), r.branch, r.tills, round(r.expected), round(r.counted), round(r.variance), r.status]),
    [...lead('Total'), round(t.expected), round(t.counted), round(t.variance), ''],
    [],
    ['Total overs (USD)', round(t.overs)],
    ['Total shortages (USD)', round(t.unders)],
    ['Net (USD)', round(t.variance)],
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // Keep amounts as real numbers (so they can be summed in Excel) and show them with two decimals.
  Object.keys(ws).forEach(key => {
    if (key.startsWith('!')) return;
    if (ws[key].t === 'n') ws[key].z = '#,##0.00';
  });
  ws['!cols'] = headers.map(h => ({ wch: h === 'Cashier' || h === 'Branch' ? 24 : h === 'Date' || h === 'Till(s)' ? 20 : 16 }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Daily Variances');
  XLSX.writeFile(wb, fileName('xlsx'));
}

export function exportVariancesPdf({ title, filters, includeCashier, rows }: VarianceExportOptions) {
  const t = totalsOf(rows);
  const doc = new jsPDF('landscape');

  doc.setFontSize(16);
  doc.text(title, 14, 15);
  doc.setFontSize(9);
  doc.setTextColor(90);
  const filterLines = doc.splitTextToSize(filters, 268) as string[];
  doc.text(filterLines, 14, 21);
  let y = 21 + filterLines.length * 4;
  doc.text(`Generated ${format(new Date(), 'yyyy-MM-dd HH:mm')}`, 14, y);
  y += 5;
  doc.setTextColor(0);
  doc.setFontSize(10);
  doc.text(`Total overs: +${money(t.overs)}    Total shortages: ${money(t.unders)}    Net: ${t.variance > 0 ? '+' : ''}${money(t.variance)} USD`, 14, y);

  const firstAmountCol = includeCashier ? 4 : 3;
  autoTable(doc, {
    startY: y + 4,
    head: [headersFor(includeCashier)],
    body: rows.map(r => [r.date, ...(includeCashier ? [r.cashier] : []), r.branch, r.tills, money(r.expected), money(r.counted), money(r.variance), r.status]),
    foot: [['Total', ...(includeCashier ? [''] : []), '', '', money(t.expected), money(t.counted), money(t.variance), '']],
    showFoot: 'lastPage',
    styles: { fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: [17, 34, 64] },
    footStyles: { fillColor: [226, 232, 240], textColor: [0, 0, 0] },
    didParseCell: data => {
      const col = data.column.index;
      if (col >= firstAmountCol && col <= firstAmountCol + 2) data.cell.styles.halign = 'right';
      if (data.section === 'body' && col === firstAmountCol + 2) {
        const v = rows[data.row.index].variance;
        if (v <= -0.005) data.cell.styles.textColor = [190, 18, 60];
        else if (v >= 0.005) data.cell.styles.textColor = [4, 120, 87];
      }
    },
  });

  doc.save(fileName('pdf'));
}
