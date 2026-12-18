import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { EntryRow } from '../components/EntryRow';
import { EntrySheet } from '../components/EntrySheet';
import { Button, Empty, Segmented } from '../components/ui';
import { db, type Entry } from '../db';
import { useClientsProjects, useEmployees, useSettings } from '../hooks';
import { dayHeading, entryMinutes, formatHM, localDate } from '../lib/time';

type Filter = 'all' | 'unbilled' | 'billed';
const PAGE = 150;

export function Entries() {
  const { clients, clientMap, projectMap } = useClientsProjects();
  const s = useSettings();
  const [filter, setFilter] = useState<Filter>('all');
  const [clientId, setClientId] = useState<number | null>(null);
  const { employees, employeeMap } = useEmployees();
  const [who, setWho] = useState<string>('all'); // 'all' | 'me' | employee id
  const [limit, setLimit] = useState(PAGE);
  const [sheet, setSheet] = useState<{ entry: Entry | null } | null>(null);
  const all = useLiveQuery(() => db.entries.orderBy('start').reverse().toArray(), [], []);

  const list = all.filter(e =>
    (filter === 'all' || (filter === 'billed') === (e.invoiceId != null)) &&
    (clientId == null || projectMap.get(e.projectId)?.clientId === clientId) &&
    (who === 'all' || (who === 'me' ? e.employeeId == null : e.employeeId === Number(who))));
  const shown = list.slice(0, limit);
  const days: [string, Entry[]][] = [];
  for (const e of shown) {
    const d = localDate(e.start);
    if (days.at(-1)?.[0] === d) days.at(-1)![1].push(e);
    else days.push([d, [e]]);
  }

  return (
    <div>
      <div className="grid gap-3">
        <Button variant="primary" className="text-lg" onClick={() => setSheet({ entry: null })}>Add past time</Button>
        <Segmented label="Show" value={filter} onChange={setFilter} options={[['all', 'All'], ['unbilled', 'Unbilled'], ['billed', 'Billed']]} />
        <select aria-label="Client" className="input" value={clientId ?? ''} onChange={e => setClientId(e.target.value ? Number(e.target.value) : null)}>
          <option value="">All clients</option>
          {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {employees.length > 0 && (
          <select aria-label="Who" className="input" value={who} onChange={e => setWho(e.target.value)}>
            <option value="all">Everyone</option>
            <option value="me">You</option>
            {employees.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        )}
      </div>
      {!days.length && <Empty>{all.length ? 'No entries match.' : 'No time logged yet. Use the timer, or add time you worked earlier.'}</Empty>}
      {days.map(([d, es]) => (
        <section key={d} className="mt-6">
          <h3 className="flex justify-between border-b-[3px] border-black pb-1 font-extrabold dark:border-neutral-200">
            <span>{dayHeading(d)}</span>
            <span className="num">{formatHM(es.reduce((t, e) => t + entryMinutes(e), 0))}</span>
          </h3>
          {es.map(e => {
            const p = projectMap.get(e.projectId);
            return <EntryRow key={e.id} e={e} project={p} client={p ? clientMap.get(p.clientId) : undefined} currency={s.currency} onClick={() => setSheet({ entry: e })} who={e.employeeId != null ? employeeMap.get(e.employeeId)?.name : undefined} />;
          })}
        </section>
      ))}
      {list.length > limit && <Button className="mt-6 w-full" onClick={() => setLimit(l => l + PAGE)}>Show older</Button>}
      <EntrySheet open={!!sheet} entry={sheet?.entry ?? null} onClose={() => setSheet(null)} />
    </div>
  );
}
