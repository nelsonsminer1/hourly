import { useEffect, useState } from 'react';
import { db, type Client, type Project } from '../db';
import { Button, Field, Sheet, useToast } from './ui';

const DEFAULT_PROJECT = 'General';

/** Add (p = null) or edit a project. `onSaved` gets the project's id, e.g. to pick a project just made. */
export function ProjectSheet({ state, clients, onClose, onSaved }: { state: { p: Project | null; clientId: number } | null; clients: Client[]; onClose: () => void; onSaved?: (id: number) => void }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [rate, setRate] = useState('');
  const [clientId, setClientId] = useState<number>(0);
  const [archived, setArchived] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!state) return;
    setErr('');
    setName(state.p?.name ?? '');
    setRate(state.p?.rate != null ? String(state.p.rate) : '');
    setClientId(state.p?.clientId ?? state.clientId);
    setArchived(state.p?.archived ?? false);
  }, [state]);
  const client = clients.find(c => c.id === clientId);

  async function save() {
    // New projects may be left unnamed; they become "General" so the client can be timed right away.
    if (!name.trim() && state?.p) return setErr('Give the project a name.');
    const r = rate.trim() === '' ? null : Number(rate);
    if (r != null && !(r >= 0)) return setErr('The rate must be a number, or leave it blank.');
    const rec = { name: name.trim() || DEFAULT_PROJECT, rate: r, clientId, archived };
    let id = state?.p?.id;
    if (state?.p) await db.projects.update(state.p.id!, rec);
    else {
      id = (await db.projects.add({ ...rec, createdAt: Date.now() })) as number;
      localStorage.setItem('hourly.lastProject', String(id));
    }
    onClose();
    toast('Project saved');
    if (id != null) onSaved?.(id);
  }
  async function remove() {
    const p = state?.p;
    if (!p) return;
    const n = await db.entries.where('projectId').equals(p.id!).count();
    if (n) {
      if (confirm(`${p.name} has ${n} time entries, so it can’t be deleted. Archive it instead? It will be hidden from the timer.`)) {
        await db.projects.update(p.id!, { archived: true });
        onClose();
      }
      return;
    }
    if (!confirm(`Delete ${p.name}?`)) return;
    await db.projects.delete(p.id!);
    onClose();
    toast('Project deleted');
  }

  return (
    <Sheet open={!!state} onClose={onClose} title={state?.p ? 'Edit project' : 'New project'}>
      <div className="grid gap-4">
        <Field label={state?.p ? 'Project name' : 'Project name (optional)'} hint={state?.p ? undefined : `Leave blank to call it “${DEFAULT_PROJECT}”.`}>
          <input className="input" value={name} onChange={e => setName(e.target.value)} placeholder={state?.p ? 'e.g. Website redesign' : DEFAULT_PROJECT} />
        </Field>
        <Field label="Client">
          <select className="input" value={clientId} onChange={e => setClientId(Number(e.target.value))}>
            {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Hourly rate for this project" hint={`Leave blank to use ${client?.name ?? 'the client'}’s rate (${client ? client.rate : 0}).`}>
          <input className="input" inputMode="decimal" value={rate} onChange={e => setRate(e.target.value)} placeholder={client ? String(client.rate) : ''} />
        </Field>
        {state?.p && (
          <label className="flex min-h-12 items-center gap-3 font-semibold">
            <input type="checkbox" className="size-6 accent-[#0a58ff]" checked={archived} onChange={e => setArchived(e.target.checked)} />
            Archived (hidden from the timer)
          </label>
        )}
        {err && <p role="alert" className="font-semibold text-danger dark:text-red-400">{err}</p>}
        <div className="grid grid-cols-2 gap-3">
          {state?.p ? <Button variant="danger" onClick={remove}>Delete</Button> : <Button onClick={onClose}>Cancel</Button>}
          <Button variant="primary" onClick={save}>Save</Button>
        </div>
      </div>
    </Sheet>
  );
}
