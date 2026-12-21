import type { Client, Entry, Grouping, InvoiceItem, InvoiceLine, Project } from '../db';
import { amountCents, hoursFromMinutes, taxCents } from './money';
import { entryMinutes, localDate, prettyDate } from './time';

export function effectiveRate(project: Pick<Project, 'rate'> | undefined, client: Pick<Client, 'rate'> | undefined): number {
  if (project && project.rate != null && !Number.isNaN(project.rate)) return project.rate;
  return client?.rate ?? 0;
}

export function formatInvoiceNumber(prefix: string, seq: number): string {
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

export interface Range {
  /** YYYY-MM-DD inclusive, or null for "all unbilled" */
  from: string | null;
  to: string | null;
}

/**
 * Unbilled entries for a client's projects whose start date falls in the range.
 * Entries that round to 0 minutes (a timer stopped within seconds) are left off,
 * so they never print as 0.00-hour lines.
 */
export function selectBillable(entries: Entry[], projectIds: Set<number>, range: Range): Entry[] {
  return entries
    .filter(e => e.invoiceId == null && projectIds.has(e.projectId) && entryMinutes(e) > 0)
    .filter(e => {
      const d = localDate(e.start);
      return (!range.from || d >= range.from) && (!range.to || d <= range.to);
    })
    .sort((a, b) => a.start - b.start);
}

export interface Totals {
  lines: InvoiceLine[];
  hours: number;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
}

/**
 * Invoice lines for the chosen entries. With `employeeNames`, per-entry lines also say who did the work.
 */
export function buildLines(entries: Entry[], projects: Map<number, Project>, client: Client, grouping: Grouping, employeeNames?: Map<number, string>): InvoiceLine[] {
  if (grouping === 'entry') {
    return entries.map(e => {
      const p = projects.get(e.projectId);
      const rate = effectiveRate(p, client);
      const hours = hoursFromMinutes(entryMinutes(e));
      const what = [p?.name, e.note].filter(Boolean).join(' – ');
      const who = e.employeeId != null ? employeeNames?.get(e.employeeId) : undefined;
      return { description: `${prettyDate(localDate(e.start))} · ${what || 'Professional services'}${who ? ` (${who})` : ''}`, hours, rate, amountCents: amountCents(hours, rate), entryIds: [e.id!] };
    });
  }
  // One line per project (and per rate, in case a project's rate changed)
  const groups = new Map<string, { project?: Project; rate: number; minutes: number; ids: number[]; first: number; last: number; notes: string[] }>();
  for (const e of entries) {
    const p = projects.get(e.projectId);
    const rate = effectiveRate(p, client);
    const key = `${e.projectId}|${rate}`;
    const g = groups.get(key) ?? { project: p, rate, minutes: 0, ids: [], first: e.start, last: e.start, notes: [] };
    const note = e.note?.trim();
    if (note && !g.notes.includes(note)) g.notes.push(note); // each different note once, in date order
    g.minutes += entryMinutes(e);
    g.ids.push(e.id!);
    g.first = Math.min(g.first, e.start);
    g.last = Math.max(g.last, e.start);
    groups.set(key, g);
  }
  return [...groups.values()].map(g => {
    const hours = hoursFromMinutes(g.minutes);
    const a = prettyDate(localDate(g.first)), b = prettyDate(localDate(g.last));
    return {
      description: `${g.project?.name ?? 'Professional services'} (${a === b ? a : `${a} – ${b}`})${g.notes.length ? `: ${g.notes.join('; ')}` : ''}`,
      hours, rate: g.rate, amountCents: amountCents(hours, g.rate), entryIds: g.ids
    };
  });
}

/** Totals for the time lines plus any fixed-cost items (goods etc.), with tax on the lot. */
export function totals(lines: InvoiceLine[], taxRatePercent: number, items: Pick<InvoiceItem, 'amountCents'>[] = []): Totals {
  const subtotal = lines.reduce((s, l) => s + l.amountCents, 0) + items.reduce((s, i) => s + i.amountCents, 0);
  const tax = taxCents(subtotal, taxRatePercent);
  return {
    lines,
    hours: Math.round(lines.reduce((s, l) => s + l.hours, 0) * 100) / 100,
    subtotalCents: subtotal,
    taxCents: tax,
    totalCents: subtotal + tax
  };
}
