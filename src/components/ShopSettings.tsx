import { useState } from 'react';
import { db, getSettings } from '../db';
import { useSettings } from '../hooks';
import { useLock } from '../lock';
import { hashSecret, isPin, newRecoveryCode, newSalt, normalizeCode } from '../lib/pin';
import { Button, Field, Heading, Sheet, useToast } from './ui';

/** Shop mode: the manager PIN, its recovery code, auto-lock and invoice options. Changes save immediately. */
export function ShopSettings() {
  const s = useSettings();
  const toast = useToast();
  const { unlock, lock } = useLock();
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [err, setErr] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const hasPin = !!s.managerPinHash;
  const update = async (patch: Partial<typeof s>) => db.settings.put({ ...(await getSettings()), ...patch });
  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 4);

  async function savePin() {
    if (!isPin(pin)) return setErr('The PIN must be 4 digits.');
    if (pin !== pin2) return setErr('The two PINs don’t match.');
    const salt = newSalt(), rec = newRecoveryCode(), rsalt = newSalt();
    await update({ managerPinSalt: salt, managerPinHash: await hashSecret(pin, salt), recoverySalt: rsalt, recoveryHash: await hashSecret(normalizeCode(rec), rsalt) });
    setPin(''); setPin2(''); setErr('');
    setCode(rec);
  }

  return (
    <>
      <Heading>Shop mode</Heading>
      <p className="text-neutral-600 dark:text-neutral-400">
        For a tablet that stays in the shop. It opens to a list of employees, who clock in and out on jobs with their own PIN.
        Everything else (invoices, rates, settings) needs the manager PIN.
      </p>
      <div className="grid gap-3 border-2 border-black p-3 dark:border-neutral-300">
        <p className="font-bold">{hasPin ? 'Change manager PIN' : 'Set a manager PIN'}</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="New PIN"><input className="input num tracking-[0.4em]" type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} value={pin} onChange={e => { setPin(digits(e.target.value)); setErr(''); }} /></Field>
          <Field label="Repeat PIN"><input className="input num tracking-[0.4em]" type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} value={pin2} onChange={e => { setPin2(digits(e.target.value)); setErr(''); }} /></Field>
        </div>
        {err && <p role="alert" className="font-semibold text-danger dark:text-red-400">{err}</p>}
        <Button variant="primary" disabled={!pin && !pin2} onClick={savePin}>{hasPin ? 'Change PIN' : 'Set PIN'}</Button>
      </div>

      <label className="flex min-h-12 items-center gap-3 font-semibold">
        <input type="checkbox" className="size-6 accent-[#0a58ff]" checked={s.shopMode} disabled={!hasPin}
          onChange={async e => {
            const on = e.target.checked;
            await update({ shopMode: on });
            if (on) { unlock(); toast('Shop mode is on. Tap Lock to hand the device to employees.'); }
            else toast('Shop mode is off');
          }} />
        <span>Shop mode {hasPin ? '' : <span className="font-normal text-neutral-500">(set a manager PIN first)</span>}</span>
      </label>
      <Field label="Lock the manager screens after">
        <select className="input" value={s.autoLockMinutes} onChange={e => update({ autoLockMinutes: Number(e.target.value) })}>
          {[1, 2, 5, 10, 30].map(m => <option key={m} value={m}>{m} minute{m > 1 ? 's' : ''} without a tap</option>)}
        </select>
      </Field>
      <label className="flex min-h-12 items-center gap-3 font-semibold">
        <input type="checkbox" className="size-6 accent-[#0a58ff]" checked={s.employeeOnInvoice} onChange={e => update({ employeeOnInvoice: e.target.checked })} />
        Show who did the work on invoice lines
      </label>
      {s.shopMode && <Button onClick={lock}>Lock now</Button>}

      <Sheet open={!!code} onClose={() => setCode(null)} title="Write down this code">
        <p>If you ever forget the manager PIN, tap <strong>Forgot PIN?</strong> on the manager screen and enter this recovery code. It is shown only now.</p>
        <p className="num my-6 text-center text-4xl font-black tracking-widest">{code}</p>
        <Button variant="primary" className="w-full" onClick={() => { setCode(null); toast('Manager PIN saved'); }}>I’ve written it down</Button>
      </Sheet>
    </>
  );
}
