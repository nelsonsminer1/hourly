import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { Client, Project } from '../db';
import { ProjectSheet } from './ProjectSheet';

const NEW = '__new';

/**
 * Project picker grouped by client. With `allowNew`, the list ends with "+ New project…",
 * which opens the project form and picks the new project once it's saved.
 */
export function ProjectSelect({ id, value, onChange, clients, projects, includeArchived = false, allowNew = false }: {
  id?: string;
  value: number | null;
  onChange: (id: number | null) => void;
  clients: Client[];
  projects: Project[];
  includeArchived?: boolean;
  allowNew?: boolean;
}) {
  const [adding, setAdding] = useState<{ p: null; clientId: number } | null>(null);
  const canAdd = allowNew && clients.length > 0;

  function change(v: string) {
    if (v === NEW) {
      // New projects go under the client of the project picked now, else the first client.
      const current = projects.find(p => p.id === value);
      setAdding({ p: null, clientId: current?.clientId ?? clients[0].id! });
      return; // the select stays on the current project until the new one is saved
    }
    onChange(v ? Number(v) : null);
  }

  return (
    <>
      <select id={id} className="input" value={value ?? ''} onChange={e => change(e.target.value)}>
        <option value="">Choose a project…</option>
        {clients.map(c => {
          const ps = projects.filter(p => p.clientId === c.id && (includeArchived || !p.archived || p.id === value));
          return ps.length ? (
            <optgroup key={c.id} label={c.name}>
              {ps.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </optgroup>
          ) : null;
        })}
        {canAdd && <option value={NEW}>+ New project…</option>}
      </select>
      {canAdd && createPortal(
        <ProjectSheet state={adding} clients={clients} onClose={() => setAdding(null)} onSaved={onChange} />,
        document.body
      )}
    </>
  );
}
