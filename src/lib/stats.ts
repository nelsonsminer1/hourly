import type { Client, Entry, Invoice, Project } from '../db';
import { effectiveRate } from './invoice';
import { amountCents, hoursFromMinutes } from './money';
import { entryMinutes } from './time';

export interface Sum { minutes: number; cents: number }

/** Hours and earnings for entries starting in [from, to) */
export function sumEntries(entries: Entry[], from: number, to: number, projects: Map<number, Project>, clients: Map<number, Client>): Sum {
  let minutes = 0, cents = 0;
  for (const e of entries) {
    if (e.start < from || e.start >= to || e.end <= e.start) continue;
    const p = projects.get(e.projectId);
    const m = entryMinutes(e);
    minutes += m;
    cents += amountCents(hoursFromMinutes(m), effectiveRate(p, p ? clients.get(p.clientId) : undefined));
  }
  return { minutes, cents };
}

export function invoiceTotals(invoices: Invoice[]) {
  const by = (s: Invoice['status']) => invoices.filter(i => i.status === s);
  const sum = (xs: Invoice[]) => xs.reduce((t, i) => t + i.totalCents, 0);
  return { unpaidCents: sum(by('sent')), unpaidCount: by('sent').length, draftCents: sum(by('draft')), draftCount: by('draft').length };
}
