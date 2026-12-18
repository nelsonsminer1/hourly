import { db, getSettings, timerKey, type Entry, type Grouping, type Invoice, type InvoiceStatus } from './db';
import { buildLines, formatInvoiceNumber, selectBillable, totals, type Range } from './lib/invoice';
import { taxCents } from './lib/money';
import { addDays, today } from './lib/time';

export async function startTimer(projectId: number | null, note: string, employeeId: number | null = null) {
  await db.timer.put({ id: timerKey(employeeId), employeeId, projectId, note, startedAt: Date.now() });
}

/**
 * Stops a person's timer (yours by default) and saves the entry.
 * Returns the new entry, or null if nothing was running or no job was chosen.
 */
export async function stopTimer(employeeId: number | null = null): Promise<Entry | null> {
  return db.transaction('rw', db.timer, db.entries, async () => {
    const key = timerKey(employeeId);
    const t = await db.timer.get(key);
    if (!t) return null;
    await db.timer.delete(key);
    if (t.projectId == null) return null;
    const e: Entry = { projectId: t.projectId, start: t.startedAt, end: Date.now(), note: t.note.trim(), invoiceId: null, employeeId };
    const id = await db.entries.add(e);
    return { ...e, id };
  });
}

/** Clock out of one job and straight into another, with no gap. */
export async function switchJob(employeeId: number | null, projectId: number, note: string): Promise<Entry | null> {
  return db.transaction('rw', db.timer, db.entries, async () => {
    const e = await stopTimer(employeeId);
    await db.timer.put({ id: timerKey(employeeId), employeeId, projectId, note, startedAt: e?.end ?? Date.now() });
    return e;
  });
}

export interface InvoiceRequest {
  clientId: number;
  range: Range;
  grouping: Grouping;
  taxRate: number;
}

/** Works out the invoice without saving anything (for the live preview). */
export async function previewInvoice(req: InvoiceRequest) {
  const client = await db.clients.get(req.clientId);
  if (!client) return null;
  const projects = await db.projects.where('clientId').equals(req.clientId).toArray();
  const pmap = new Map(projects.map(p => [p.id!, p]));
  const entries = selectBillable(await db.entries.where('projectId').anyOf([...pmap.keys()]).toArray(), new Set(pmap.keys()), req.range);
  const s = await getSettings();
  const names = s.employeeOnInvoice ? new Map((await db.employees.toArray()).map(e => [e.id!, e.name])) : undefined;
  return { client, entries, ...totals(buildLines(entries, pmap, client, req.grouping, names), req.taxRate) };
}

/** Saves a draft invoice, marks its entries billed and takes the next invoice number, all in one transaction. */
export async function createInvoice(req: InvoiceRequest): Promise<number> {
  return db.transaction('rw', [db.clients, db.projects, db.entries, db.invoices, db.settings, db.employees], async () => {
    const p = await previewInvoice(req);
    if (!p || !p.lines.length) throw new Error('There’s no unbilled time for this client in those dates.');
    const s = await getSettings();
    const seq = Math.max(s.nextInvoiceSeq, ...(await db.invoices.toArray()).map(i => i.seq + 1));
    const issue = today();
    const inv: Invoice = {
      number: formatInvoiceNumber(s.invoicePrefix, seq), seq, clientId: p.client.id!,
      client: { name: p.client.name, email: p.client.email, address: p.client.address },
      issueDate: issue, dueDate: addDays(issue, s.paymentTermsDays),
      periodFrom: req.range.from, periodTo: req.range.to,
      lines: p.lines, subtotalCents: p.subtotalCents, taxRate: req.taxRate, taxCents: p.taxCents, totalCents: p.totalCents,
      status: 'draft', entryIds: p.entries.map(e => e.id!), notes: s.invoiceNotes, createdAt: Date.now(), sentAt: null, paidAt: null
    };
    const id = (await db.invoices.add(inv)) as number;
    await db.entries.where('id').anyOf(inv.entryIds).modify({ invoiceId: id });
    await db.settings.put({ ...s, nextInvoiceSeq: seq + 1 });
    return id;
  });
}

export async function setInvoiceStatus(id: number, status: InvoiceStatus) {
  const inv = await db.invoices.get(id);
  if (!inv) return;
  await db.invoices.update(id, {
    status,
    sentAt: status === 'draft' ? null : inv.sentAt ?? Date.now(),
    paidAt: status === 'paid' ? inv.paidAt ?? Date.now() : null
  });
}

export async function updateInvoiceTax(id: number, taxRate: number) {
  const inv = await db.invoices.get(id);
  if (!inv) return;
  const tax = taxCents(inv.subtotalCents, taxRate);
  await db.invoices.update(id, { taxRate, taxCents: tax, totalCents: inv.subtotalCents + tax });
}

/** Deletes an invoice and returns its hours to unbilled. */
export async function deleteInvoice(id: number) {
  await db.transaction('rw', db.invoices, db.entries, async () => {
    await db.entries.where('invoiceId').equals(id).modify({ invoiceId: null });
    await db.invoices.delete(id);
  });
}
