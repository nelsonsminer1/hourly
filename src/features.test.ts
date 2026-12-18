import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteInvoice, pauseTimer, removeInvoiceItem, resumeTimer, saveInvoiceItem, setInvoiceStatus, startTimer, stopTimerEntries, syncWeeklyInvoices, updateInvoiceTax } from './actions';
import { db, HourlyDB } from './db';
import { exportBackup, restoreBackup, validateBackup } from './lib/backup';
import { timerElapsedMs, workWeek } from './lib/time';

// December 2026: Mon 14 … Sat 19, Sun 20, Mon 21 … Sat 26
const at = (d: number, h: number, mi = 0) => new Date(2026, 11, d, h, mi).getTime();
const NOW = at(18, 12); // Friday Dec 18

beforeEach(async () => {
  vi.useRealTimers();
  await Promise.all(db.tables.map(t => t.clear()));
  await db.clients.bulkAdd([
    { id: 1, name: 'Acme', email: '', address: '', rate: 100, createdAt: 0 },
    { id: 2, name: 'Globex', email: '', address: '', rate: 50, createdAt: 0 }
  ]);
  await db.projects.bulkAdd([
    { id: 10, clientId: 1, name: 'Shop', rate: null, archived: false, createdAt: 0 },
    { id: 20, clientId: 2, name: 'Fence', rate: null, archived: false, createdAt: 0 }
  ]);
});

describe('pausing the timer', () => {
  it('stands still while paused and leaves the break out of the logged time', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at(18, 9));
    await startTimer(10, 'Install');
    vi.setSystemTime(at(18, 12));
    await pauseTimer();
    vi.setSystemTime(at(18, 12, 45)); // lunch
    expect(timerElapsedMs((await db.timer.get('current'))!, Date.now())).toBe(3 * 3600_000);
    vi.setSystemTime(at(18, 13));
    await resumeTimer();
    vi.setSystemTime(at(18, 15, 30));
    expect(timerElapsedMs((await db.timer.get('current'))!, Date.now())).toBe(5.5 * 3600_000);
    const es = await stopTimerEntries();
    expect(es.map(e => [e.start, e.end])).toEqual([[at(18, 9), at(18, 12)], [at(18, 13), at(18, 15, 30)]]);
    expect(es.every(e => e.projectId === 10 && e.note === 'Install')).toBe(true);
    expect(await db.timer.count()).toBe(0);
  });

  it('can be stopped while paused, and pausing twice changes nothing', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at(18, 9));
    await startTimer(10, '');
    vi.setSystemTime(at(18, 10));
    await pauseTimer();
    vi.setSystemTime(at(18, 11));
    await pauseTimer();
    vi.setSystemTime(at(18, 17));
    const es = await stopTimerEntries();
    expect(es.map(e => [e.start, e.end])).toEqual([[at(18, 9), at(18, 10)]]);
  });

  it('timers saved before this update (no pause fields) still work', async () => {
    await db.timer.put({ id: 'current', projectId: 10, note: '', startedAt: at(18, 9) });
    expect(timerElapsedMs((await db.timer.get('current'))!, at(18, 10))).toBe(3600_000);
  });
});

describe('database upgrade', () => {
  it('keeps clients, entries and invoices from the previous version', async () => {
    db.close();
    await Dexie.delete('hourly');
    const old = new Dexie('hourly');
    old.version(1).stores({ clients: '++id, name', projects: '++id, clientId', entries: '++id, projectId, start, invoiceId', invoices: '++id, seq, clientId, status', settings: 'id', timer: 'id' });
    old.version(2).stores({ entries: '++id, projectId, start, invoiceId, employeeId', employees: '++id, name' });
    await old.open();
    await old.table('clients').add({ id: 7, name: 'Kept', email: '', address: '', rate: 80, createdAt: 0 });
    await old.table('entries').add({ id: 3, projectId: 1, start: 1, end: 2, note: 'old', invoiceId: null });
    await old.table('invoices').add({ id: 4, seq: 1, number: 'INV-0001', clientId: 7, status: 'paid', lines: [] });
    old.close();

    const fresh = new HourlyDB();
    await fresh.open();
    expect(fresh.verno).toBe(3);
    expect((await fresh.clients.get(7))?.name).toBe('Kept');
    expect((await fresh.entries.get(3))?.note).toBe('old');
    expect((await fresh.invoices.get(4))?.number).toBe('INV-0001');
    expect(await fresh.receipts.count()).toBe(0);
    fresh.close();
    await db.open();
  });
});

describe('weekly invoices', () => {
  const entry = (id: number, projectId: number, d: number, h: number, hours = 1) =>
    ({ id, projectId, start: at(d, h), end: at(d, h) + hours * 3600_000, note: '', invoiceId: null });

  it('knows Monday–Saturday weeks and leaves Sunday out', () => {
    expect(workWeek(at(14, 0))).toBe('2026-12-14'); // Monday 12:00 am
    expect(workWeek(at(19, 23, 59))).toBe('2026-12-14'); // Saturday 11:59 pm
    expect(workWeek(at(20, 10))).toBeNull(); // Sunday
    expect(workWeek(at(21, 0))).toBe('2026-12-21');
  });

  it('puts each client’s week on one draft invoice, and adds new time to it', async () => {
    await db.entries.bulkAdd([entry(1, 10, 14, 9, 2), entry(2, 10, 16, 9, 1), entry(3, 20, 15, 9, 4)]);
    await syncWeeklyInvoices(NOW);
    let invs = await db.invoices.orderBy('seq').toArray();
    expect(invs.map(i => [i.clientId, i.week, i.entryIds, i.totalCents, i.status])).toEqual([
      [1, '2026-12-14', [1, 2], 30000, 'draft'],
      [2, '2026-12-14', [3], 20000, 'draft']
    ]);
    expect(invs[0]).toMatchObject({ periodFrom: '2026-12-14', periodTo: '2026-12-19', issueDate: '2026-12-19' });

    // More time on Saturday joins the same invoice; running again with no change writes nothing new.
    await db.entries.add(entry(4, 10, 19, 22, 1));
    await syncWeeklyInvoices(NOW);
    await syncWeeklyInvoices(NOW);
    invs = await db.invoices.orderBy('seq').toArray();
    expect(invs).toHaveLength(2);
    expect(invs[0].entryIds).toEqual([1, 2, 4]);
    expect(invs[0].totalCents).toBe(40000);
    expect((await db.entries.get(4))!.invoiceId).toBe(invs[0].id);
    expect((await db.settings.get('app'))!.nextInvoiceSeq).toBe(3);
  });

  it('starts a new invoice the next Monday and leaves Sunday time unbilled', async () => {
    await db.entries.bulkAdd([entry(1, 10, 18, 9), entry(2, 10, 20, 9), entry(3, 10, 21, 9)]);
    await syncWeeklyInvoices(NOW);
    const invs = await db.invoices.orderBy('seq').toArray();
    expect(invs.map(i => [i.week, i.entryIds])).toEqual([['2026-12-14', [1]], ['2026-12-21', [3]]]);
    expect((await db.entries.get(2))!.invoiceId).toBeNull();
  });

  it('leaves time from before it was turned on alone', async () => {
    await db.entries.add(entry(1, 10, 10, 9)); // Thursday of the previous week
    await syncWeeklyInvoices(NOW);
    expect(await db.invoices.count()).toBe(0);
    expect((await db.settings.get('app'))!.weeklyFrom).toBe('2026-12-14');
  });

  it('follows edits while a draft, and stops once sent', async () => {
    await db.entries.bulkAdd([entry(1, 10, 15, 9), entry(2, 10, 16, 9)]);
    await syncWeeklyInvoices(NOW);
    const [inv] = await db.invoices.toArray();

    await db.entries.update(2, { end: at(16, 12) }); // now 3 hours
    await syncWeeklyInvoices(NOW);
    expect((await db.invoices.get(inv.id!))!.totalCents).toBe(40000);

    await db.entries.delete(1);
    await syncWeeklyInvoices(NOW);
    expect((await db.invoices.get(inv.id!))!.entryIds).toEqual([2]);

    await setInvoiceStatus(inv.id!, 'sent');
    await db.entries.add(entry(3, 10, 17, 9));
    await syncWeeklyInvoices(NOW);
    expect(await db.invoices.count()).toBe(1); // no second invoice for the same week
    expect((await db.invoices.get(inv.id!))!.entryIds).toEqual([2]);
    expect((await db.entries.get(3))!.invoiceId).toBeNull(); // left to invoice by hand
  });

  it('does not bring back a weekly invoice you deleted', async () => {
    await db.entries.add(entry(1, 10, 15, 9));
    await syncWeeklyInvoices(NOW);
    const [inv] = await db.invoices.toArray();
    await deleteInvoice(inv.id!);
    await syncWeeklyInvoices(NOW);
    expect(await db.invoices.count()).toBe(0);
    expect((await db.entries.get(1))!.invoiceId).toBeNull();
  });

  it('does nothing when turned off', async () => {
    await db.settings.put({ ...(await import('./db')).DEFAULT_SETTINGS, weeklyInvoices: false });
    await db.entries.add(entry(1, 10, 15, 9));
    await syncWeeklyInvoices(NOW);
    expect(await db.invoices.count()).toBe(0);
  });
});

describe('goods and receipts on invoices', () => {
  it('adds fixed-cost items to the total, with tax, and keeps them when the week’s time changes', async () => {
    await db.entries.add({ id: 1, projectId: 10, start: at(15, 9), end: at(15, 10), note: '', invoiceId: null });
    await syncWeeklyInvoices(NOW);
    const [inv] = await db.invoices.toArray();
    await updateInvoiceTax(inv.id!, 10);

    await saveInvoiceItem(inv.id!, null, { description: 'Goods', amountCents: 4599, receipt: { image: 'data:image/jpeg;base64,AAAA', w: 10, h: 20 } });
    let cur = (await db.invoices.get(inv.id!))!;
    expect(cur.items).toHaveLength(1);
    expect(cur.subtotalCents).toBe(10000 + 4599);
    expect(cur.taxCents).toBe(1460);
    expect(cur.totalCents).toBe(14599 + 1460);
    const receiptId = cur.items![0].receiptId!;
    expect((await db.receipts.get(receiptId))!.invoiceId).toBe(inv.id);

    // New time that week: the item stays.
    await db.entries.add({ id: 2, projectId: 10, start: at(16, 9), end: at(16, 10), note: '', invoiceId: null });
    await syncWeeklyInvoices(NOW);
    cur = (await db.invoices.get(inv.id!))!;
    expect(cur.items).toHaveLength(1);
    expect(cur.subtotalCents).toBe(20000 + 4599);

    // Edit the amount but keep the photo; then remove the item and its photo.
    await saveInvoiceItem(inv.id!, cur.items![0].id, { description: 'Lumber', amountCents: 5000 });
    cur = (await db.invoices.get(inv.id!))!;
    expect(cur.items![0]).toMatchObject({ description: 'Lumber', amountCents: 5000, receiptId });
    await removeInvoiceItem(inv.id!, cur.items![0].id);
    cur = (await db.invoices.get(inv.id!))!;
    expect(cur.items).toEqual([]);
    expect(cur.subtotalCents).toBe(20000);
    expect(await db.receipts.count()).toBe(0);
  });

  it('backs up and restores receipt photos', async () => {
    await db.invoices.add({ id: 5, number: 'INV-0005', seq: 5, clientId: 1, client: { name: 'Acme', email: '', address: '' }, issueDate: '2026-12-18', dueDate: '2027-01-01', periodFrom: null, periodTo: null, lines: [], subtotalCents: 0, taxRate: 0, taxCents: 0, totalCents: 0, status: 'draft', entryIds: [], notes: '', createdAt: 0, sentAt: null, paidAt: null });
    await saveInvoiceItem(5, null, { description: 'Goods', amountCents: 100, receipt: { image: 'data:image/jpeg;base64,BBBB', w: 1, h: 1 } });
    const b = validateBackup(JSON.parse(JSON.stringify(await exportBackup())));
    await db.receipts.clear();
    await restoreBackup(b);
    expect((await db.receipts.toArray()).map(r => r.image)).toEqual(['data:image/jpeg;base64,BBBB']);
  });
});
