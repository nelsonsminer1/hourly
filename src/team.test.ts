import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInvoice, startTimer, stopTimer, switchJob } from './actions';
import { db, DEFAULT_SETTINGS, type Client, type Employee, type Project } from './db';
import { restoreBackup, validateBackup } from './lib/backup';
import { checkSecret, hashSecret, isPin, newRecoveryCode, newSalt, normalizeCode } from './lib/pin';
import { jobReport, peopleReport, timesheetCsv } from './lib/team';

const at = (d: number, h: number, mi = 0) => new Date(2026, 11, d, h, mi).getTime();
const emp = (id: number, name: string, payRate: number | null): Employee => ({ id, name, pinHash: '', pinSalt: '', payRate, active: true, createdAt: 0 });

beforeEach(async () => {
  vi.useRealTimers();
  await Promise.all(db.tables.map(t => t.clear()));
  await db.clients.bulkAdd([
    { id: 1, name: 'Ramirez', email: '', address: '', rate: 120, createdAt: 0 },
    { id: 2, name: 'Okafor', email: '', address: '', rate: 100, createdAt: 0 }
  ]);
  await db.projects.bulkAdd([
    { id: 10, clientId: 1, name: 'Brake job', rate: null, archived: false, createdAt: 0 },
    { id: 20, clientId: 2, name: 'Fence repair', rate: 90, archived: false, createdAt: 0 }
  ]);
  await db.employees.bulkAdd([emp(1, 'Sam', 25), emp(2, 'Ana', 30), emp(3, 'Lee', null)]);
});

describe('shop timeclock', () => {
  it('several employees can be clocked in at once, each with their own start time', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at(18, 8, 0));
    await startTimer(10, 'Front pads', 1);
    vi.setSystemTime(at(18, 8, 30));
    await startTimer(20, '', 2);
    await startTimer(10, 'My own time'); // the owner, alongside
    expect((await db.timer.toArray()).map(t => t.id).sort()).toEqual(['current', 'emp-1', 'emp-2']);

    vi.setSystemTime(at(18, 10, 0));
    const sam = await stopTimer(1);
    expect(sam).toMatchObject({ employeeId: 1, projectId: 10, start: at(18, 8, 0), end: at(18, 10, 0), note: 'Front pads' });
    // Ana and the owner are still running
    expect((await db.timer.toArray()).map(t => t.id).sort()).toEqual(['current', 'emp-2']);
    expect(await stopTimer(1)).toBeNull();
  });

  it('switching jobs ends one entry and starts the next at the same moment', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at(18, 9, 0));
    await startTimer(10, '', 2);
    vi.setSystemTime(at(18, 11, 15));
    const done = await switchJob(2, 20, 'Posts');
    expect(done).toMatchObject({ employeeId: 2, projectId: 10, end: at(18, 11, 15) });
    expect(await db.timer.get('emp-2')).toMatchObject({ projectId: 20, note: 'Posts', startedAt: at(18, 11, 15) });
  });

  it('invoices bill employees’ time at the job’s rate and name who did it', async () => {
    await db.entries.bulkAdd([
      { projectId: 10, start: at(18, 8), end: at(18, 10), note: 'Front pads', invoiceId: null, employeeId: 1 },
      { projectId: 10, start: at(18, 13), end: at(18, 13, 30), note: '', invoiceId: null, employeeId: null }
    ]);
    const id = await createInvoice({ clientId: 1, range: { from: null, to: null }, grouping: 'entry', taxRate: 0 });
    const inv = (await db.invoices.get(id))!;
    expect(inv.lines.map(l => [l.hours, l.rate, l.amountCents])).toEqual([[2, 120, 24000], [0.5, 120, 6000]]);
    expect(inv.lines[0].description).toMatch(/Brake job – Front pads \(Sam\)$/);
    expect(inv.lines[1].description).not.toMatch(/\(/);

    // Names can be turned off
    await db.settings.put({ ...DEFAULT_SETTINGS, employeeOnInvoice: false, nextInvoiceSeq: 2 });
    await db.entries.add({ projectId: 10, start: at(19, 8), end: at(19, 9), note: '', invoiceId: null, employeeId: 2 });
    const id2 = await createInvoice({ clientId: 1, range: { from: null, to: null }, grouping: 'entry', taxRate: 0 });
    expect((await db.invoices.get(id2))!.lines[0].description).not.toMatch(/Ana/);
  });
});

describe('job and people reports', () => {
  const projects = new Map<number, Project>([[10, { id: 10, clientId: 1, name: 'Brake job', rate: null, archived: false, createdAt: 0 }], [20, { id: 20, clientId: 2, name: 'Fence repair', rate: 90, archived: false, createdAt: 0 }]]);
  const clients = new Map<number, Client>([[1, { id: 1, name: 'Ramirez', email: '', address: '', rate: 120, createdAt: 0 }], [2, { id: 2, name: 'Okafor', email: '', address: '', rate: 100, createdAt: 0 }]]);
  const employees = new Map<number, Employee>([[1, emp(1, 'Sam', 25)], [2, emp(2, 'Ana', 30)], [3, emp(3, 'Lee', null)]]);
  const entries = [
    { id: 1, projectId: 10, start: at(15, 8), end: at(15, 10), note: '', invoiceId: null, employeeId: 1 }, // Sam 2h on brakes
    { id: 2, projectId: 10, start: at(16, 8), end: at(16, 9, 30), note: '', invoiceId: null, employeeId: 2 }, // Ana 1.5h on brakes
    { id: 3, projectId: 20, start: at(16, 10), end: at(16, 14), note: 'a, "b"', invoiceId: 5, employeeId: 3 }, // Lee 4h on fence, no pay rate
    { id: 4, projectId: 20, start: at(17, 9), end: at(17, 10), note: '', invoiceId: null, employeeId: null }, // owner 1h on fence
    { id: 5, projectId: 10, start: at(25, 8), end: at(25, 9), note: '', invoiceId: null, employeeId: 1 } // outside the week
  ];
  const from = at(14, 0), to = at(21, 0);

  it('adds up hours, billable value and labor cost per job', () => {
    expect(jobReport(entries, projects, clients, employees, from, to)).toEqual([
      // fence: 5h billed at the project rate 90 = 450; labor unknown for Lee and the owner
      { projectId: 20, client: 'Okafor', project: 'Fence repair', minutes: 300, billCents: 45000, laborCents: 0, unpricedMinutes: 300 },
      // brakes: 3.5h at 120 = 420; labor 2h × 25 + 1.5h × 30 = 95
      { projectId: 10, client: 'Ramirez', project: 'Brake job', minutes: 210, billCents: 42000, laborCents: 9500, unpricedMinutes: 0 }
    ]);
  });

  it('adds up hours and labor per person', () => {
    expect(peopleReport(entries, employees, from, to).map(r => [r.name, r.minutes, r.laborCents])).toEqual([
      ['Lee', 240, 0], ['Sam', 120, 5000], ['Ana', 90, 4500], ['You', 60, 0]
    ]);
  });

  it('exports a timesheet CSV, quoting commas and quotes', () => {
    const csv = timesheetCsv(entries, projects, clients, employees, from, to).trim().split('\n');
    expect(csv[0]).toBe('Date,Employee,Start,End,Hours,Customer,Job,Note,Billed');
    expect(csv).toHaveLength(5);
    expect(csv[1]).toBe('2026-12-15,Sam,08:00,10:00,2.00,Ramirez,Brake job,,no');
    expect(csv[3]).toBe('2026-12-16,Lee,10:00,14:00,4.00,Okafor,Fence repair,"a, ""b""",yes');
  });
});

describe('PINs', () => {
  it('stores a salted hash and checks it', async () => {
    const salt = newSalt();
    const hash = await hashSecret('4821', salt);
    expect(hash).not.toContain('4821');
    expect(await checkSecret('4821', hash, salt)).toBe(true);
    expect(await checkSecret('4822', hash, salt)).toBe(false);
    expect(await checkSecret('4821', null, salt)).toBe(false);
    expect(await hashSecret('4821', newSalt())).not.toBe(hash); // same PIN, different salt
  });
  it('only accepts 4 digits', () => {
    expect(isPin('0420')).toBe(true);
    expect(['', '123', '12345', '12a4'].some(isPin)).toBe(false);
  });
  it('makes readable recovery codes and compares them loosely', () => {
    const c = newRecoveryCode();
    expect(c).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(normalizeCode(` ${c.toLowerCase().replace('-', ' ')} `)).toBe(normalizeCode(c));
  });
});

describe('backups', () => {
  it('still imports a backup made before employees existed', async () => {
    const v1 = { format: 'hourly-backup', version: 1, exportedAt: '2026-12-01T00:00:00Z', data: {
      clients: [{ id: 1, name: 'A', email: '', address: '', rate: 50, createdAt: 0 }], projects: [], entries: [], invoices: [], settings: [], timer: [] } };
    await restoreBackup(validateBackup(v1));
    expect(await db.employees.count()).toBe(0);
    expect(await db.clients.count()).toBe(1);
  });
});
