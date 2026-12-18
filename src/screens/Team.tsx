import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { stopTimer } from '../actions';
import { Button, Empty, Field, Heading, Segmented, Sheet, useNow, useToast } from '../components/ui';
import { db, type Employee, type RunningTimer } from '../db';
import { useClientsProjects, useEmployees, useSettings } from '../hooks';
import { formatMoney } from '../lib/money';
import { hashSecret, isPin, newSalt } from '../lib/pin';
import { shareFile } from '../lib/share';
import { jobReport, peopleReport, timesheetCsv } from '../lib/team';
import { elapsedMs, entryMinutes, formatClock, formatHM, localDate, startOfMonth, startOfWeek } from '../lib/time';

type Period = 'week' | 'last' | 'month';

function periodRange(p: Period, now = Date.now()): [number, number] {
  const w = startOfWeek(now);
  if (p === 'week') return [w, w + 7 * 864e5];
  if (p === 'last') return [startOfWeek(w - 864e5), w];
  const m = startOfMonth(now), n = new Date(m); n.setMonth(n.getMonth() + 1);
  return [m, n.getTime()];
}

export function Team() {
  const { employees, employeeMap } = useEmployees();
  const { projectMap, clientMap } = useClientsProjects();
  const s = useSettings();
  const toast = useToast();
  const [period, setPeriod] = useState<Period>('week');
  const [editing, setEditing] = useState<Employee | 'new' | null>(null);
  const timers = useLiveQuery(async () => (await db.timer.toArray()).filter(t => t.employeeId != null), [], []);
  const [from, to] = periodRange(period);
  const entries = useLiveQuery(() => db.entries.where('start').between(from, to, true, false).toArray(), [from, to], []);
  const money = (c: number) => formatMoney(c, s.currency);

  const people = peopleReport(entries, employeeMap, from, to);
  const jobs = jobReport(entries, projectMap, clientMap, employeeMap, from, to);
  const maxMin = Math.max(1, ...people.map(p => p.minutes));
  const totals = jobs.reduce((t, j) => ({ m: t.m + j.minutes, b: t.b + j.billCents, l: t.l + j.laborCents, u: t.u + j.unpricedMinutes }), { m: 0, b: 0, l: 0, u: 0 });

  async function exportCsv() {
    const csv = timesheetCsv(entries, projectMap, clientMap, employeeMap, from, to);
    const r = await shareFile(new Blob([csv], { type: 'text/csv' }), `timesheet-${localDate(from)}-to-${localDate(to - 1)}.csv`, 'Timesheet');
    if (r === 'downloaded') toast('Timesheet downloaded');
  }

  return (
    <div>
      <Heading>Clocked in now</Heading>
      <div className="rule">
        {timers.length ? timers.map(t => (
          <ClockedIn key={t.id} t={t} name={employeeMap.get(t.employeeId!)?.name ?? 'Removed employee'} job={t.projectId != null ? projectMap.get(t.projectId)?.name : undefined}
            clockOut={async () => {
              const e = await stopTimer(t.employeeId!);
              toast(e ? `Clocked out · ${formatHM(entryMinutes(e))} logged` : 'Clocked out (no job chosen, nothing logged)');
            }} />
        )) : <Empty>Nobody is clocked in.</Empty>}
      </div>

      <Heading>Hours</Heading>
      <Segmented label="Period" value={period} onChange={setPeriod} options={[['week', 'This week'], ['last', 'Last week'], ['month', 'This month']]} />
      <div className="mt-3 rule">
        {people.length ? people.map(p => (
          <div key={String(p.employeeId)} className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_auto] items-center gap-3 border-b border-neutral-300 py-3 dark:border-neutral-700">
            <span className="truncate font-semibold">{p.name}</span>
            <span className="h-3"><span className="block h-3 bg-accent" style={{ width: `${Math.max(3, (p.minutes / maxMin) * 100)}%` }} /></span>
            <span className="num text-right"><span className="block font-bold">{formatHM(p.minutes)}</span>{p.laborCents > 0 && <span className="block text-sm text-neutral-500">{money(p.laborCents)} pay</span>}</span>
          </div>
        )) : <Empty>No time logged in this period.</Empty>}
      </div>

      <Heading>Jobs</Heading>
      {jobs.length ? (
        <div className="overflow-x-auto">
          <table className="num w-full min-w-[22rem] border-collapse text-sm">
            <thead>
              <tr className="border-b-[3px] border-black text-left dark:border-neutral-200">
                <th className="py-2 pr-2 font-bold">Job</th><th className="py-2 text-right font-bold">Hours</th>
                <th className="py-2 pl-2 text-right font-bold">Billable</th><th className="py-2 pl-2 text-right font-bold">Labor</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map(j => (
                <tr key={j.projectId} className="border-b border-neutral-300 align-top dark:border-neutral-700">
                  <td className="py-2 pr-2"><span className="block font-semibold">{j.project}</span><span className="text-neutral-500">{j.client}</span></td>
                  <td className="py-2 text-right">{formatHM(j.minutes)}</td>
                  <td className="py-2 pl-2 text-right">{money(j.billCents)}</td>
                  <td className="py-2 pl-2 text-right">{j.laborCents ? money(j.laborCents) : '—'}</td>
                </tr>
              ))}
              <tr className="font-extrabold">
                <td className="py-2 pr-2">Total</td><td className="py-2 text-right">{formatHM(totals.m)}</td>
                <td className="py-2 pl-2 text-right">{money(totals.b)}</td><td className="py-2 pl-2 text-right">{totals.l ? money(totals.l) : '—'}</td>
              </tr>
            </tbody>
          </table>
          {totals.u > 0 && <p className="mt-2 text-sm text-neutral-500">Labor leaves out {formatHM(totals.u)} with no pay rate (your own time, or employees without a rate).</p>}
        </div>
      ) : <Empty>No job time in this period.</Empty>}
      <Button className="mt-4 w-full" disabled={!entries.length} onClick={exportCsv}>Export timesheet (CSV)</Button>

      <Heading>Employees</Heading>
      <div className="rule">
        {employees.length ? employees.map(e => (
          <button key={e.id} type="button" onClick={() => setEditing(e)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-neutral-300 py-3 text-left dark:border-neutral-700">
            <span className={`truncate font-semibold ${e.active ? '' : 'text-neutral-500 line-through'}`}>{e.name}</span>
            <span className="num text-sm text-neutral-500">{e.payRate != null ? `${money(Math.round(e.payRate * 100))}/hr` : 'No pay rate'}</span>
          </button>
        )) : <Empty>Add the people who will clock in on this device. Each gets a 4-digit PIN.</Empty>}
      </div>
      <Button variant="primary" className="mt-4 w-full text-lg" onClick={() => setEditing('new')}>Add employee</Button>
      <EmployeeSheet employee={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function ClockedIn({ t, name, job, clockOut }: { t: RunningTimer; name: string; job?: string; clockOut: () => void }) {
  const now = useNow(true);
  const long = elapsedMs(t.startedAt, now) > 12 * 3600_000;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-neutral-300 py-3 dark:border-neutral-700">
      <span className="min-w-0">
        <span className="block truncate font-semibold">{name}</span>
        <span className="block truncate text-sm text-neutral-500">{job ?? 'No job'} · since {new Date(t.startedAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</span>
        {long && <span className="block text-sm font-semibold text-danger dark:text-red-400">Over 12 hours: forgot to clock out?</span>}
      </span>
      <span className="text-right">
        <span className="num block font-bold text-accent-ink dark:text-accent-light">{formatClock(elapsedMs(t.startedAt, now))}</span>
        <button type="button" className="min-h-11 font-bold underline" onClick={clockOut}>Clock out</button>
      </span>
    </div>
  );
}

function EmployeeSheet({ employee, onClose }: { employee: Employee | 'new' | null; onClose: () => void }) {
  const toast = useToast();
  const isNew = employee === 'new';
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [pay, setPay] = useState('');
  const [active, setActive] = useState(true);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!employee) return;
    setErr('');
    setPin('');
    setName(employee === 'new' ? '' : employee.name);
    setPay(employee === 'new' || employee.payRate == null ? '' : String(employee.payRate));
    setActive(employee === 'new' ? true : employee.active);
  }, [employee]);

  async function save() {
    if (!name.trim()) return setErr('Enter a name.');
    if (isNew && !isPin(pin)) return setErr('Choose a 4-digit PIN.');
    if (!isNew && pin && !isPin(pin)) return setErr('A PIN is 4 digits. Leave it blank to keep the current one.');
    const payRate = pay.trim() === '' ? null : Number(pay);
    if (payRate != null && !(payRate >= 0)) return setErr('Pay rate must be a number, or leave it blank.');
    const rec: Partial<Employee> = { name: name.trim(), payRate, active };
    if (pin) { const salt = newSalt(); rec.pinSalt = salt; rec.pinHash = await hashSecret(pin, salt); }
    if (isNew) await db.employees.add({ ...(rec as Employee), createdAt: Date.now() });
    else await db.employees.update(employee!.id!, rec);
    onClose();
    toast(isNew ? `${rec.name} added. They can clock in with their PIN.` : 'Employee saved');
  }

  async function remove() {
    if (!employee || employee === 'new') return;
    const n = await db.entries.where('employeeId').equals(employee.id!).count();
    if (n) {
      if (confirm(`${employee.name} has ${n} time entries, so they can’t be deleted. Mark them inactive instead? They’ll disappear from the clock-in screen.`)) {
        await db.employees.update(employee.id!, { active: false });
        onClose();
      }
      return;
    }
    if (await db.timer.get(`emp-${employee.id}`)) return setErr(`${employee.name} is clocked in. Clock them out first.`);
    if (!confirm(`Delete ${employee.name}?`)) return;
    await db.employees.delete(employee.id!);
    onClose();
    toast('Employee deleted');
  }

  return (
    <Sheet open={!!employee} onClose={onClose} title={isNew ? 'New employee' : 'Edit employee'}>
      <div className="grid gap-4">
        <Field label="Name"><input className="input" value={name} onChange={e => setName(e.target.value)} autoComplete="off" /></Field>
        <Field label={isNew ? 'PIN (4 digits)' : 'New PIN (4 digits)'} hint={isNew ? 'Tell them their PIN. They use it to clock in on this device.' : 'Leave blank to keep their current PIN.'}>
          <input className="input num tracking-[0.4em]" inputMode="numeric" autoComplete="off" maxLength={4} value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} />
        </Field>
        <Field label="Pay rate per hour (optional)" hint="Used only for labor cost on the Team tab. Customers are billed at the job’s rate.">
          <input className="input" inputMode="decimal" value={pay} onChange={e => setPay(e.target.value)} />
        </Field>
        {!isNew && (
          <label className="flex min-h-12 items-center gap-3 font-semibold">
            <input type="checkbox" className="size-6 accent-[#0a58ff]" checked={active} onChange={e => setActive(e.target.checked)} />
            Active (shown on the clock-in screen)
          </label>
        )}
        {err && <p role="alert" className="font-semibold text-danger dark:text-red-400">{err}</p>}
        <div className="grid grid-cols-2 gap-3">
          {isNew ? <Button onClick={onClose}>Cancel</Button> : <Button variant="danger" onClick={remove}>Delete</Button>}
          <Button variant="primary" onClick={save}>Save</Button>
        </div>
      </div>
    </Sheet>
  );
}
