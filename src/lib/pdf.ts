import { jsPDF } from 'jspdf';
import type { Invoice, Receipt, Settings } from '../db';
import { formatMoney } from './money';
import { prettyDate } from './time';

// The built-in PDF fonts only cover Latin-1; drop anything else rather than print garbage.
const clean = (s: string | null | undefined) =>
  String(s ?? '').replace(/[\u2013\u2014]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u202F\u2009]/g, ' ').replace(/[^\x20-\x7E\n\u00A0-\u00FF\u20AC]/g, '');

/**
 * Builds the invoice PDF synchronously, so it can be shared within the same tap on iOS.
 * Receipt photos for the invoice's items go on pages at the end.
 */
export function invoicePdf(inv: Invoice, s: Settings, receipts: Receipt[] = []): Blob {
  const doc = new jsPDF({ unit: 'pt', format: 'letter', compress: true });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 54;
  const money = (c: number) => clean(formatMoney(c, s.currency));
  let y = M;

  doc.setFillColor(10, 88, 255);
  doc.rect(M, y, W - 2 * M, 5, 'F');
  y += 24;

  let headerBottom = y;
  if (s.logo && s.logoW && s.logoH) {
    const maxW = 140, maxH = 56;
    const k = Math.min(maxW / s.logoW, maxH / s.logoH);
    const w = s.logoW * k, h = s.logoH * k;
    try { doc.addImage(s.logo, 'PNG', M, y, w, h, 'logo', 'FAST'); } catch { /* ignore a bad logo */ }
    headerBottom = y + h + 14;
  }
  let fy = headerBottom + 10;
  doc.setFont('helvetica', 'bold').setFontSize(16).text(clean(s.businessName || 'Your business'), M, fy);
  doc.setFont('helvetica', 'normal').setFontSize(10);
  const from = doc.splitTextToSize(clean([s.address, s.email, s.phone].filter(Boolean).join('\n')), 250);
  fy += 15;
  doc.text(from, M, fy);
  fy += from.length * 12;

  doc.setFont('helvetica', 'bold').setFontSize(28).text('INVOICE', W - M, y + 26, { align: 'right' });
  doc.setFont('helvetica', 'normal').setFontSize(11).text(clean(inv.number), W - M, y + 44, { align: 'right' });

  y = Math.max(fy, y + 60) + 22;
  const cols = [M, M + 215, M + 320, M + 420];
  doc.setFont('helvetica', 'bold').setFontSize(8).setTextColor(100);
  ['BILL TO', 'ISSUED', 'DUE', 'AMOUNT DUE'].forEach((t, i) => doc.text(t, cols[i], y));
  doc.setTextColor(0).setFontSize(10);
  y += 14;
  const to = doc.splitTextToSize(clean([inv.client.name, inv.client.address, inv.client.email].filter(Boolean).join('\n')), 200);
  doc.setFont('helvetica', 'normal').text(to, cols[0], y);
  doc.text(prettyDate(inv.issueDate), cols[1], y);
  doc.text(prettyDate(inv.dueDate), cols[2], y);
  doc.setFont('helvetica', 'bold').text(money(inv.totalCents), cols[3], y);
  y += Math.max(1, to.length) * 12 + 26;

  const head = () => {
    doc.setFont('helvetica', 'bold').setFontSize(8).setTextColor(100);
    doc.text('DESCRIPTION', M, y);
    doc.text('HOURS', W - M - 190, y, { align: 'right' });
    doc.text('RATE', W - M - 100, y, { align: 'right' });
    doc.text('AMOUNT', W - M, y, { align: 'right' });
    doc.setTextColor(0);
    y += 6;
    doc.setLineWidth(1.2).setDrawColor(0).line(M, y, W - M, y);
    y += 15;
    doc.setFont('helvetica', 'normal').setFontSize(10);
  };
  head();
  for (const l of inv.lines) {
    const d = doc.splitTextToSize(clean(l.description), W - 2 * M - 230);
    if (y + d.length * 12 > H - M - 30) { doc.addPage(); y = M; head(); }
    doc.text(d, M, y);
    doc.text(l.hours.toFixed(2), W - M - 190, y, { align: 'right' });
    doc.text(money(Math.round(l.rate * 100)), W - M - 100, y, { align: 'right' });
    doc.text(money(l.amountCents), W - M, y, { align: 'right' });
    y += (d.length - 1) * 12 + 8;
    doc.setLineWidth(0.5).setDrawColor(210).line(M, y, W - M, y);
    y += 15;
  }
  for (const it of inv.items ?? []) {
    const d = doc.splitTextToSize(clean(it.description + (it.receiptId != null ? ' (receipt attached)' : '')), W - 2 * M - 230);
    if (y + d.length * 12 > H - M - 30) { doc.addPage(); y = M; head(); }
    doc.text(d, M, y);
    doc.text(money(it.amountCents), W - M, y, { align: 'right' });
    y += (d.length - 1) * 12 + 8;
    doc.setLineWidth(0.5).setDrawColor(210).line(M, y, W - M, y);
    y += 15;
  }

  if (y > H - M - 150) { doc.addPage(); y = M; }
  y += 4;
  const tx = W - M - 210;
  const row = (label: string, value: string, big = false) => {
    doc.setFont('helvetica', big ? 'bold' : 'normal').setFontSize(big ? 14 : 10);
    doc.text(label, tx, y);
    doc.text(value, W - M, y, { align: 'right' });
    y += big ? 20 : 16;
  };
  const hours = inv.lines.reduce((t, l) => t + l.hours, 0);
  row(hours > 0 ? `Subtotal (${hours.toFixed(2)} hrs)` : 'Subtotal', money(inv.subtotalCents));
  if (inv.taxRate) row(`Tax (${inv.taxRate}%)`, money(inv.taxCents));
  doc.setLineWidth(2).setDrawColor(0).line(tx, y - 8, W - M, y - 8);
  y += 10;
  row('Total due', money(inv.totalCents), true);
  y += 14;

  for (const [title, body] of [['Payment details', s.paymentDetails], ['Notes', inv.notes]] as const) {
    if (!body?.trim()) continue;
    const b = doc.splitTextToSize(clean(body), W - 2 * M);
    if (y + 16 + b.length * 12 > H - M) { doc.addPage(); y = M; }
    doc.setFont('helvetica', 'bold').setFontSize(10).text(title, M, y);
    y += 14;
    doc.setFont('helvetica', 'normal').text(b, M, y);
    y += b.length * 12 + 12;
  }

  // One page per receipt photo, scaled to fit.
  const byId = new Map(receipts.map(r => [r.id!, r]));
  for (const it of inv.items ?? []) {
    const r = it.receiptId != null ? byId.get(it.receiptId) : undefined;
    if (!r) continue;
    doc.addPage();
    doc.setFont('helvetica', 'bold').setFontSize(12).text(clean(`Receipt: ${it.description}`), M, M);
    doc.setFont('helvetica', 'normal').text(money(it.amountCents), W - M, M, { align: 'right' });
    const top = M + 16, maxW = W - 2 * M, maxH = H - top - M;
    const k = Math.min(maxW / r.w, maxH / r.h);
    try { doc.addImage(r.image, 'JPEG', M, top, r.w * k, r.h * k, `receipt-${r.id}`, 'FAST'); } catch { /* skip an unreadable photo */ }
  }

  return doc.output('blob');
}

export function invoiceFilename(inv: Invoice): string {
  return `${inv.number} ${inv.client.name}`.trim().replace(/[\\/:*?"<>|]+/g, '-') + '.pdf';
}
