import { useEffect, useState } from 'react';
import { db, type Entry } from '../db';
import { useClientsProjects } from '../hooks';
import { formatHM, fromLocal, localDate, localTime, today } from '../lib/time';
import { Button, Field, Sheet, useToast } from './ui';
import { ProjectSelect } from './ProjectSelect';

/** Add a past entry (entry = null) or edit an existing one. */
export function EntrySheet({ open, entry, onClose }: { open: boolean; entry: Entry | null; onClose: () => void }) {
  const { clients, projects } = useClientsProjects();
  const toast = useToast();
  const [projectId, setProjectId] = useState<number | null>(null);
  const [date, setDate] = useState(today());
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('10:00');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const invoice = useInvoiceNumber(entry?.invoiceId ?? null);

  useEffect(() => {
    if (!open) return;
    setError('');
    if (entry) {
      setProjectId(entry.projectId);
      setDate(localDate(entry.start));
      setStart(localTime(entry.start));
      setEnd(localTime(entry.end));
      setNote(entry.note);
    } else {
      const last = Number(localStorage.getItem('hourly.lastProject')) || null;
      setProjectId(last && projects.some(p => p.id === last) ? last : null);
      setDate(today());
      setStart('09:00');
      setEnd('10:00');
      setNote('');
    }
  }, [open, entry]); // eslint-disable-line react-hooks/exhaustive-deps

  const s = fromLocal(date, start);
  let e = fromLocal(date, end);
  if (e <= s) e += 24 * 3600 * 1000; // ends after midnight
  const minutes = Math.round((e - s) / 60000);

  async function save() {
    if (projectId == null) return setError('Choose a project.');
    if (!date || !start || !end) return setError('Fill in the date, start and end.');
    const rec: Entry = { ...(entry ?? { invoiceId: null }), projectId, start: s, end: e, note: note.trim() };
    if (entry?.id) await db.entries.put({ ...rec, id: entry.id });
    else await db.entries.add(rec);
    localStorage.setItem('hourly.lastProject', String(projectId));
    toast(entry ? 'Entry updated' : `Added ${formatHM(minutes)}`);
    onClose();
  }

  async function remove() {
    if (!entry?.id) return;
    if (entry.invoiceId != null && !confirm(`This time is on invoice ${invoice ?? ''}. Delete it anyway? The invoice won’t change.`)) return;
    const copy = { ...entry };
    await db.entries.delete(entry.id);
    onClose();
    toast('Entry deleted', () => db.entries.put(copy));
  }

  return (
    <Sheet open={open} onClose={onClose} title={entry ? 'Edit time' : 'Add time'}>
      <div className="grid gap-4">
        <Field label="Project">
          <ProjectSelect value={projectId} onChange={setProjectId} clients={clients} projects={projects} />
        </Field>
        <Field label="Date"><input type="date" className="input" value={date} onChange={x => setDate(x.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start"><input type="time" className="input" value={start} onChange={x => setStart(x.target.value)} /></Field>
          <Field label="End"><input type="time" className="input" value={end} onChange={x => setEnd(x.target.value)} /></Field>
        </div>
        <p className="num text-lg font-bold">
          {formatHM(minutes)} hours{localDate(e) !== date && <span className="ml-2 text-sm font-normal text-neutral-500">ends the next day</span>}
        </p>
        <Field label="Note"><input className="input" value={note} onChange={x => setNote(x.target.value)} placeholder="What did you work on?" /></Field>
        {entry?.invoiceId != null && <p className="text-sm text-neutral-500">Already billed on {invoice ?? 'an invoice'}. Changes here won’t change that invoice.</p>}
        {error && <p className="font-semibold text-accent-ink dark:text-red-400" role="alert">{error}</p>}
        <div className="grid grid-cols-2 gap-3">
          {entry ? <Button variant="danger" onClick={remove}>Delete</Button> : <Button onClick={onClose}>Cancel</Button>}
          <Button variant="primary" onClick={save}>Save</Button>
        </div>
      </div>
    </Sheet>
  );
}

function useInvoiceNumber(id: number | null) {
  const [n, setN] = useState<string | null>(null);
  useEffect(() => {
    if (id == null) return setN(null);
    db.invoices.get(id).then(i => setN(i?.number ?? null));
  }, [id]);
  return n;
}
