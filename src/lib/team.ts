import type { Client, Employee, Entry, Project } from '../db';
import { effectiveRate } from './invoice';
import { amountCents, hoursFromMinutes } from './money';
import { entryMinutes, localDate, localTime } from './time';

export interface JobRow {
  projectId: number;
  client: string;
  project: string;
  minutes: number;
  /** What the time is worth at the job's billing rate */
  billCents: number;
  /** What you paid for it, from employees' pay rates */
  laborCents: number;
  /** Minutes with no pay rate known (your own time, or employees without a rate) */
  unpricedMinutes: number;
}

export interface PersonRow {
  employeeId: number | null;
  name: string;
  minutes: number;
  laborCents: number;
}

const inRange = (e: Entry, from: number, to: number) => e.start >= from && e.start < to && e.end > e.start;

/** Hours, billable value and labor cost per job (project) for entries starting in [from, to). */
export function jobReport(entries: Entry[], projects: Map<number, Project>, clients: Map<number, Client>, employees: Map<number, Employee>, from: number, to: number): JobRow[] {
  const rows = new Map<number, JobRow>();
  for (const e of entries) {
    if (!inRange(e, from, to)) continue;
    const p = projects.get(e.projectId);
    const c = p ? clients.get(p.clientId) : undefined;
    const row = rows.get(e.projectId) ?? { projectId: e.projectId, client: c?.name ?? '—', project: p?.name ?? 'Deleted project', minutes: 0, billCents: 0, laborCents: 0, unpricedMinutes: 0 };
    const m = entryMinutes(e);
    const h = hoursFromMinutes(m);
    row.minutes += m;
    row.billCents += amountCents(h, effectiveRate(p, c));
    const pay = e.employeeId != null ? employees.get(e.employeeId)?.payRate : null;
    if (pay != null) row.laborCents += amountCents(h, pay);
    else row.unpricedMinutes += m;
    rows.set(e.projectId, row);
  }
  return [...rows.values()].sort((a, b) => b.minutes - a.minutes);
}

/** Hours and labor cost per person (null = you) for entries starting in [from, to). */
export function peopleReport(entries: Entry[], employees: Map<number, Employee>, from: number, to: number, ownerName = 'You'): PersonRow[] {
  const rows = new Map<number | null, PersonRow>();
  for (const e of entries) {
    if (!inRange(e, from, to)) continue;
    const id = e.employeeId ?? null;
    const emp = id != null ? employees.get(id) : undefined;
    const row = rows.get(id) ?? { employeeId: id, name: id == null ? ownerName : emp?.name ?? 'Removed employee', minutes: 0, laborCents: 0 };
    const m = entryMinutes(e);
    row.minutes += m;
    if (emp?.payRate != null) row.laborCents += amountCents(hoursFromMinutes(m), emp.payRate);
    rows.set(id, row);
  }
  return [...rows.values()].sort((a, b) => b.minutes - a.minutes);
}

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** One row per entry, oldest first: for payroll or a spreadsheet. */
export function timesheetCsv(entries: Entry[], projects: Map<number, Project>, clients: Map<number, Client>, employees: Map<number, Employee>, from: number, to: number, ownerName = 'You'): string {
  const head = ['Date', 'Employee', 'Start', 'End', 'Hours', 'Customer', 'Job', 'Note', 'Billed'];
  const rows = entries.filter(e => inRange(e, from, to)).sort((a, b) => a.start - b.start).map(e => {
    const p = projects.get(e.projectId);
    const who = e.employeeId != null ? employees.get(e.employeeId)?.name ?? 'Removed employee' : ownerName;
    return [localDate(e.start), who, localTime(e.start), localTime(e.end), hoursFromMinutes(entryMinutes(e)).toFixed(2),
      (p && clients.get(p.clientId)?.name) ?? '', p?.name ?? '', e.note, e.invoiceId != null ? 'yes' : 'no'];
  });
  return [head, ...rows].map(r => r.map(csvCell).join(',')).join('\n') + '\n';
}
