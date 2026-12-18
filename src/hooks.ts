import { useLiveQuery } from 'dexie-react-hooks';
import { db, DEFAULT_SETTINGS, type Client, type Employee, type Project, type Settings } from './db';

export function useSettings(): Settings {
  return useLiveQuery(async () => ({ ...DEFAULT_SETTINGS, ...((await db.settings.get('app')) ?? {}) }), [], DEFAULT_SETTINGS);
}

export function useClientsProjects() {
  return useLiveQuery(async () => {
    const clients = (await db.clients.toArray()).sort((a, b) => a.name.localeCompare(b.name));
    const projects = (await db.projects.toArray()).sort((a, b) => a.name.localeCompare(b.name));
    return {
      clients,
      projects,
      clientMap: new Map<number, Client>(clients.map(c => [c.id!, c])),
      projectMap: new Map<number, Project>(projects.map(p => [p.id!, p]))
    };
  }, [], { clients: [], projects: [], clientMap: new Map<number, Client>(), projectMap: new Map<number, Project>() });
}

/** Settings, or undefined while they are still loading (so shop mode never flashes the unlocked app). */
export function useSettingsLoaded(): Settings | undefined {
  return useLiveQuery(async () => ({ ...DEFAULT_SETTINGS, ...((await db.settings.get('app')) ?? {}) }), []);
}

export function useEmployees() {
  return useLiveQuery(async () => {
    const employees = (await db.employees.toArray()).sort((a, b) => a.name.localeCompare(b.name));
    return { employees, employeeMap: new Map<number, Employee>(employees.map(e => [e.id!, e])) };
  }, [], { employees: [] as Employee[], employeeMap: new Map<number, Employee>() });
}
