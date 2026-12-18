import type { Client, Project } from '../db';

export function ProjectSelect({ id, value, onChange, clients, projects, includeArchived = false }: {
  id?: string;
  value: number | null;
  onChange: (id: number | null) => void;
  clients: Client[];
  projects: Project[];
  includeArchived?: boolean;
}) {
  return (
    <select id={id} className="input" value={value ?? ''} onChange={e => onChange(e.target.value ? Number(e.target.value) : null)}>
      <option value="">Choose a project…</option>
      {clients.map(c => {
        const ps = projects.filter(p => p.clientId === c.id && (includeArchived || !p.archived || p.id === value));
        return ps.length ? (
          <optgroup key={c.id} label={c.name}>
            {ps.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </optgroup>
        ) : null;
      })}
    </select>
  );
}
