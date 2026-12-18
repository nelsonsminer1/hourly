import { db, type Client, type Employee, type Entry, type Invoice, type Project, type RunningTimer, type Settings } from '../db';

export const BACKUP_FORMAT = 'hourly-backup';
/** v2 added employees; v1 backups still import (as having none). */
export const BACKUP_VERSION = 2;

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  data: {
    clients: Client[];
    projects: Project[];
    entries: Entry[];
    invoices: Invoice[];
    settings: Settings[];
    timer: RunningTimer[];
    employees: Employee[];
  };
}

export async function exportBackup(): Promise<Backup> {
  return db.transaction('r', [db.clients, db.projects, db.entries, db.invoices, db.settings, db.timer, db.employees], async () => ({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    data: {
      clients: await db.clients.toArray(),
      projects: await db.projects.toArray(),
      entries: await db.entries.toArray(),
      invoices: await db.invoices.toArray(),
      settings: await db.settings.toArray(),
      timer: await db.timer.toArray(),
      employees: await db.employees.toArray()
    }
  }));
}

/** Checks a parsed file is a backup this app can restore. Throws a readable message if not. */
export function validateBackup(x: unknown): Backup {
  const b = x as Backup;
  if (!b || typeof b !== 'object' || b.format !== BACKUP_FORMAT) throw new Error('This file isn’t an Hourly backup.');
  if (typeof b.version !== 'number' || b.version > BACKUP_VERSION) throw new Error('This backup is from a newer version of the app.');
  const d = b.data;
  for (const k of ['clients', 'projects', 'entries', 'invoices'] as const) {
    if (!d || !Array.isArray(d[k])) throw new Error(`The backup is missing its ${k}.`);
    if (d[k].some((r: { id?: unknown }) => typeof r?.id !== 'number')) throw new Error(`Some ${k} in the backup are damaged.`);
  }
  if (d.entries.some(e => typeof e.start !== 'number' || typeof e.end !== 'number')) throw new Error('Some time entries in the backup are damaged.');
  const employees = Array.isArray(d.employees) ? d.employees : [];
  if (employees.some(e => typeof e?.id !== 'number' || typeof e.name !== 'string')) throw new Error('Some employees in the backup are damaged.');
  return { ...b, data: { ...d, settings: Array.isArray(d.settings) ? d.settings : [], timer: Array.isArray(d.timer) ? d.timer : [], employees } };
}

/** Replaces everything on this device with the backup's contents. */
export async function restoreBackup(b: Backup): Promise<void> {
  await db.transaction('rw', [db.clients, db.projects, db.entries, db.invoices, db.settings, db.timer, db.employees], async () => {
    await Promise.all([db.clients.clear(), db.projects.clear(), db.entries.clear(), db.invoices.clear(), db.settings.clear(), db.timer.clear(), db.employees.clear()]);
    await db.clients.bulkAdd(b.data.clients);
    await db.projects.bulkAdd(b.data.projects);
    await db.entries.bulkAdd(b.data.entries);
    await db.invoices.bulkAdd(b.data.invoices);
    if (b.data.settings.length) await db.settings.bulkPut(b.data.settings);
    if (b.data.timer.length) await db.timer.bulkPut(b.data.timer);
    if (b.data.employees.length) await db.employees.bulkAdd(b.data.employees);
  });
}
