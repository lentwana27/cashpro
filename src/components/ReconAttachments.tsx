import React, { useEffect, useRef, useState } from 'react';
import { Paperclip, Download, Trash2, FileText, FileSpreadsheet, Upload } from 'lucide-react';
import { api } from '../lib/api';

const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED = /\.(pdf|xlsx)$/i;

type Attachment = { id: string; fileName: string; size: number; uploadedByName: string; createdAt: string };

const sizeLabel = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/**
 * PDF / XLSX files attached to a cash-up. With canEdit, files can be added and removed (uploads
 * happen as soon as they are chosen); without it, the list is download-only and hidden when empty.
 */
export function ReconAttachments({ reconciliationId, canEdit = false }: { reconciliationId: string; canEdit?: boolean }) {
  const [files, setFiles] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);

  const load = () =>
    api.get(`/reconciliations/${reconciliationId}/attachments`)
      .then(rows => setFiles(Array.isArray(rows) ? rows : []))
      .catch(e => { if (canEdit) setError(e.message); });

  useEffect(() => { setFiles([]); setError(''); load(); }, [reconciliationId]);

  const addFiles = async (chosen: File[]) => {
    setError('');
    const problems: string[] = [];
    setBusy(true);
    for (const file of chosen) {
      if (!ALLOWED.test(file.name)) { problems.push(`${file.name}: only PDF and Excel (.xlsx) files are allowed`); continue; }
      if (file.size > MAX_BYTES) { problems.push(`${file.name}: larger than 10 MB`); continue; }
      try {
        await api.upload(`/reconciliations/${reconciliationId}/attachments?name=${encodeURIComponent(file.name)}`, file);
      } catch (e: any) {
        problems.push(`${file.name}: ${e.message}`);
      }
    }
    await load();
    setError(problems.join('\n'));
    setBusy(false);
  };

  const download = async (f: Attachment) => {
    setError('');
    try {
      const blob = await api.download(`/attachments/${f.id}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = f.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const remove = async (f: Attachment) => {
    if (!window.confirm(`Remove "${f.fileName}"?`)) return;
    setError('');
    try {
      await api.delete(`/attachments/${f.id}`);
    } catch (e: any) {
      setError(e.message);
    }
    await load();
  };

  if (!canEdit && files.length === 0) return null;

  return (
    <div className="bg-[#061121] p-3 rounded-lg border border-[#1e345e] text-sm">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
          <Paperclip className="w-3.5 h-3.5" /> Attached files{files.length > 0 ? ` (${files.length})` : ''}
        </div>
        {canEdit && (
          <>
            <input
              ref={input}
              type="file"
              multiple
              accept=".pdf,.xlsx,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="hidden"
              onChange={e => {
                const chosen = Array.from<File>(e.target.files || []);
                e.target.value = '';
                if (chosen.length) addFiles(chosen);
              }}
            />
            <button type="button" disabled={busy} onClick={() => input.current?.click()} className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-400 px-3 py-1.5 border border-emerald-500/30 rounded-lg hover:bg-emerald-500/10 disabled:opacity-50">
              <Upload className="w-3.5 h-3.5" /> {busy ? 'Uploading…' : 'Attach files'}
            </button>
          </>
        )}
      </div>
      {canEdit && <div className="mt-1 text-xs text-slate-500">PDF or Excel (.xlsx), up to 10 MB each. Files are saved as soon as you choose them.</div>}
      {error && <div className="mt-2 text-xs text-rose-400 whitespace-pre-line" role="alert">{error}</div>}
      {files.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {files.map(f => (
            <li key={f.id} className="flex items-center gap-2 bg-[#112240] border border-[#1e345e] rounded-lg px-3 py-2">
              {/\.pdf$/i.test(f.fileName) ? <FileText className="w-4 h-4 shrink-0 text-rose-400" /> : <FileSpreadsheet className="w-4 h-4 shrink-0 text-emerald-400" />}
              <div className="min-w-0 flex-1">
                <div className="truncate text-white" title={f.fileName}>{f.fileName}</div>
                <div className="text-[11px] text-slate-500">{sizeLabel(f.size)} · {f.uploadedByName}</div>
              </div>
              <button type="button" onClick={() => download(f)} className="p-1.5 text-slate-300 hover:text-white rounded" title="Download" aria-label={`Download ${f.fileName}`}>
                <Download className="w-4 h-4" />
              </button>
              {canEdit && (
                <button type="button" onClick={() => remove(f)} className="p-1.5 text-rose-400 hover:bg-rose-500/10 rounded" title="Remove" aria-label={`Remove ${f.fileName}`}>
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
