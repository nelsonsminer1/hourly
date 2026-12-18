import { useEffect, useRef, useState } from 'react';
import { db, type Entry } from '../db';
import { useClientsProjects, useEmployees } from '../hooks';
import { formatHM, fromLocal, localDate, localTime, parseDuration, today } from '../lib/time';
import { Button, Field, Sheet, useToast } from './ui';
import { ProjectSelect } from './ProjectSelect';

/** Rounds an epoch ms down to the last 5 minutes */
const round5 = (ms: number) => ms - (ms % (5 * 60_000));

/**
 * Add a past entry (entry = null) or edit an existing one.
 * `defaults` pre-fills a new entry, e.g. with the timer's project and note.
 */
export function EntrySheet({ open, entry, onClose, defaults }: {
  open: boolean;
  entry: Entry | null;
  onClose: () => void;
  defaults?: { projectId: number | null; note: string; employeeId?: number | null };
}) {
  const { clients, projects } = useClientsProjects();
  const { employees } = useEmployees();
  const [employeeId, setEmployeeId] = useState<number | null>(null);
  const toast = useToast();
  const [projectId, setProjectId] = useState<number | null>(null);
  const [date, setDate] = useState(today());
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('10:00');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [dur, setDur] = useState('1:00');
  const inv = useInvoiceInfo(entry?.invoiceId ?? null);
  const invoice = inv?.number ?? null;
  // A weekly invoice that's still a draft follows changes to its time.
  const live = !!inv?.live;

  useEffect(() => {
    if (!open) return;
    setError('');
    if (entry) {
      setProjectId(entry.projectId);
      setDate(localDate(entry.start));
      setStart(localTime(entry.start));
      setEnd(localTime(entry.end));
      setNote(entry.note);
      setEmployeeId(entry.employeeId ?? null);
    } else {
      setEmployeeId(defaults?.employeeId ?? null);
      const last = defaults?.projectId ?? (Number(localStorage.getItem('hourly.lastProject')) || null);
      setProjectId(last && projects.some(p => p.id === last) ? last : null);
      // Default to the hour that just ended, like a timer stopped now.
      const endAt = round5(Date.now()), startAt = endAt - 3600_000;
      setDate(localDate(startAt));
      setStart(localTime(startAt));
      setEnd(localTime(endAt));
      setNote(defaults?.note ?? '');
    }
  }, [open, entry]); // eslint-disable-line react-hooks/exhaustive-deps

  const s = fromLocal(date, start);
  let e = fromLocal(date, end);
  if (e <= s) e += 24 * 3600 * 1000; // ends after midnight
  const minutes = Math.round((e - s) / 60000);

  // Keep the duration box in step with start/end (unless the person is typing in it).
  const typing = useRef(false);
  useEffect(() => { if (!typing.current) setDur(formatHM(minutes)); }, [minutes]);
  function changeDuration(v: string) {
    setDur(v);
    setError('');
    const m = parseDuration(v);
    if (m > 0 && m < 24 * 60) setEnd(localTime(s + m * 60_000));
  }

  async function save() {
    if (projectId == null) return setError('Choose a project.');
    if (!date || !start || !end) return setError('Fill in the date, start and end.');
    if (parseDuration(dur) !== minutes) return setError('Enter a duration like 1:30, 1.5 or 90m, under 24 hours.');
    const rec: Entry = { ...(entry ?? { invoiceId: null }), projectId, start: s, end: e, note: note.trim(), employeeId };
    if (entry?.id) await db.entries.put({ ...rec, id: entry.id });
    else await db.entries.add(rec);
    localStorage.setItem('hourly.lastProject', String(projectId));
    toast(entry ? 'Entry updated' : `Added ${formatHM(minutes)}`);
    onClose();
  }

  async function remove() {
    if (!entry?.id) return;
    if (entry.invoiceId != null && !confirm(`This time is on invoice ${invoice ?? ''}. Delete it anyway? ${live ? 'It will come off that draft invoice.' : 'The invoice won’t change.'}`)) return;
    const copy = { ...entry };
    await db.entries.delete(entry.id);
    onClose();
    toast('Entry deleted', () => db.entries.put(copy));
  }

  return (
    <Sheet open={open} onClose={onClose} title={entry ? 'Edit time' : 'Add time'}>
      <div className="grid gap-4">
        {employees.length > 0 && (
          <Field label="Who">
            <select className="input" value={employeeId ?? ''} onChange={x => setEmployeeId(x.target.value ? Number(x.target.value) : null)}>
              <option value="">You</option>
              {employees.filter(m => m.active || m.id === employeeId).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="Project">
          <ProjectSelect value={projectId} onChange={setProjectId} clients={clients} projects={projects} allowNew />
        </Field>
        <Field label="Date"><input type="date" className="input" value={date} onChange={x => setDate(x.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start"><input type="time" className="input" value={start} onChange={x => setStart(x.target.value)} /></Field>
          <Field label="End"><input type="time" className="input" value={end} onChange={x => setEnd(x.target.value)} /></Field>
        </div>
        <Field label="Duration" hint={<>Type 1:30, 1.5 or 90m and the end time follows.{localDate(e) !== date && ' Ends the next day.'}</>}>
          <input
            className="input num"
            inputMode="decimal"
            value={dur}
            onFocus={() => { typing.current = true; }}
            onBlur={() => { typing.current = false; if (parseDuration(dur) === minutes) setDur(formatHM(minutes)); }}
            onChange={x => changeDuration(x.target.value)}
          />
        </Field>
        <Field label="Note"><input className="input" value={note} onChange={x => setNote(x.target.value)} placeholder="What did you work on?" /></Field>
        {entry?.invoiceId != null && <p className="text-sm text-neutral-500">{live ? `On the weekly draft ${invoice ?? ''}. Changes here update that invoice.` : `Already billed on ${invoice ?? 'an invoice'}. Changes here won’t change that invoice.`}</p>}
        {error && <p className="font-semibold text-danger dark:text-red-400" role="alert">{error}</p>}
        <div className="grid grid-cols-2 gap-3">
          {entry ? <Button variant="danger" onClick={remove}>Delete</Button> : <Button onClick={onClose}>Cancel</Button>}
          <Button variant="primary" onClick={save}>Save</Button>
        </div>
      </div>
    </Sheet>
  );
}

function useInvoiceInfo(id: number | null) {
  const [n, setN] = useState<{ number: string; live: boolean } | null>(null);
  useEffect(() => {
    if (id == null) return setN(null);
    db.invoices.get(id).then(i => setN(i ? { number: i.number, live: !!i.week && i.status === 'draft' } : null));
  }, [id]);
  return n;
}
