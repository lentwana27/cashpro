// Files attached to a cash-up's Total Sales entry. Only PDF and XLSX are accepted, and the
// content is checked, not just the name. Files live in the database so they are backed up with it.
import express, { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { eq, sql } from 'drizzle-orm';
import { db } from './src/db/index.js';
import * as schema from './src/db/schema.js';

const MAX_BYTES = 10 * 1024 * 1024; // matches nginx client_max_body_size for this site
const MAX_FILES = 10;
const MIME = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const;

const table = schema.reconciliationAttachments;
const listColumns = {
  id: table.id,
  reconciliationId: table.reconciliationId,
  fileName: table.fileName,
  size: table.size,
  uploadedByName: table.uploadedByName,
  createdAt: table.createdAt,
};

export async function ensureAttachmentsTable() {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS reconciliation_attachments (
    id varchar(36) NOT NULL PRIMARY KEY,
    reconciliation_id varchar(36) NOT NULL,
    file_name text NOT NULL,
    mime_type text NOT NULL,
    size int NOT NULL,
    data longblob NOT NULL,
    uploaded_by_id text NOT NULL,
    uploaded_by_name text NOT NULL,
    created_at text NOT NULL,
    INDEX idx_recon_attachments_recon (reconciliation_id)
  )`);
}

/** Returns the file type when both the extension and the content agree, otherwise null. */
function detectType(fileName: string, data: Buffer): keyof typeof MIME | null {
  const ext = fileName.toLowerCase().split('.').pop();
  if (ext === 'pdf') {
    return data.subarray(0, 5).toString('latin1') === '%PDF-' ? 'pdf' : null;
  }
  if (ext === 'xlsx') {
    // An xlsx is a zip holding a workbook. Macro-enabled files renamed to .xlsx are refused.
    const isZip = data.length > 4 && data[0] === 0x50 && data[1] === 0x4b && data[2] === 0x03 && data[3] === 0x04;
    return isZip && data.includes('xl/workbook.xml') && !data.includes('vbaProject.bin') ? 'xlsx' : null;
  }
  return null;
}

const cleanName = (raw: unknown) =>
  String(raw || '')
    .split(/[\\/]/).pop()!
    .replace(/[\u0000-\u001f\u007f"<>|:*?]/g, '')
    .trim()
    .slice(-150);

export function registerAttachmentRoutes(api: Router) {
  // Cashiers never see attachments; supervisors only their own branch.
  const loadRecon = async (req: any, res: any, reconciliationId: string) => {
    const actor = req.authUser;
    const recon = (await db.select().from(schema.reconciliations).where(eq(schema.reconciliations.id, reconciliationId)))[0];
    if (!recon) {
      res.status(404).json({ error: 'Reconciliation not found' });
      return null;
    }
    if (actor.role === 'CASHIER' || (actor.role === 'SUPERVISOR' && recon.branchId !== actor.branchId)) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return null;
    }
    return recon;
  };

  // Adding and removing is part of inputting sales: the roles with that window (and Admin), and only until sales are locked.
  const mayChange = (req: any, res: any, recon: any) => {
    if (!['AUDITOR', 'ACCOUNTANT', 'HEAD_ACCOUNTANT', 'ADMIN'].includes(req.authUser.role)) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return false;
    }
    if (recon.salesConfirmed) {
      res.status(409).json({ error: 'Sales are locked for this cash-up, so its files cannot be changed' });
      return false;
    }
    return true;
  };

  api.get('/reconciliations/:id/attachments', async (req: any, res) => {
    const recon = await loadRecon(req, res, req.params.id);
    if (!recon) return;
    const rows = await db.select(listColumns).from(table).where(eq(table.reconciliationId, recon.id));
    res.json(rows.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))));
  });

  const rawBody = express.raw({ type: 'application/octet-stream', limit: MAX_BYTES });
  const readFile = (req: any, res: any, next: any) =>
    rawBody(req, res, (err: any) => {
      if (!err) return next();
      if (err.type === 'entity.too.large') return res.status(413).json({ error: 'The file is larger than 10 MB' });
      next(err);
    });

  api.post('/reconciliations/:id/attachments', readFile, async (req: any, res) => {
    const recon = await loadRecon(req, res, req.params.id);
    if (!recon || !mayChange(req, res, recon)) return;

    const fileName = cleanName(req.query.name);
    const data: Buffer = req.body;
    if (!fileName || !Buffer.isBuffer(data) || data.length === 0) {
      return res.status(400).json({ error: 'No file received' });
    }
    const type = detectType(fileName, data);
    if (!type) {
      return res.status(415).json({ error: 'Only PDF and Excel (.xlsx) files can be attached' });
    }
    const existing = await db.select({ id: table.id }).from(table).where(eq(table.reconciliationId, recon.id));
    if (existing.length >= MAX_FILES) {
      return res.status(400).json({ error: `No more than ${MAX_FILES} files can be attached to a cash-up` });
    }

    const row = {
      id: uuidv4(),
      reconciliationId: recon.id,
      fileName,
      mimeType: MIME[type],
      size: data.length,
      data,
      uploadedById: req.authUser.id,
      uploadedByName: req.authUser.name,
      createdAt: new Date().toISOString(),
    };
    await db.insert(table).values(row);
    res.json({ id: row.id, reconciliationId: row.reconciliationId, fileName, size: row.size, uploadedByName: row.uploadedByName, createdAt: row.createdAt });
  });

  api.get('/attachments/:attachmentId', async (req: any, res) => {
    const file = (await db.select().from(table).where(eq(table.id, req.params.attachmentId)))[0];
    if (!file) return res.status(404).json({ error: 'File not found' });
    if (!(await loadRecon(req, res, file.reconciliationId))) return;
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`);
    res.end(file.data);
  });

  api.delete('/attachments/:attachmentId', async (req: any, res) => {
    const file = (await db.select(listColumns).from(table).where(eq(table.id, req.params.attachmentId)))[0];
    if (!file) return res.status(404).json({ error: 'File not found' });
    const recon = await loadRecon(req, res, file.reconciliationId);
    if (!recon || !mayChange(req, res, recon)) return;
    await db.delete(table).where(eq(table.id, file.id));
    res.json({ success: true });
  });
}
