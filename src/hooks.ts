import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect } from 'react';
import { syncWeeklyInvoices } from './actions';
import { db, DEFAULT_SETTINGS, type Client, type Employee, type Project, type Settings } from './db';

export function useSettings(): Settings {
  return useLiveQuery(async () => ({ ...DEFAULT_SETTINGS, ...((await db.settings.get('app')) ?? {}) }), [], DEFAULT_SETTINGS);
}

export function useClientsProjects() {
  return useLiveQuery(async () => {
    const clients = (await db.clients.toArray()).sort((a, b) => a.name.localeCompare(b.name));
    const projects = (await db.projects.toArray()).sort((a, b) => a.name.localeCompare(b.name));
    return {
      clients,
      projects,
      clientMap: new Map<number, Client>(clients.map(c => [c.id!, c])),
      projectMap: new Map<number, Project>(projects.map(p => [p.id!, p]))
    };
  }, [], { clients: [], projects: [], clientMap: new Map<number, Client>(), projectMap: new Map<number, Project>() });
}

/** Settings, or undefined while they are still loading (so shop mode never flashes the unlocked app). */
export function useSettingsLoaded(): Settings | undefined {
  return useLiveQuery(async () => ({ ...DEFAULT_SETTINGS, ...((await db.settings.get('app')) ?? {}) }), []);
}

export function useEmployees() {
  return useLiveQuery(async () => {
    const employees = (await db.employees.toArray()).sort((a, b) => a.name.localeCompare(b.name));
    return { employees, employeeMap: new Map<number, Employee>(employees.map(e => [e.id!, e])) };
  }, [], { employees: [] as Employee[], employeeMap: new Map<number, Employee>() });
}

/**
 * Keeps the weekly invoices up to date: whenever time, projects, clients or invoices change,
 * each client's Monday–Saturday time is gathered onto that week's draft invoice.
 */
export function useWeeklyInvoices() {
  const signature = useLiveQuery(async () => {
    const [entries, projects, clients, invoices, s, employees] = await Promise.all([
      db.entries.toArray(), db.projects.toArray(), db.clients.toArray(), db.invoices.toArray(), db.settings.get('app'), db.employees.toArray()
    ]);
    if (s && s.weeklyInvoices === false) return 'off';
    return JSON.stringify([
      entries.map(e => [e.id, e.projectId, e.start, e.end, e.note, e.invoiceId, e.employeeId]),
      projects.map(p => [p.id, p.clientId, p.name, p.rate]),
      clients.map(c => [c.id, c.name, c.email, c.address, c.rate]),
      invoices.map(i => [i.id, i.status, i.week, i.taxRate, i.items?.length]),
      s && [s.weeklyFrom, s.weeklySkip, s.grouping, s.employeeOnInvoice],
      employees.map(e => [e.id, e.name])
    ]);
  }, []);
  useEffect(() => {
    if (signature === undefined || signature === 'off') return;
    // One sync at a time; a change during a sync runs another afterwards.
    syncing = syncing.then(() => syncWeeklyInvoices()).catch(e => console.error('Weekly invoices', e));
  }, [signature]);
}
let syncing: Promise<void> = Promise.resolve();
