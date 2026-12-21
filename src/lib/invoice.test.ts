import { describe, expect, it } from 'vitest';
import type { Client, Entry, Project } from '../db';
import { buildLines, effectiveRate, formatInvoiceNumber, selectBillable, totals } from './invoice';
import { amountCents, hoursFromMinutes, taxCents } from './money';

const at = (d: number, h: number, mi = 0) => new Date(2026, 11, d, h, mi).getTime();
const client: Client = { id: 1, name: 'Acme', email: '', address: '', rate: 85, createdAt: 0 };
const web: Project = { id: 10, clientId: 1, name: 'Website', rate: null, archived: false, createdAt: 0 };
const seo: Project = { id: 11, clientId: 1, name: 'SEO audit', rate: 120, archived: false, createdAt: 0 };
const projects = new Map([[10, web], [11, seo]]);
const e = (id: number, projectId: number, day: number, h: number, minutes: number, invoiceId: number | null = null, note = ''): Entry =>
  ({ id, projectId, start: at(day, h), end: at(day, h) + minutes * 60_000, note, invoiceId });

describe('money', () => {
  it('converts minutes to hours at 2 decimals', () => {
    expect(hoursFromMinutes(90)).toBe(1.5);
    expect(hoursFromMinutes(20)).toBe(0.33);
    expect(hoursFromMinutes(40)).toBe(0.67);
    expect(hoursFromMinutes(1)).toBe(0.02);
  });
  it('prices exactly what the invoice shows: hours (2 dp) × rate, in whole cents', () => {
    expect(amountCents(1.5, 85)).toBe(12750);
    expect(amountCents(0.33, 85)).toBe(2805); // 0.33 × 85 = 28.05
    expect(amountCents(0.67, 92.5)).toBe(6198); // 61.975 -> 61.98
    expect(amountCents(0.1, 0.3)).toBe(3); // no 0.1 × 0.3 float drift
    expect(amountCents(2, 0)).toBe(0);
  });
  it('computes tax on the subtotal in cents', () => {
    expect(taxCents(10000, 8.25)).toBe(825);
    expect(taxCents(12345, 7.5)).toBe(926); // 925.875 -> 926
    expect(taxCents(12345, 0)).toBe(0);
  });
});

describe('rates', () => {
  it('uses the project rate when set, else the client rate', () => {
    expect(effectiveRate(seo, client)).toBe(120);
    expect(effectiveRate(web, client)).toBe(85);
    expect(effectiveRate({ rate: 0 }, client)).toBe(0); // a 0 override is a real override (pro bono)
  });
});

describe('invoice numbers', () => {
  it('pads to four digits and keeps growing past 9999', () => {
    expect(formatInvoiceNumber('INV-', 1)).toBe('INV-0001');
    expect(formatInvoiceNumber('INV-', 42)).toBe('INV-0042');
    expect(formatInvoiceNumber('INV-', 12345)).toBe('INV-12345');
  });
});

describe('selecting time to bill', () => {
  const entries = [
    e(1, 10, 1, 9, 60),
    e(2, 10, 5, 9, 30),
    e(3, 11, 10, 9, 45),
    e(4, 10, 12, 9, 60, 99), // already billed
    e(5, 99, 12, 9, 60), // another client's project
    { ...e(6, 10, 15, 9, 0) }, // zero length
    { ...e(7, 10, 16, 9, 0), end: at(16, 9) + 20_000 } // timer stopped after 20 seconds
  ];
  const ids = new Set([10, 11]);
  it('"all unbilled" takes every unbilled entry for the client, oldest first', () => {
    expect(selectBillable(entries, ids, { from: null, to: null }).map(x => x.id)).toEqual([1, 2, 3]);
  });
  it('a date range includes both end days', () => {
    expect(selectBillable(entries, ids, { from: '2026-12-05', to: '2026-12-10' }).map(x => x.id)).toEqual([2, 3]);
  });
  it('never picks entries that are already on an invoice', () => {
    expect(selectBillable(entries, ids, { from: null, to: null }).some(x => x.invoiceId != null)).toBe(false);
  });
});

describe('building an invoice', () => {
  const entries = [e(1, 10, 1, 9, 90, null, 'Homepage'), e(2, 10, 2, 9, 20), e(3, 11, 3, 9, 45)];

  it('one line per entry: hours × rate, subtotal, tax, total', () => {
    const lines = buildLines(entries, projects, client, 'entry');
    expect(lines.map(l => [l.hours, l.rate, l.amountCents])).toEqual([[1.5, 85, 12750], [0.33, 85, 2805], [0.75, 120, 9000]]);
    expect(lines[0].description).toContain('Website – Homepage');
    const t = totals(lines, 8.25);
    expect(t.subtotalCents).toBe(24555); // 127.50 + 28.05 + 90.00
    expect(t.taxCents).toBe(2026); // 245.55 × 8.25% = 20.258 -> 20.26
    expect(t.totalCents).toBe(26581);
    expect(t.hours).toBe(2.58);
  });

  it('one line per project sums minutes before rounding', () => {
    const lines = buildLines(entries, projects, client, 'project');
    expect(lines.map(l => [l.description.split(' (')[0], l.hours, l.amountCents, l.entryIds])).toEqual([
      ['Website', 1.83, 15555, [1, 2]], // 110 min = 1.83 h × 85
      ['SEO audit', 0.75, 9000, [3]]
    ]);
    expect(totals(lines, 0)).toMatchObject({ subtotalCents: 24555, taxCents: 0, totalCents: 24555 });
  });

  it('per-project lines list each entry’s note once', () => {
    const withNotes = [
      { id: 1, projectId: 10, start: new Date(2026, 11, 14, 9).getTime(), end: new Date(2026, 11, 14, 10).getTime(), note: 'Cabinets', invoiceId: null },
      { id: 2, projectId: 10, start: new Date(2026, 11, 15, 9).getTime(), end: new Date(2026, 11, 15, 10).getTime(), note: ' Trim ', invoiceId: null },
      { id: 3, projectId: 10, start: new Date(2026, 11, 16, 9).getTime(), end: new Date(2026, 11, 16, 10).getTime(), note: 'Cabinets', invoiceId: null },
      { id: 4, projectId: 10, start: new Date(2026, 11, 17, 9).getTime(), end: new Date(2026, 11, 17, 10).getTime(), note: '', invoiceId: null }
    ];
    const [line] = buildLines(withNotes, projects, client, 'project');
    expect(line.description).toMatch(/^Website \(.+\): Cabinets; Trim$/);
    expect(buildLines(withNotes.slice(3), projects, client, 'project')[0].description).not.toMatch(/:/);
  });

  it('every line amount equals its shown hours × shown rate', () => {
    for (const g of ['entry', 'project'] as const)
      for (const l of buildLines(entries, projects, client, g)) expect(l.amountCents).toBe(Math.round(l.hours * l.rate * 100));
  });

  it('an empty selection totals zero', () => {
    expect(totals([], 10)).toMatchObject({ subtotalCents: 0, taxCents: 0, totalCents: 0, hours: 0 });
  });
});
