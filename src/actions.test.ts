import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInvoice, deleteInvoice, previewInvoice, setInvoiceStatus, startTimer, stopTimer, updateInvoiceTax } from './actions';
import { db } from './db';
import { exportBackup, restoreBackup, validateBackup } from './lib/backup';
import { invoiceTotals } from './lib/stats';

const at = (d: number, h: number, mi = 0) => new Date(2026, 11, d, h, mi).getTime();

beforeEach(async () => {
  vi.useRealTimers();
  await Promise.all(db.tables.map(t => t.clear()));
  await db.clients.add({ id: 1, name: 'Acme', email: 'ap@acme.test', address: '1 Main St', rate: 85, createdAt: 0 });
  await db.clients.add({ id: 2, name: 'Globex', email: '', address: '', rate: 100, createdAt: 0 });
  await db.projects.bulkAdd([
    { id: 10, clientId: 1, name: 'Website', rate: null, archived: false, createdAt: 0 },
    { id: 11, clientId: 1, name: 'SEO', rate: 120, archived: false, createdAt: 0 },
    { id: 20, clientId: 2, name: 'Support', rate: null, archived: false, createdAt: 0 }
  ]);
});

describe('timer start/stop', () => {
  it('saves only the start timestamp, and stopping logs start→stop even after the app was closed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at(18, 9, 0));
    await startTimer(10, 'Homepage');
    expect(await db.timer.get('current')).toMatchObject({ projectId: 10, note: 'Homepage', startedAt: at(18, 9, 0) });

    // Nothing runs while the app is closed. 1h 45m later the user reopens it and taps Stop.
    vi.setSystemTime(at(18, 10, 45));
    const e = await stopTimer();
    expect(e).toMatchObject({ projectId: 10, start: at(18, 9, 0), end: at(18, 10, 45), note: 'Homepage', invoiceId: null });
    expect(await db.timer.get('current')).toBeUndefined();
    expect(await db.entries.count()).toBe(1);
  });
});

describe('invoices', () => {
  beforeEach(async () => {
    await db.entries.bulkAdd([
      { id: 1, projectId: 10, start: at(1, 9), end: at(1, 10, 30), note: '', invoiceId: null }, // 1.5 h × 85
      { id: 2, projectId: 11, start: at(3, 9), end: at(3, 9, 45), note: '', invoiceId: null }, // 0.75 h × 120
      { id: 3, projectId: 10, start: at(20, 9), end: at(20, 11), note: '', invoiceId: null }, // 2 h × 85, outside range
      { id: 4, projectId: 20, start: at(2, 9), end: at(2, 10), note: '', invoiceId: null } // other client
    ]);
  });

  it('builds from a date range, numbers it, and marks the entries billed', async () => {
    const id = await createInvoice({ clientId: 1, range: { from: '2026-12-01', to: '2026-12-10' }, grouping: 'entry', taxRate: 10 });
    const inv = (await db.invoices.get(id))!;
    expect(inv.number).toBe('INV-0001');
    expect(inv.status).toBe('draft');
    expect(inv.entryIds).toEqual([1, 2]);
    expect(inv.subtotalCents).toBe(12750 + 9000);
    expect(inv.taxCents).toBe(2175);
    expect(inv.totalCents).toBe(23925);
    expect(inv.client.name).toBe('Acme');
    expect((await db.entries.bulkGet([1, 2, 3, 4])).map(e => e!.invoiceId)).toEqual([id, id, null, null]);
  });

  it('never bills the same time twice, and numbers go up', async () => {
    await createInvoice({ clientId: 1, range: { from: null, to: null }, grouping: 'entry', taxRate: 0 });
    expect((await previewInvoice({ clientId: 1, range: { from: null, to: null }, grouping: 'entry', taxRate: 0 }))!.lines).toHaveLength(0);
    await expect(createInvoice({ clientId: 1, range: { from: null, to: null }, grouping: 'entry', taxRate: 0 })).rejects.toThrow(/no unbilled time/);
    const id2 = await createInvoice({ clientId: 2, range: { from: null, to: null }, grouping: 'entry', taxRate: 0 });
    expect((await db.invoices.get(id2))!.number).toBe('INV-0002');
  });

  it('deleting an invoice releases its time, and numbers are not reused', async () => {
    const id = await createInvoice({ clientId: 1, range: { from: null, to: null }, grouping: 'project', taxRate: 0 });
    await deleteInvoice(id);
    expect((await db.entries.where('projectId').anyOf([10, 11]).toArray()).every(e => e.invoiceId == null)).toBe(true);
    const id2 = await createInvoice({ clientId: 1, range: { from: null, to: null }, grouping: 'project', taxRate: 0 });
    expect((await db.invoices.get(id2))!.number).toBe('INV-0002');
  });

  it('changing tax recomputes the total; status moves draft → sent → paid and feeds the unpaid total', async () => {
    const id = await createInvoice({ clientId: 1, range: { from: null, to: null }, grouping: 'entry', taxRate: 0 });
    await updateInvoiceTax(id, 5);
    let inv = (await db.invoices.get(id))!;
    expect(inv.subtotalCents).toBe(12750 + 9000 + 17000);
    expect(inv.taxCents).toBe(1938); // 387.50 × 5% = 19.375 -> 19.38
    expect(inv.totalCents).toBe(40688);
    expect(invoiceTotals([inv])).toMatchObject({ unpaidCents: 0, draftCents: 40688 });
    await setInvoiceStatus(id, 'sent');
    inv = (await db.invoices.get(id))!;
    expect(invoiceTotals([inv])).toMatchObject({ unpaidCents: 40688, unpaidCount: 1 });
    await setInvoiceStatus(id, 'paid');
    inv = (await db.invoices.get(id))!;
    expect(inv.paidAt).not.toBeNull();
    expect(invoiceTotals([inv]).unpaidCents).toBe(0);
  });
});

describe('backup', () => {
  it('exports everything and restores it exactly', async () => {
    await db.entries.add({ id: 7, projectId: 10, start: at(1, 9), end: at(1, 10), note: 'x', invoiceId: null });
    await createInvoice({ clientId: 1, range: { from: null, to: null }, grouping: 'entry', taxRate: 0 });
    const json = JSON.parse(JSON.stringify(await exportBackup()));
    await Promise.all(db.tables.map(t => t.clear()));
    await restoreBackup(validateBackup(json));
    expect(await db.clients.count()).toBe(2);
    expect(await db.projects.count()).toBe(3);
    expect((await db.entries.get(7))!.invoiceId).not.toBeNull();
    expect((await db.invoices.toArray())[0].number).toBe('INV-0001');
    expect((await db.settings.get('app'))!.nextInvoiceSeq).toBe(2);
  });
  it('rejects files that are not backups', () => {
    expect(() => validateBackup({ hello: 1 })).toThrow(/isn’t an Hourly backup/);
    expect(() => validateBackup({ format: 'hourly-backup', version: 1, data: { clients: [] } })).toThrow(/missing/);
  });
});
