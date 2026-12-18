import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { startTimer, stopTimer, switchJob } from '../actions';
import { PinPad } from '../components/PinPad';
import { ProjectSelect } from '../components/ProjectSelect';
import { Button, useNow } from '../components/ui';
import { db, timerKey, type Employee } from '../db';
import { useClientsProjects, useEmployees, useSettings } from '../hooks';
import { checkSecret } from '../lib/pin';
import { elapsedMs, entryMinutes, formatClock, formatHM, startOfWeek } from '../lib/time';

type View = { kind: 'roster' } | { kind: 'pin'; emp: Employee } | { kind: 'clock'; emp: Employee } | { kind: 'done'; text: string };

/** The shared shop screen: employees clock in and out here. Everything else needs the manager PIN. */
export function Shop({ onManager }: { onManager: () => void }) {
  const { employees } = useEmployees();
  const s = useSettings();
  const [view, setView] = useState<View>({ kind: 'roster' });
  const back = () => setView({ kind: 'roster' });

  // Return to the name list if a screen is left alone (someone walked away mid-way).
  const idle = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (view.kind === 'roster') return;
    const ms = view.kind === 'done' ? 3000 : 30_000;
    const reset = () => { clearTimeout(idle.current); idle.current = setTimeout(back, ms); };
    reset();
    addEventListener('pointerdown', reset);
    return () => { clearTimeout(idle.current); removeEventListener('pointerdown', reset); };
  }, [view]);

  return (
    <div className="mx-auto flex min-h-full max-w-3xl flex-col">
      <header className="sticky top-0 z-20 border-t-[6px] border-accent bg-white pt-safe dark:bg-[#0e0e0e]">
        <div className="flex min-h-16 items-center justify-between gap-3 border-b-[3px] border-black px-safe dark:border-neutral-200">
          <h1 className="truncate text-2xl font-black tracking-tight">{s.businessName || 'Clock in'}</h1>
          <WallClock />
        </div>
      </header>
      <main className="flex-1 px-safe pt-6 pb-[calc(2rem+env(safe-area-inset-bottom))]">
        {view.kind === 'roster' && <Roster employees={employees.filter(e => e.active)} pick={emp => setView({ kind: 'pin', emp })} />}
        {view.kind === 'pin' && (
          <PinPad
            title={`Hi, ${view.emp.name}`}
            subtitle="Enter your PIN"
            onCancel={back}
            check={async pin => {
              const ok = await checkSecret(pin, view.emp.pinHash, view.emp.pinSalt);
              if (ok) setView({ kind: 'clock', emp: view.emp });
              return ok;
            }}
          />
        )}
        {view.kind === 'clock' && <EmployeeClock emp={view.emp} done={text => setView({ kind: 'done', text })} back={back} />}
        {view.kind === 'done' && (
          <div className="py-16 text-center" role="status">
            <p className="text-4xl font-black">{view.text}</p>
            <Button className="mt-10 min-w-48 text-lg" onClick={back}>OK</Button>
          </div>
        )}
      </main>
      {view.kind === 'roster' && (
        <footer className="px-safe pb-[max(1rem,env(safe-area-inset-bottom))] text-center">
          <button type="button" className="min-h-12 px-4 font-bold text-neutral-500 underline" onClick={onManager}>Manager</button>
        </footer>
      )}
    </div>
  );
}

function WallClock() {
  const now = useNow(true);
  return <span className="num text-xl font-bold">{new Date(now).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>;
}

function Roster({ employees, pick }: { employees: Employee[]; pick: (e: Employee) => void }) {
  const timers = useLiveQuery(() => db.timer.toArray(), [], []);
  const { projectMap } = useClientsProjects();
  const now = useNow(timers.length > 0);
  if (!employees.length) {
    return <p className="py-10 text-center text-lg text-neutral-500">No employees yet. Tap Manager below, unlock, and add them in the Team tab.</p>;
  }
  return (
    <>
      <p className="mb-4 text-lg">Tap your name to clock in or out.</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {employees.map(e => {
          const t = timers.find(x => x.id === timerKey(e.id));
          return (
            <button
              key={e.id}
              type="button"
              onClick={() => pick(e)}
              className={`flex min-h-28 flex-col justify-between border-[3px] p-3 text-left ${t ? 'border-accent bg-accent text-white' : 'border-black dark:border-neutral-300'}`}
            >
              <span className="text-2xl font-extrabold leading-tight">{e.name}</span>
              <span className={`num text-sm ${t ? '' : 'text-neutral-500'}`}>
                {t ? <>In · {formatClock(elapsedMs(t.startedAt, now))}<span className="block truncate">{t.projectId != null ? projectMap.get(t.projectId)?.name : ''}</span></> : 'Out'}
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

function EmployeeClock({ emp, done, back }: { emp: Employee; done: (text: string) => void; back: () => void }) {
  const { clients, projects, projectMap } = useClientsProjects();
  const timer = useLiveQuery(async () => (await db.timer.get(timerKey(emp.id))) ?? null, [emp.id]);
  const week = useLiveQuery(async () => (await db.entries.where('employeeId').equals(emp.id!).toArray()).filter(e => e.start >= startOfWeek()), [emp.id], []);
  const now = useNow(!!timer);
  const [projectId, setProjectId] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [switching, setSwitching] = useState(false);
  const [busy, setBusy] = useState(false);

  if (timer === undefined) return null;
  const weekMin = week.reduce((t, e) => t + entryMinutes(e), 0);
  const job = (id: number | null) => (id != null ? projectMap.get(id)?.name ?? 'job' : 'job');

  async function act(f: () => Promise<string>) {
    setBusy(true);
    try { done(await f()); } finally { setBusy(false); }
  }

  const picker = (
    <div className="grid gap-3">
      <label className="block"><span className="label text-lg">Job</span>
        <ProjectSelect value={projectId} onChange={setProjectId} clients={clients} projects={projects} />
      </label>
      <label className="block"><span className="label text-lg">Note (optional)</span>
        <input className="input" value={note} onChange={e => setNote(e.target.value)} placeholder="What are you working on?" autoComplete="off" />
      </label>
    </div>
  );

  return (
    <div className="mx-auto max-w-xl">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-3xl font-extrabold">{emp.name}</h2>
        <span className="num text-neutral-500">{formatHM(weekMin)} this week</span>
      </div>

      {timer ? (
        <>
          <div className="num mt-4 text-[clamp(56px,14vw,120px)] font-black leading-none text-accent">{formatClock(elapsedMs(timer.startedAt, now))}</div>
          <p className="mt-2 text-lg">On <strong>{job(timer.projectId)}</strong>{timer.note ? ` · ${timer.note}` : ''} since {new Date(timer.startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</p>
          {!switching ? (
            <div className="mt-6 grid gap-3">
              <Button variant="primary" className="min-h-20 text-2xl" disabled={busy}
                onClick={() => act(async () => { const e = await stopTimer(emp.id!); return `Clocked out${e ? ` · ${formatHM(entryMinutes(e))}` : ''}. Bye, ${emp.name}!`; })}>
                Clock out
              </Button>
              <Button className="text-lg" onClick={() => { setSwitching(true); setProjectId(null); setNote(''); }}>Switch to another job</Button>
              <Button className="text-lg" onClick={back}>Back</Button>
            </div>
          ) : (
            <div className="mt-6 grid gap-3">
              {picker}
              <Button variant="accent" className="min-h-16 text-xl" disabled={busy || projectId == null || projectId === timer.projectId}
                onClick={() => act(async () => { await switchJob(emp.id!, projectId!, note.trim()); return `Now on ${job(projectId)}.`; })}>
                Switch job
              </Button>
              <Button className="text-lg" onClick={() => setSwitching(false)}>Cancel</Button>
            </div>
          )}
        </>
      ) : (
        <div className="mt-6 grid gap-4">
          {picker}
          <Button variant="accent" className="min-h-20 text-2xl" disabled={busy || projectId == null}
            onClick={() => act(async () => { await startTimer(projectId, note.trim(), emp.id!); return `Clocked in on ${job(projectId)}.`; })}>
            Clock in
          </Button>
          <Button className="text-lg" onClick={back}>Back</Button>
        </div>
      )}
    </div>
  );
}
