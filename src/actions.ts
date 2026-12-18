import { db, getSettings, timerKey, type Entry, type Grouping, type Invoice, type InvoiceItem, type InvoiceStatus } from './db';
import { buildLines, formatInvoiceNumber, selectBillable, totals, type Range } from './lib/invoice';
import { taxCents } from './lib/money';
import { addDays, entryMinutes, localDate, startOfWeek, today, weekSaturday, workWeek } from './lib/time';

export async function startTimer(projectId: number | null, note: string, employeeId: number | null = null) {
  await db.timer.put({ id: timerKey(employeeId), employeeId, projectId, note, startedAt: Date.now() });
}

/**
 * Stops a person's timer (yours by default) and saves its time.
 * A timer that was paused saves one entry per stretch worked, so breaks are never billed.
 * Returns the new entries (empty if nothing was running or no job was chosen).
 */
export async function stopTimerEntries(employeeId: number | null = null): Promise<Entry[]> {
  return db.transaction('rw', db.timer, db.entries, async () => {
    const key = timerKey(employeeId);
    const t = await db.timer.get(key);
    if (!t) return [];
    await db.timer.delete(key);
    if (t.projectId == null) return [];
    const now = Date.now();
    const stretches = [...(t.segments ?? [])];
    if (t.pausedAt == null) stretches.push({ start: t.startedAt, end: now });
    // Keep a stretch if it is the only one, or long enough to count (a pause tapped by mistake leaves a few seconds).
    const keep = stretches.filter((x, _, all) => x.end > x.start && (all.length === 1 || x.end - x.start >= 30_000));
    const out: Entry[] = [];
    for (const x of keep) {
      const e: Entry = { projectId: t.projectId, start: x.start, end: x.end, note: t.note.trim(), invoiceId: null, employeeId };
      out.push({ ...e, id: await db.entries.add(e) });
    }
    return out;
  });
}

/** Like stopTimerEntries, but returns just the last entry saved (or null). */
export async function stopTimer(employeeId: number | null = null): Promise<Entry | null> {
  const es = await stopTimerEntries(employeeId);
  return es[es.length - 1] ?? null;
}

/** Pauses a running timer: the clock stands still and the time so far is kept. */
export async function pauseTimer(employeeId: number | null = null) {
  await db.transaction('rw', db.timer, async () => {
    const key = timerKey(employeeId);
    const t = await db.timer.get(key);
    if (!t || t.pausedAt != null) return;
    const now = Date.now();
    await db.timer.put({ ...t, pausedAt: now, segments: [...(t.segments ?? []), { start: t.startedAt, end: now }] });
  });
}

/** Carries on after a pause. */
export async function resumeTimer(employeeId: number | null = null) {
  await db.transaction('rw', db.timer, async () => {
    const key = timerKey(employeeId);
    const t = await db.timer.get(key);
    if (!t || t.pausedAt == null) return;
    await db.timer.put({ ...t, pausedAt: null, startedAt: Date.now() });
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

/**
 * Deletes an invoice and returns its hours to unbilled, and deletes its receipt photos.
 * For a weekly invoice, that week is not put on a weekly invoice again, so its time can be invoiced by hand.
 */
export async function deleteInvoice(id: number) {
  await db.transaction('rw', [db.invoices, db.entries, db.receipts, db.settings], async () => {
    const inv = await db.invoices.get(id);
    await db.entries.where('invoiceId').equals(id).modify({ invoiceId: null });
    await db.receipts.where('invoiceId').equals(id).delete();
    await db.invoices.delete(id);
    if (inv?.week) {
      const s = await getSettings();
      const key = `${inv.clientId}|${inv.week}`;
      if (!s.weeklySkip.includes(key)) await db.settings.put({ ...s, weeklySkip: [...s.weeklySkip, key] });
    }
  });
}

/* ---- fixed-cost items (goods, materials…) ---- */

export interface ItemInput {
  description: string;
  amountCents: number;
  /** undefined = keep the current photo; null = remove it; an object = new photo */
  receipt?: { image: string; w: number; h: number } | null;
}

/** Recomputes an invoice's totals after its items change. */
function withTotals(inv: Invoice, items: InvoiceItem[]): Partial<Invoice> {
  const t = totals(inv.lines, inv.taxRate, items);
  return { items, subtotalCents: t.subtotalCents, taxCents: t.taxCents, totalCents: t.totalCents };
}

/** Adds an item to an invoice (itemId = null) or changes one, saving any receipt photo with it. */
export async function saveInvoiceItem(invoiceId: number, itemId: string | null, input: ItemInput) {
  await db.transaction('rw', db.invoices, db.receipts, async () => {
    const inv = await db.invoices.get(invoiceId);
    if (!inv) throw new Error('That invoice no longer exists.');
    const items = [...(inv.items ?? [])];
    const old = itemId ? items.find(i => i.id === itemId) : undefined;
    let receiptId = old?.receiptId ?? null;
    if (input.receipt !== undefined) {
      if (receiptId != null) await db.receipts.delete(receiptId);
      receiptId = input.receipt ? ((await db.receipts.add({ invoiceId, ...input.receipt, createdAt: Date.now() })) as number) : null;
    }
    const item: InvoiceItem = { id: old?.id ?? `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, description: input.description.trim() || 'Goods', amountCents: Math.round(input.amountCents), receiptId };
    if (old) items[items.indexOf(old)] = item;
    else items.push(item);
    await db.invoices.update(invoiceId, withTotals(inv, items));
  });
}

export async function removeInvoiceItem(invoiceId: number, itemId: string) {
  await db.transaction('rw', db.invoices, db.receipts, async () => {
    const inv = await db.invoices.get(invoiceId);
    const item = inv?.items?.find(i => i.id === itemId);
    if (!inv || !item) return;
    if (item.receiptId != null) await db.receipts.delete(item.receiptId);
    await db.invoices.update(invoiceId, withTotals(inv, inv.items!.filter(i => i !== item)));
  });
}

/* ---- weekly invoices ---- */

const sameJSON = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Keeps one draft invoice per client per Monday–Saturday week, holding all of that week's time.
 * Safe to run any number of times: it only writes when something changed.
 *  - Time from a week whose invoice is already sent or paid stays unbilled (invoice it by hand).
 *  - Sunday time and time from before weekly invoicing was turned on also stay unbilled.
 *  - A weekly draft follows edits: changed, moved or deleted entries update it.
 */
export async function syncWeeklyInvoices(now: number = Date.now()): Promise<void> {
  await db.transaction('rw', [db.clients, db.projects, db.entries, db.invoices, db.settings, db.employees, db.receipts], async () => {
    let s = await getSettings();
    if (!s.weeklyInvoices) return;
    if (!s.weeklyFrom) {
      s = { ...s, weeklyFrom: localDate(startOfWeek(now)) };
      await db.settings.put(s);
    }
    const from = s.weeklyFrom!;
    const clients = new Map((await db.clients.toArray()).map(c => [c.id!, c]));
    const projects = new Map((await db.projects.toArray()).map(p => [p.id!, p]));
    const invoices = await db.invoices.toArray();
    const invById = new Map(invoices.map(i => [i.id!, i]));
    const names = s.employeeOnInvoice ? new Map((await db.employees.toArray()).map(e => [e.id!, e.name])) : undefined;

    // The weekly invoice for each "clientId|monday" (a draft one wins if somehow there are two).
    const byKey = new Map<string, Invoice>();
    for (const i of invoices) {
      if (!i.week) continue;
      const k = `${i.clientId}|${i.week}`;
      if (!byKey.has(k) || i.status === 'draft') byKey.set(k, i);
    }
    const isLive = (i: Invoice | undefined) => !!i?.week && i.status === 'draft';

    // Work out where each unbilled (or weekly-draft) entry belongs now.
    const groups = new Map<string, Entry[]>();
    const release: number[] = [];
    for (const e of await db.entries.toArray()) {
      const onLive = e.invoiceId != null && isLive(invById.get(e.invoiceId));
      if (e.invoiceId != null && !onLive) continue; // billed on a normal or sent invoice: leave it alone
      const clientId = projects.get(e.projectId)?.clientId;
      const week = workWeek(e.start);
      const k = `${clientId}|${week}`;
      const existing = byKey.get(k);
      const ok = clientId != null && clients.has(clientId) && week != null && entryMinutes(e) > 0
        && (existing ? existing.status === 'draft' : week >= from && !s.weeklySkip.includes(k));
      if (ok) groups.set(k, [...(groups.get(k) ?? []), e]);
      else if (onLive) release.push(e.id!);
    }
    for (const [k, i] of byKey) if (isLive(i) && !groups.has(k)) groups.set(k, []);

    let seq = Math.max(s.nextInvoiceSeq, ...invoices.map(i => i.seq + 1));
    const firstSeq = seq;
    for (const [k, es] of groups) {
      es.sort((a, b) => a.start - b.start);
      const [cid, week] = k.split('|');
      const client = clients.get(Number(cid));
      let inv = byKey.get(k);
      if (!client) continue;
      if (!inv && !es.length) continue;
      if (inv && !es.length && !inv.items?.length) {
        // Nothing left on this week's draft: remove it rather than keep an empty invoice.
        await db.receipts.where('invoiceId').equals(inv.id!).delete();
        await db.invoices.delete(inv.id!);
        continue;
      }
      const lines = buildLines(es, projects, client, s.grouping, names);
      const entryIds = es.map(e => e.id!);
      const snapshot = { name: client.name, email: client.email, address: client.address };
      if (!inv) {
        const issue = weekSaturday(week);
        const t = totals(lines, s.taxRate);
        inv = {
          number: formatInvoiceNumber(s.invoicePrefix, seq), seq, clientId: client.id!, client: snapshot,
          issueDate: issue, dueDate: addDays(issue, s.paymentTermsDays), periodFrom: week, periodTo: weekSaturday(week),
          lines, subtotalCents: t.subtotalCents, taxRate: s.taxRate, taxCents: t.taxCents, totalCents: t.totalCents,
          status: 'draft', entryIds, notes: s.invoiceNotes, createdAt: Date.now(), sentAt: null, paidAt: null, items: [], week
        };
        inv.id = (await db.invoices.add(inv)) as number;
        seq++;
      } else {
        const t = totals(lines, inv.taxRate, inv.items);
        const next = { client: snapshot, lines, entryIds, subtotalCents: t.subtotalCents, taxCents: t.taxCents, totalCents: t.totalCents };
        const cur = { client: inv.client, lines: inv.lines, entryIds: inv.entryIds, subtotalCents: inv.subtotalCents, taxCents: inv.taxCents, totalCents: inv.totalCents };
        if (!sameJSON(next, cur)) await db.invoices.update(inv.id!, next);
      }
      const id = inv.id!;
      const move = es.filter(e => e.invoiceId !== id).map(e => e.id!);
      if (move.length) await db.entries.where('id').anyOf(move).modify({ invoiceId: id });
    }
    if (release.length) await db.entries.where('id').anyOf(release).modify({ invoiceId: null });
    if (seq !== firstSeq) await db.settings.put({ ...(await getSettings()), nextInvoiceSeq: seq });
  });
}
