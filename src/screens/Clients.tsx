import { useEffect, useState } from 'react';
import { Button, Empty, Field, Sheet, useToast } from '../components/ui';
import { db, type Client, type Project } from '../db';
import { useClientsProjects, useSettings } from '../hooks';
import { formatMoney } from '../lib/money';

export function Clients() {
  const { clients, projects } = useClientsProjects();
  const s = useSettings();
  const [client, setClient] = useState<Client | 'new' | null>(null);
  const [project, setProject] = useState<{ p: Project | null; clientId: number } | null>(null);
  const rate = (r: number) => `${formatMoney(Math.round(r * 100), s.currency)}/hr`;

  return (
    <div>
      <Button variant="primary" className="w-full text-lg" onClick={() => setClient('new')}>Add client</Button>
      {!clients.length && <Empty>Add a client with their hourly rate. Then add a project for them; projects can have their own rate.</Empty>}
      {clients.map(c => {
        const ps = projects.filter(p => p.clientId === c.id);
        return (
          <section key={c.id} className="mt-8">
            <button type="button" onClick={() => setClient(c)} className="rule grid w-full grid-cols-[minmax(0,1fr)_auto] items-end gap-3 pt-3 text-left">
              <span className="min-w-0">
                <span className="block truncate text-2xl font-extrabold">{c.name}</span>
                <span className="block truncate text-sm text-neutral-500">{c.email || 'Tap to add email and address'}</span>
              </span>
              <span className="num font-bold">{rate(c.rate)}</span>
            </button>
            <div className="mt-2">
              {ps.map(p => (
                <button key={p.id} type="button" onClick={() => setProject({ p, clientId: c.id! })} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-neutral-300 py-3 text-left dark:border-neutral-700">
                  <span className={`truncate ${p.archived ? 'text-neutral-500 line-through' : 'font-semibold'}`}>{p.name}</span>
                  <span className="num text-sm text-neutral-500">{p.rate != null ? rate(p.rate) : 'Client rate'}</span>
                </button>
              ))}
              <button type="button" onClick={() => setProject({ p: null, clientId: c.id! })} className="min-h-12 w-full text-left font-bold text-accent-ink dark:text-red-400">+ Add project</button>
            </div>
          </section>
        );
      })}
      <ClientSheet client={client} onClose={() => setClient(null)} onCreated={id => setProject({ p: null, clientId: id })} />
      <ProjectSheet state={project} clients={clients} onClose={() => setProject(null)} />
    </div>
  );
}

function ClientSheet({ client, onClose, onCreated }: { client: Client | 'new' | null; onClose: () => void; onCreated: (id: number) => void }) {
  const toast = useToast();
  const [f, setF] = useState({ name: '', email: '', address: '', rate: '' });
  const [err, setErr] = useState('');
  useEffect(() => {
    setErr('');
    if (client && client !== 'new') setF({ name: client.name, email: client.email, address: client.address, rate: String(client.rate) });
    else setF({ name: '', email: '', address: '', rate: '' });
  }, [client]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(x => ({ ...x, [k]: e.target.value }));

  async function save() {
    const rate = Number(f.rate);
    if (!f.name.trim()) return setErr('Give the client a name.');
    if (!(rate >= 0) || f.rate.trim() === '') return setErr('Enter an hourly rate (0 is fine).');
    const rec = { name: f.name.trim(), email: f.email.trim(), address: f.address.trim(), rate };
    if (client && client !== 'new') { await db.clients.update(client.id!, rec); onClose(); toast('Client saved'); }
    else {
      const id = (await db.clients.add({ ...rec, createdAt: Date.now() })) as number;
      onClose();
      toast('Client added — now add a project');
      onCreated(id);
    }
  }
  async function remove() {
    if (!client || client === 'new') return;
    const ps = (await db.projects.where('clientId').equals(client.id!).primaryKeys()) as number[];
    const n = await db.entries.where('projectId').anyOf(ps).count();
    if (n) return setErr(`${client.name} has ${n} time entries, so they can’t be deleted. Archive their projects instead.`);
    if (!confirm(`Delete ${client.name}?`)) return;
    await db.transaction('rw', db.clients, db.projects, async () => { await db.projects.bulkDelete(ps); await db.clients.delete(client.id!); });
    onClose();
    toast('Client deleted');
  }

  return (
    <Sheet open={!!client} onClose={onClose} title={client === 'new' ? 'New client' : 'Edit client'}>
      <div className="grid gap-4">
        <Field label="Name"><input className="input" value={f.name} onChange={set('name')} autoComplete="organization" /></Field>
        <Field label="Hourly rate"><input className="input" inputMode="decimal" value={f.rate} onChange={set('rate')} placeholder="85" /></Field>
        <Field label="Email"><input className="input" type="email" value={f.email} onChange={set('email')} autoComplete="off" /></Field>
        <Field label="Address"><textarea className="input" value={f.address} onChange={set('address')} /></Field>
        {err && <p role="alert" className="font-semibold text-accent-ink dark:text-red-400">{err}</p>}
        <div className="grid grid-cols-2 gap-3">
          {client !== 'new' ? <Button variant="danger" onClick={remove}>Delete</Button> : <Button onClick={onClose}>Cancel</Button>}
          <Button variant="primary" onClick={save}>Save</Button>
        </div>
      </div>
    </Sheet>
  );
}

const DEFAULT_PROJECT = 'General';

function ProjectSheet({ state, clients, onClose }: { state: { p: Project | null; clientId: number } | null; clients: Client[]; onClose: () => void }) {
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
    if (state?.p) await db.projects.update(state.p.id!, rec);
    else {
      const id = await db.projects.add({ ...rec, createdAt: Date.now() });
      localStorage.setItem('hourly.lastProject', String(id));
    }
    onClose();
    toast('Project saved');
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
            <input type="checkbox" className="size-6 accent-[#e4002b]" checked={archived} onChange={e => setArchived(e.target.checked)} />
            Archived (hidden from the timer)
          </label>
        )}
        {err && <p role="alert" className="font-semibold text-accent-ink dark:text-red-400">{err}</p>}
        <div className="grid grid-cols-2 gap-3">
          {state?.p ? <Button variant="danger" onClick={remove}>Delete</Button> : <Button onClick={onClose}>Cancel</Button>}
          <Button variant="primary" onClick={save}>Save</Button>
        </div>
      </div>
    </Sheet>
  );
}
