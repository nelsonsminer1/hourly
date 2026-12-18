import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { createInvoice, deleteInvoice, previewInvoice, removeInvoiceItem, saveInvoiceItem, setInvoiceStatus, updateInvoiceTax } from '../actions';
import { InvoicePaper } from '../components/InvoicePaper';
import { Button, Empty, Field, Heading, Segmented, Sheet, useToast } from '../components/ui';
import { db, type Grouping, type Invoice, type InvoiceItem, type InvoiceStatus, type Receipt } from '../db';
import { useClientsProjects, useSettings } from '../hooks';
import { formatMoney } from '../lib/money';
import { invoiceFilename, invoicePdf } from '../lib/pdf';
import { shareFile } from '../lib/share';
import { sumEntries } from '../lib/stats';
import { shrinkPhoto } from '../lib/image';
import { localDate, prettyDate, startOfMonth, today } from '../lib/time';

const STATUS_LABEL: Record<InvoiceStatus, string> = { draft: 'Draft', sent: 'Sent', paid: 'Paid' };

export function Invoices() {
  const [openId, setOpenId] = useState<number | null>(null);
  useEffect(() => { window.scrollTo(0, 0); }, [openId]);
  return openId == null ? <InvoiceHome open={setOpenId} /> : <InvoiceDetail id={openId} back={() => setOpenId(null)} />;
}

function InvoiceHome({ open }: { open: (id: number) => void }) {
  const { clients, clientMap, projectMap } = useClientsProjects();
  const s = useSettings();
  const toast = useToast();
  const [clientId, setClientId] = useState<number | null>(null);
  const [mode, setMode] = useState<'all' | 'range'>('all');
  const [from, setFrom] = useState(() => localDate(startOfMonth()));
  const [to, setTo] = useState(today);
  const [grouping, setGrouping] = useState<Grouping | null>(null);
  const [tax, setTax] = useState<string | null>(null);
  const [status, setStatus] = useState<'all' | InvoiceStatus>('all');
  const [busy, setBusy] = useState(false);

  const g = grouping ?? s.grouping;
  const taxRate = tax == null ? s.taxRate : Number(tax) || 0;
  const range = mode === 'all' ? { from: null, to: null } : { from, to };

  const unbilled = useLiveQuery(async () => (await db.entries.toArray()).filter(e => e.invoiceId == null), [], []);
  const perClient = clients.map(c => {
    const es = unbilled.filter(e => projectMap.get(e.projectId)?.clientId === c.id);
    return { c, ...sumEntries(es, 0, Infinity, projectMap, clientMap) };
  }).filter(x => x.minutes > 0).sort((a, b) => b.cents - a.cents);
  const max = Math.max(1, ...perClient.map(x => x.cents));

  useEffect(() => {
    if (clientId == null && clients.length) setClientId(perClient[0]?.c.id ?? clients[0].id!);
  }, [clients.length, perClient.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const preview = useLiveQuery(
    () => (clientId == null ? null : previewInvoice({ clientId, range, grouping: g, taxRate })),
    [clientId, mode, from, to, g, taxRate]
  );
  const invoices = useLiveQuery(() => db.invoices.orderBy('seq').reverse().toArray(), [], []);
  const shown = invoices.filter(i => status === 'all' || i.status === status);
  const m = (c: number) => formatMoney(c, s.currency);

  async function create() {
    if (clientId == null) return;
    setBusy(true);
    try {
      const id = await createInvoice({ clientId, range, grouping: g, taxRate });
      toast('Draft invoice created');
      open(id);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!clients.length) return <Empty>Add a client first (Clients tab). Their unbilled time turns into an invoice here.</Empty>;

  return (
    <div>
      <Heading>Ready to invoice</Heading>
      <div className="rule">
        {perClient.length ? perClient.map(x => (
          <button
            key={x.c.id}
            type="button"
            aria-pressed={x.c.id === clientId}
            onClick={() => setClientId(x.c.id!)}
            className={`grid w-full grid-cols-[minmax(0,8rem)_minmax(0,1fr)_auto] items-center gap-3 border-b border-neutral-300 py-3 text-left dark:border-neutral-700 ${x.c.id === clientId ? 'font-bold' : ''}`}
          >
            <span className="truncate">{x.c.name}</span>
            <span className="h-3"><span className={`block h-3 ${x.c.id === clientId ? 'bg-accent' : 'bg-black dark:bg-neutral-200'}`} style={{ width: `${Math.max(3, (x.cents / max) * 100)}%` }} /></span>
            <span className="num whitespace-nowrap">{m(x.cents)}</span>
          </button>
        )) : <Empty>All caught up: no unbilled time.</Empty>}
      </div>

      <Heading>New invoice</Heading>
      <div className="grid gap-4">
        <Field label="Client">
          <select className="input" value={clientId ?? ''} onChange={e => setClientId(Number(e.target.value))}>
            {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Segmented label="Which time" value={mode} onChange={setMode} options={[['all', 'All unbilled'], ['range', 'Date range']]} />
        {mode === 'range' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="From"><input type="date" className="input" value={from} onChange={e => setFrom(e.target.value)} /></Field>
            <Field label="To"><input type="date" className="input" value={to} onChange={e => setTo(e.target.value)} /></Field>
          </div>
        )}
        <div className="grid grid-cols-[minmax(0,1fr)_7rem] items-end gap-3">
          <Field label="Line items"><Segmented label="Line items" value={g} onChange={setGrouping} options={[['entry', 'Each entry'], ['project', 'Per project']]} /></Field>
          <Field label="Tax %"><input className="input" inputMode="decimal" value={tax ?? String(s.taxRate)} onChange={e => setTax(e.target.value)} /></Field>
        </div>
        <div className="rule num grid gap-1 pt-3">
          <Row k={`${preview?.entries.length ?? 0} entries · ${(preview?.hours ?? 0).toFixed(2)} hrs`} v={m(preview?.subtotalCents ?? 0)} />
          {taxRate > 0 && <Row k={`Tax ${taxRate}%`} v={m(preview?.taxCents ?? 0)} />}
          <Row k="Total" v={m(preview?.totalCents ?? 0)} big />
        </div>
        <Button variant="accent" className="text-lg" disabled={busy || !preview?.lines.length} onClick={create}>
          {preview?.lines.length ? `Create invoice ${s.invoicePrefix}${String(s.nextInvoiceSeq).padStart(4, '0')}` : 'No unbilled time for this choice'}
        </Button>
        <p className="text-sm text-neutral-500">Creating the invoice marks these entries as billed, so they can’t be invoiced twice. Delete the invoice to release them.</p>
        {s.weeklyInvoices && <p className="text-sm text-neutral-500">Weekly invoices are on: Monday–Saturday time goes onto each client’s weekly draft by itself, so what’s left here is Sunday time, older time, or time from a week you’ve already sent.</p>}
      </div>

      <Heading>Invoices</Heading>
      <Segmented label="Status" value={status} onChange={setStatus} options={[['all', 'All'], ['draft', 'Draft'], ['sent', 'Sent'], ['paid', 'Paid']]} />
      <div className="mt-3 rule">
        {shown.length ? shown.map(i => (
          <button key={i.id} type="button" onClick={() => open(i.id!)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-neutral-300 py-3 text-left dark:border-neutral-700">
            <span className="min-w-0">
              <span className="block truncate font-semibold">{i.number} · {i.client.name}</span>
              <span className="block text-sm text-neutral-500">{i.week ? `Week of ${weekLabel(i)}` : `Issued ${prettyDate(i.issueDate)}`}{i.status === 'sent' && i.dueDate < today() ? ' · overdue' : ''}</span>
            </span>
            <span className="text-right">
              <span className="num block font-bold">{m(i.totalCents)}</span>
              <StatusChip status={i.status} />
            </span>
          </button>
        )) : <Empty>{invoices.length ? 'None with this status.' : 'Invoices you create show up here.'}</Empty>}
      </div>
    </div>
  );
}

function Row({ k, v, big }: { k: string; v: string; big?: boolean }) {
  return <div className={`flex justify-between gap-3 ${big ? 'text-2xl font-extrabold' : ''}`}><span>{k}</span><span>{v}</span></div>;
}

function StatusChip({ status }: { status: InvoiceStatus }) {
  const c = status === 'paid' ? 'border-neutral-400 text-neutral-500' : status === 'sent' ? 'border-accent text-accent-ink dark:text-accent-light' : 'border-current';
  return <span className={`inline-block border px-1.5 text-xs font-bold ${c}`}>{STATUS_LABEL[status]}</span>;
}

/** "Dec 14 – Dec 19, 2026" for a weekly invoice */
function weekLabel(i: Invoice) {
  const a = new Date(`${i.periodFrom}T00:00`), b = new Date(`${i.periodTo}T00:00`);
  return `${a.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${b.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
}

function InvoiceDetail({ id, back }: { id: number; back: () => void }) {
  const inv = useLiveQuery(async () => (await db.invoices.get(id)) ?? null, [id]);
  const receipts = useLiveQuery(() => db.receipts.where('invoiceId').equals(id).toArray(), [id], [] as Receipt[]);
  const [item, setItem] = useState<InvoiceItem | 'new' | null>(null);
  const s = useSettings();
  const toast = useToast();
  useEffect(() => { if (inv === null) back(); }, [inv, back]);
  if (!inv) return null;

  async function share() {
    const blob = invoicePdf(inv!, s, receipts); // synchronous, so the share sheet still counts as part of the tap
    const r = await shareFile(blob, invoiceFilename(inv!), `Invoice ${inv!.number}`);
    if (r === 'downloaded') toast('PDF downloaded');
    if (r !== 'cancelled' && inv!.status === 'draft' && confirm('Mark this invoice as sent?')) await setInvoiceStatus(id, 'sent');
  }
  async function remove() {
    const extra = inv!.week ? ' This week won’t get a weekly invoice again, so you can invoice that time by hand.' : '';
    if (!confirm(`Delete ${inv!.number}? Its ${inv!.entryIds.length} time entries go back to unbilled.${extra}`)) return;
    await deleteInvoice(id);
    toast(`${inv!.number} deleted`);
    back();
  }
  const draft = inv.status === 'draft';

  return (
    <div>
      <div className="no-print flex items-center justify-between gap-3">
        <button type="button" onClick={back} className="min-h-12 pr-3 font-bold">‹ Invoices</button>
        <StatusChip status={inv.status} />
      </div>
      <h2 className="no-print mt-2 text-3xl font-extrabold">{inv.number}</h2>
      <p className="no-print text-neutral-500">{inv.client.name} · {formatMoney(inv.totalCents, s.currency)}</p>
      {inv.week && <p className="no-print text-sm text-neutral-500">Weekly invoice · {weekLabel(inv)}{draft ? ' · new time this week is added automatically' : ''}</p>}

      <div className="no-print mt-4 grid gap-3">
        <Segmented label="Status" value={inv.status} onChange={v => setInvoiceStatus(id, v)} options={[['draft', 'Draft'], ['sent', 'Sent'], ['paid', 'Paid']]} />
        <Button variant="accent" className="text-lg" onClick={share}>Share PDF</Button>
        <div className="grid grid-cols-2 gap-3">
          <Button onClick={() => window.print()}>Print</Button>
          <Button variant="danger" onClick={remove}>Delete</Button>
        </div>
        {draft && (
          <div className="border-2 border-black p-3 dark:border-neutral-300">
            <div className="flex items-center justify-between gap-3">
              <span className="font-bold">Goods &amp; other items</span>
              <Button className="min-h-11 px-3" onClick={() => setItem('new')}>+ Add item</Button>
            </div>
            {(inv.items ?? []).length ? (
              <div className="mt-2">
                {inv.items!.map(it => (
                  <button key={it.id} type="button" onClick={() => setItem(it)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-neutral-300 py-3 text-left dark:border-neutral-700">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{it.description}</span>
                      <span className="block text-sm text-neutral-500">{it.receiptId != null ? 'Receipt photo attached' : 'No receipt'}</span>
                    </span>
                    <span className="num font-bold">{formatMoney(it.amountCents, s.currency)}</span>
                  </button>
                ))}
              </div>
            ) : <p className="mt-2 text-sm text-neutral-500">Add a fixed cost, such as goods or materials, with a photo of the receipt if you have one.</p>}
          </div>
        )}
        {draft && (
          <details className="border-2 border-black p-3 dark:border-neutral-300">
            <summary className="min-h-8 cursor-pointer font-bold">Edit draft details</summary>
            <div className="mt-3 grid gap-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Issue date"><input type="date" className="input" value={inv.issueDate} onChange={e => e.target.value && db.invoices.update(id, { issueDate: e.target.value })} /></Field>
                <Field label="Due date"><input type="date" className="input" value={inv.dueDate} onChange={e => e.target.value && db.invoices.update(id, { dueDate: e.target.value })} /></Field>
              </div>
              <Field label="Tax %"><TaxInput value={inv.taxRate} onCommit={v => updateInvoiceTax(id, v)} /></Field>
              <Field label="Notes"><NotesInput value={inv.notes} onCommit={v => db.invoices.update(id, { notes: v })} /></Field>
            </div>
          </details>
        )}
        {inv.paidAt && <p className="text-sm text-neutral-500">Paid {prettyDate(localDate(inv.paidAt))}</p>}
      </div>
      <div className="mt-5"><InvoicePaper inv={inv} s={s} receipts={receipts} /></div>
      <ItemSheet invoiceId={id} item={item} receipt={item && item !== 'new' && item.receiptId != null ? receipts.find(r => r.id === item.receiptId) : undefined} currency={s.currency} onClose={() => setItem(null)} />
    </div>
  );
}

/** Add or edit a fixed-cost item (goods etc.) on a draft invoice, with an optional receipt photo. */
function ItemSheet({ invoiceId, item, receipt, currency, onClose }: { invoiceId: number; item: InvoiceItem | 'new' | null; receipt?: Receipt; currency: string; onClose: () => void }) {
  const toast = useToast();
  const [description, setDescription] = useState('Goods');
  const [amount, setAmount] = useState('');
  // undefined = unchanged, null = removed, object = new photo
  const [photo, setPhoto] = useState<{ image: string; w: number; h: number } | null | undefined>(undefined);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!item) return;
    setErr('');
    setPhoto(undefined);
    setDescription(item === 'new' ? 'Goods' : item.description);
    setAmount(item === 'new' ? '' : (item.amountCents / 100).toFixed(2));
  }, [item]);

  const shown = photo === undefined ? receipt?.image : photo?.image;

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try { setPhoto(await shrinkPhoto(file)); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function save() {
    const n = Number(amount.replace(/[^0-9.,-]/g, '').replace(',', '.'));
    if (amount.trim() === '' || !(n >= 0)) return setErr(`Enter the cost, e.g. 45.99 (${currency}).`);
    await saveInvoiceItem(invoiceId, item === 'new' || !item ? null : item.id, { description, amountCents: Math.round(n * 100), receipt: photo });
    toast(item === 'new' ? 'Item added' : 'Item saved');
    onClose();
  }
  async function remove() {
    if (!item || item === 'new' || !confirm(`Remove “${item.description}” from this invoice?`)) return;
    await removeInvoiceItem(invoiceId, item.id);
    toast('Item removed');
    onClose();
  }

  return (
    <Sheet open={!!item} onClose={onClose} title={item === 'new' ? 'Add item' : 'Edit item'}>
      <div className="grid gap-4">
        <Field label="What is it?"><input className="input" value={description} onChange={e => setDescription(e.target.value)} placeholder="Goods" /></Field>
        <Field label="Cost" hint="A fixed amount, added to the invoice as it is.">
          <input className="input num" inputMode="decimal" value={amount} onChange={e => { setAmount(e.target.value); setErr(''); }} placeholder="0.00" />
        </Field>
        <div>
          <span className="label">Receipt photo (optional)</span>
          {shown && <img src={shown} alt="Receipt" className="mb-3 max-h-72 w-full border border-neutral-300 bg-white object-contain dark:border-neutral-700" />}
          <div className="grid grid-cols-2 gap-3">
            <label className={`grid min-h-12 cursor-pointer place-items-center border-2 border-black font-bold dark:border-neutral-300 ${shown ? '' : 'col-span-2'}`}>
              {busy ? 'Reading photo…' : shown ? 'Change photo' : 'Add receipt photo'}
              <input type="file" accept="image/*" className="sr-only" onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            {shown && <Button onClick={() => setPhoto(null)}>Remove photo</Button>}
          </div>
          <p className="mt-1 text-sm text-neutral-500">Take a picture or choose one from your photos. It’s added to the end of the invoice PDF.</p>
        </div>
        {err && <p role="alert" className="font-semibold text-danger dark:text-red-400">{err}</p>}
        <div className="grid grid-cols-2 gap-3">
          {item !== 'new' ? <Button variant="danger" onClick={remove}>Remove</Button> : <Button onClick={onClose}>Cancel</Button>}
          <Button variant="primary" disabled={busy} onClick={save}>Save</Button>
        </div>
      </div>
    </Sheet>
  );
}

function TaxInput({ value, onCommit }: { value: number; onCommit: (v: number) => void }) {
  const [v, setV] = useState(String(value));
  return <input className="input" inputMode="decimal" value={v} onChange={e => setV(e.target.value)} onBlur={() => onCommit(Math.max(0, Number(v) || 0))} />;
}
function NotesInput({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [v, setV] = useState(value);
  return <textarea className="input" value={v} onChange={e => setV(e.target.value)} onBlur={() => onCommit(v)} />;
}
