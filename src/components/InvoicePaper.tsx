import type { Invoice, Receipt, Settings } from '../db';
import { formatMoney } from '../lib/money';
import { prettyDate } from '../lib/time';

/** The invoice as the client sees it: always black on white, in both themes. */
export function InvoicePaper({ inv, s, receipts = [] }: { inv: Invoice; s: Settings; receipts?: Receipt[] }) {
  const m = (c: number) => formatMoney(c, s.currency);
  const hours = inv.lines.reduce((t, l) => t + l.hours, 0);
  const items = inv.items ?? [];
  const receiptMap = new Map(receipts.map(r => [r.id!, r]));
  const withReceipt = items.filter(i => i.receiptId != null && receiptMap.has(i.receiptId));
  return (
    <div className="print-only-paper overflow-x-auto bg-neutral-200 p-3 dark:bg-neutral-800">
      <article className="min-w-[330px] bg-white p-5 text-[13px] leading-snug text-black shadow [color-scheme:light]">
        <div className="h-1.5 bg-accent" />
        <header className="mt-4 flex flex-wrap items-start justify-between gap-4">
          <div>
            {s.logo && <img src={s.logo} alt="" className="mb-3 max-h-14 max-w-36 object-contain" />}
            <div className="text-lg font-extrabold">{s.businessName || 'Your business name'}</div>
            <div className="whitespace-pre-line text-neutral-600">{[s.address, s.email, s.phone].filter(Boolean).join('\n') || 'Add your details in Settings'}</div>
          </div>
          <div className="text-right">
            <div className="text-3xl font-black tracking-tight">INVOICE</div>
            <div>{inv.number}</div>
          </div>
        </header>
        <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div><dt className="text-[11px] font-bold text-neutral-500">BILL TO</dt><dd className="whitespace-pre-line"><strong>{inv.client.name}</strong>{'\n'}{[inv.client.address, inv.client.email].filter(Boolean).join('\n')}</dd></div>
          <div><dt className="text-[11px] font-bold text-neutral-500">ISSUED</dt><dd>{prettyDate(inv.issueDate)}</dd></div>
          <div><dt className="text-[11px] font-bold text-neutral-500">DUE</dt><dd>{prettyDate(inv.dueDate)}</dd></div>
          <div><dt className="text-[11px] font-bold text-neutral-500">AMOUNT DUE</dt><dd className="font-bold">{m(inv.totalCents)}</dd></div>
        </dl>
        <table className="num mt-5 w-full border-collapse">
          <thead>
            <tr className="border-b-2 border-black text-[11px] text-neutral-500">
              <th className="py-1 text-left font-bold">DESCRIPTION</th><th className="py-1 text-right font-bold">HOURS</th>
              <th className="py-1 text-right font-bold">RATE</th><th className="py-1 text-right font-bold">AMOUNT</th>
            </tr>
          </thead>
          <tbody>
            {inv.lines.map((l, i) => (
              <tr key={i} className="border-b border-neutral-200 align-top">
                <td className="py-2 pr-2">{l.description}</td>
                <td className="py-2 text-right">{l.hours.toFixed(2)}</td>
                <td className="py-2 pl-2 text-right whitespace-nowrap">{m(Math.round(l.rate * 100))}</td>
                <td className="py-2 pl-2 text-right whitespace-nowrap">{m(l.amountCents)}</td>
              </tr>
            ))}
            {items.map(i => (
              <tr key={i.id} className="border-b border-neutral-200 align-top">
                <td className="py-2 pr-2">{i.description}{i.receiptId != null ? ' (receipt attached)' : ''}</td>
                <td className="py-2 text-right" />
                <td className="py-2 pl-2 text-right" />
                <td className="py-2 pl-2 text-right whitespace-nowrap">{m(i.amountCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="num ml-auto mt-3 w-full max-w-64">
          <div className="flex justify-between py-1"><span>Subtotal{hours > 0 ? ` (${hours.toFixed(2)} hrs)` : ''}</span><span>{m(inv.subtotalCents)}</span></div>
          {inv.taxRate > 0 && <div className="flex justify-between py-1"><span>Tax ({inv.taxRate}%)</span><span>{m(inv.taxCents)}</span></div>}
          <div className="mt-1 flex justify-between border-t-[3px] border-black pt-2 text-lg font-extrabold"><span>Total due</span><span>{m(inv.totalCents)}</span></div>
        </div>
        {s.paymentDetails && <p className="mt-5 whitespace-pre-line"><strong>Payment details</strong>{'\n'}{s.paymentDetails}</p>}
        {inv.notes && <p className="mt-3 whitespace-pre-line text-neutral-600">{inv.notes}</p>}
        {withReceipt.length > 0 && (
          <section className="mt-6 break-before-page">
            <div className="text-[11px] font-bold text-neutral-500">RECEIPTS</div>
            {withReceipt.map(i => (
              <figure key={i.id} className="mt-3 break-inside-avoid">
                <figcaption className="mb-1 font-semibold">{i.description} · {m(i.amountCents)}</figcaption>
                <img src={receiptMap.get(i.receiptId!)!.image} alt={`Receipt for ${i.description}`} className="max-h-[80vh] max-w-full border border-neutral-200 object-contain" />
              </figure>
            ))}
          </section>
        )}
      </article>
    </div>
  );
}
