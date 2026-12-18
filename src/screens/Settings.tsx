import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { Button, Field, Heading, Segmented, useToast } from '../components/ui';
import { db, DEFAULT_SETTINGS, getSettings, type Settings as S } from '../db';
import { ShopSettings } from '../components/ShopSettings';
import { useSettings } from '../hooks';
import { exportBackup, restoreBackup, validateBackup } from '../lib/backup';
import { shareFile } from '../lib/share';
import { today } from '../lib/time';

const CURRENCIES = ['USD', 'CAD', 'EUR', 'GBP', 'AUD', 'NZD', 'CHF', 'JPY', 'MXN', 'INR', 'SEK', 'NOK', 'DKK', 'ZAR', 'SGD'];

export function Settings() {
  const saved = useSettings();
  const toast = useToast();
  const [f, setF] = useState<S>(saved);
  const [dirty, setDirty] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [counts, setCounts] = useState('');

  useEffect(() => { if (!dirty) setF(saved); }, [saved, dirty]);
  useEffect(() => {
    Promise.all([db.clients.count(), db.projects.count(), db.entries.count(), db.invoices.count(), db.employees.count()])
      .then(([c, p, e, i, m]) => setCounts(`${c} clients, ${p} projects, ${e} time entries, ${i} invoices${m ? `, ${m} employees` : ''}`));
  }, [saved]);

  const upd = <K extends keyof S>(k: K, v: S[K]) => { setF(x => ({ ...x, [k]: v })); setDirty(true); };
  const txt = (k: 'businessName' | 'email' | 'phone' | 'address' | 'paymentDetails' | 'invoicePrefix' | 'invoiceNotes') =>
    ({ value: f[k], onChange: (e: { target: { value: string } }) => upd(k, e.target.value) });

  async function save() {
    // Shop-mode fields save on their own; keep their latest values rather than this form's copy.
    const { shopMode, managerPinHash, managerPinSalt, recoveryHash, recoverySalt, autoLockMinutes, employeeOnInvoice, weeklyInvoices, weeklyFrom, weeklySkip, ...form } = f;
    void shopMode; void managerPinHash; void managerPinSalt; void recoveryHash; void recoverySalt; void autoLockMinutes; void employeeOnInvoice; void weeklyInvoices; void weeklyFrom; void weeklySkip;
    await db.settings.put({
      ...(await getSettings()),
      ...form,
      taxRate: Math.max(0, Number(f.taxRate) || 0),
      paymentTermsDays: Math.max(0, Math.floor(Number(f.paymentTermsDays) || 0)),
      nextInvoiceSeq: Math.max(1, Math.floor(Number(f.nextInvoiceSeq) || 1))
    });
    setDirty(false);
    toast('Settings saved');
  }

  function pickLogo(file: File | undefined) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      setF(x => ({ ...x, logo: c.toDataURL('image/png'), logoW: c.width, logoH: c.height }));
      setDirty(true);
      URL.revokeObjectURL(url);
    };
    img.onerror = () => toast('That image couldn’t be read. Try a PNG or JPEG.');
    img.src = url;
  }

  // Kept ready in memory: iOS only opens the share sheet if it's called right away in the tap.
  const backup = useLiveQuery(exportBackup, []);
  async function exportAll() {
    const data = { ...(backup ?? (await exportBackup())), exportedAt: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
    const r = await shareFile(blob, `hourly-backup-${today()}.json`, 'Hourly backup');
    if (r === 'downloaded') toast('Backup downloaded');
  }

  async function importFile(file: File | undefined) {
    if (!file) return;
    try {
      const b = validateBackup(JSON.parse(await file.text()));
      const d = b.data;
      if (!confirm(`Replace everything on this phone with this backup from ${new Date(b.exportedAt).toLocaleString()}?\n\n${d.clients.length} clients, ${d.projects.length} projects, ${d.entries.length} entries, ${d.invoices.length} invoices.\n\nYour current data will be erased.`)) return;
      await restoreBackup(b);
      setDirty(false);
      toast('Backup restored');
    } catch (e) {
      toast(e instanceof SyntaxError ? 'That file isn’t valid JSON.' : (e as Error).message);
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <div className="grid gap-4">
      <Heading>Your business</Heading>
      <div className="flex items-center gap-4">
        <div className="grid size-24 shrink-0 place-items-center border-2 border-dashed border-neutral-400 bg-white p-1">
          {f.logo ? <img src={f.logo} alt="Your logo" className="max-h-full max-w-full object-contain" /> : <span className="text-sm text-neutral-500">Logo</span>}
        </div>
        <div className="grid flex-1 gap-2">
          <label className="grid min-h-12 cursor-pointer place-items-center border-2 border-black font-bold dark:border-neutral-300">
            {f.logo ? 'Change logo' : 'Add logo'}
            <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" onChange={e => pickLogo(e.target.files?.[0])} />
          </label>
          {f.logo && <Button onClick={() => { setF(x => ({ ...x, logo: null, logoW: 0, logoH: 0 })); setDirty(true); }}>Remove logo</Button>}
        </div>
      </div>
      <Field label="Business name"><input className="input" autoComplete="organization" {...txt('businessName')} /></Field>
      <Field label="Email"><input className="input" type="email" autoComplete="email" {...txt('email')} /></Field>
      <Field label="Phone"><input className="input" type="tel" autoComplete="tel" {...txt('phone')} /></Field>
      <Field label="Address"><textarea className="input" autoComplete="street-address" {...txt('address')} /></Field>
      <Field label="Payment details" hint="Printed on every invoice, e.g. bank transfer details, Zelle, or who to make checks payable to.">
        <textarea className="input" {...txt('paymentDetails')} />
      </Field>

      <Heading>Invoices</Heading>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Currency">
          <select className="input" value={f.currency} onChange={e => upd('currency', e.target.value)}>
            {CURRENCIES.map(c => <option key={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="Default tax %"><input className="input" inputMode="decimal" value={String(f.taxRate)} onChange={e => upd('taxRate', e.target.value as unknown as number)} /></Field>
        <Field label="Payment due (days)"><input className="input" inputMode="numeric" value={String(f.paymentTermsDays)} onChange={e => upd('paymentTermsDays', e.target.value as unknown as number)} /></Field>
        <Field label="Number prefix"><input className="input" {...txt('invoicePrefix')} /></Field>
      </div>
      <Field label="Next invoice number" hint={`The next invoice will be ${f.invoicePrefix}${String(Math.max(1, Math.floor(Number(f.nextInvoiceSeq) || 1))).padStart(4, '0')}. Numbers go up by one automatically.`}>
        <input className="input" inputMode="numeric" value={String(f.nextInvoiceSeq)} onChange={e => upd('nextInvoiceSeq', e.target.value as unknown as number)} />
      </Field>
      <label className="flex min-h-12 items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 size-6 shrink-0 accent-[#0a58ff]"
          checked={saved.weeklyInvoices}
          onChange={async e => {
            const on = e.target.checked;
            // Turning it back on starts again from this week, so old unbilled time isn't swept up.
            await db.settings.put({ ...(await getSettings()), weeklyInvoices: on, ...(on ? { weeklyFrom: null } : {}) });
            toast(on ? 'Weekly invoices on' : 'Weekly invoices off');
          }}
        />
        <span>
          <span className="block font-semibold">Weekly invoices</span>
          <span className="block text-sm text-neutral-500">Each client’s time from Monday 12:00 am to Saturday 11:59 pm goes on one invoice automatically. It stays a draft you can add goods to until you send it. Sunday time is left for you to invoice by hand.</span>
        </span>
      </label>
      <Field label="Default line items">
        <Segmented label="Default line items" value={f.grouping} onChange={v => upd('grouping', v)} options={[['entry', 'Each entry'], ['project', 'Per project']]} />
      </Field>
      <Field label="Default note on invoices"><textarea className="input" {...txt('invoiceNotes')} /></Field>

      <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-10 bg-white/90 py-2 backdrop-blur dark:bg-[#0e0e0e]/90">
        <Button variant="primary" className="w-full text-lg" disabled={!dirty} onClick={save}>{dirty ? 'Save settings' : 'Settings saved'}</Button>
      </div>

      <ShopSettings />

      <Heading>Backup</Heading>
      <p className="text-neutral-600 dark:text-neutral-400">Everything lives only on this phone: {counts || '…'}. Export a backup now and then and keep it in Files or iCloud Drive.</p>
      <Button variant="accent" className="text-lg" onClick={exportAll}>Export backup (JSON)</Button>
      <label className="grid min-h-12 cursor-pointer place-items-center border-2 border-black font-bold dark:border-neutral-300">
        Import backup…
        <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" onChange={e => importFile(e.target.files?.[0])} />
      </label>
      <p className="text-sm text-neutral-500">Importing replaces all data on this phone with the backup’s.</p>
      <Button variant="danger" className="mt-6" onClick={async () => {
        if (!confirm('Erase all clients, projects, time, invoices and employees from this device? Export a backup first if you might need them.')) return;
        await db.transaction('rw', [db.clients, db.projects, db.entries, db.invoices, db.settings, db.timer, db.employees, db.receipts], () =>
          Promise.all([db.clients.clear(), db.projects.clear(), db.entries.clear(), db.invoices.clear(), db.settings.put(DEFAULT_SETTINGS), db.timer.clear(), db.employees.clear(), db.receipts.clear()]));
        setDirty(false);
        toast('All data erased');
      }}>Erase all data</Button>
    </div>
  );
}
