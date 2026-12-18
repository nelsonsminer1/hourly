import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { pauseTimer, resumeTimer, startTimer, stopTimerEntries } from '../actions';
import { EntryRow } from '../components/EntryRow';
import { EntrySheet } from '../components/EntrySheet';
import { ProjectSelect } from '../components/ProjectSelect';
import { Button, Empty, Heading, useNow, useToast } from '../components/ui';
import { db, type Entry } from '../db';
import { useClientsProjects, useEmployees, useSettings } from '../hooks';
import { effectiveRate } from '../lib/invoice';
import { amountCents, formatMoney, hoursFromMinutes } from '../lib/money';
import { invoiceTotals, sumEntries } from '../lib/stats';
import { entryMinutes, formatClock, formatHM, startOfMonth, startOfWeek, timerElapsedMs, timerFirstStart } from '../lib/time';

export function Home({ go }: { go: (tab: 'clients' | 'invoices' | 'entries') => void }) {
  const { clients, projects, clientMap, projectMap } = useClientsProjects();
  const { employeeMap } = useEmployees();
  const s = useSettings();
  const toast = useToast();
  const timer = useLiveQuery(async () => (await db.timer.get('current')) ?? null, []);
  const now = useNow(!!timer && timer.pausedAt == null);
  const [projectId, setProjectId] = useState<number | null>(() => Number(localStorage.getItem('hourly.lastProject')) || null);
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState<Entry | null>(null);
  const [adding, setAdding] = useState(false);

  // Load the running timer's project and note into the form when it starts (or on another launch).
  const firstStart = timer ? timerFirstStart(timer) : null;
  useEffect(() => {
    if (timer) { setProjectId(timer.projectId); setNote(timer.note); }
  }, [firstStart]); // eslint-disable-line react-hooks/exhaustive-deps

  const weekStart = startOfWeek(now), monthStart = startOfMonth(now);
  const monthKey = `${weekStart}|${monthStart}`;
  const entries = useLiveQuery(() => db.entries.where('start').aboveOrEqual(Math.min(weekStart, monthStart)).toArray(), [monthKey], []);
  const recent = useLiveQuery(() => db.entries.orderBy('start').reverse().limit(6).toArray(), [], []);
  const invoices = useLiveQuery(() => db.invoices.toArray(), [], []);
  const unbilled = useLiveQuery(async () => (await db.entries.toArray()).filter(e => e.invoiceId == null), [], []);

  const nextMonth = new Date(monthStart); nextMonth.setMonth(nextMonth.getMonth() + 1);
  const week = sumEntries(entries, weekStart, weekStart + 7 * 864e5, projectMap, clientMap);
  const month = sumEntries(entries, monthStart, nextMonth.getTime(), projectMap, clientMap);
  const inv = invoiceTotals(invoices);
  const unbilledCents = sumEntries(unbilled, 0, Infinity, projectMap, clientMap).cents;

  const running = !!timer;
  const paused = timer?.pausedAt != null;
  const ms = timer ? timerElapsedMs(timer, now) : 0;
  const p = projectId != null ? projectMap.get(projectId) : undefined;
  const rate = effectiveRate(p, p ? clientMap.get(p.clientId) : undefined);
  const money = (c: number) => formatMoney(c, s.currency);

  function pick(id: number | null) {
    setProjectId(id);
    if (id != null) localStorage.setItem('hourly.lastProject', String(id));
    if (timer) db.timer.update('current', { projectId: id });
  }
  function changeNote(v: string) {
    setNote(v);
    if (timer) db.timer.update('current', { note: v });
  }
  async function toggle() {
    if (!running) {
      await startTimer(projectId, note);
      return;
    }
    const t = timer!;
    const es = await stopTimerEntries();
    if (!es.length) return;
    setNote('');
    const minutes = es.reduce((m, e) => m + entryMinutes(e), 0);
    toast(`Logged ${formatHM(minutes)} to ${projectMap.get(es[0].projectId)?.name ?? 'project'}`, async () => {
      await db.entries.bulkDelete(es.map(e => e.id!));
      await db.timer.put(t);
    });
  }

  if (!projects.length) {
    return (
      <div className="py-6">
        <div className="num text-[clamp(64px,22vw,140px)] font-black leading-none tracking-tight">0:00:00</div>
        <p className="mt-4 max-w-prose text-lg">Add a client and a project with your hourly rate, then the timer is one tap away and every minute is priced for your invoices.</p>
        <Button variant="accent" className="mt-6 w-full text-lg" onClick={() => go('clients')}>Add your first client</Button>
      </div>
    );
  }

  return (
    <div className="pb-4">
      <section aria-label="Timer" className="pt-2">
        <div
          className={`num text-[clamp(64px,22vw,150px)] font-black leading-[0.9] tracking-tight ${running && !paused ? 'text-accent' : ''} ${paused ? 'opacity-50' : ''}`}
          aria-label={`${paused ? 'Paused at' : 'Elapsed'} ${formatClock(ms)}`}
        >
          {formatClock(ms)}
        </div>
        <p className="num mt-2 min-h-6 text-neutral-500">
          {running
            ? `${paused ? 'Paused' : `Since ${new Date(firstStart!).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`}${rate ? ` · ${money(amountCents(hoursFromMinutes(ms / 60000), rate))} so far` : ''}`
            : p ? `${money(Math.round(rate * 100))}/hr` : 'Pick a project to start'}
        </p>
        <div className="mt-5 grid gap-3">
          <label className="sr-only" htmlFor="timer-project">Project</label>
          <ProjectSelect id="timer-project" value={projectId} onChange={pick} clients={clients} projects={projects} allowNew />
          <label className="sr-only" htmlFor="timer-note">Note</label>
          <input id="timer-note" className="input" value={note} onChange={e => changeNote(e.target.value)} placeholder="Add a note (optional)" autoComplete="off" />
          {running ? (
            <div className="grid grid-cols-2 gap-3">
              <Button
                variant={paused ? 'accent' : 'plain'}
                className="min-h-20 text-2xl"
                onClick={() => (paused ? resumeTimer() : pauseTimer())}
              >
                {paused ? 'Resume' : 'Pause'}
              </Button>
              <Button variant="primary" className="min-h-20 text-2xl" onClick={toggle}>Stop</Button>
            </div>
          ) : (
            <Button variant="accent" className="min-h-20 text-2xl" disabled={projectId == null} onClick={toggle}>Start</Button>
          )}
          <Button onClick={() => setAdding(true)}>Add time manually</Button>
        </div>
      </section>

      <section aria-label="Totals" className="rule mt-8 grid grid-cols-2 gap-x-4">
        <Stat label="This week" big={formatHM(week.minutes)} small={money(week.cents)} />
        <Stat label="This month" big={formatHM(month.minutes)} small={money(month.cents)} />
        <button type="button" className="text-left" onClick={() => go('invoices')}>
          <Stat label={`Unpaid · ${inv.unpaidCount} sent`} big={money(inv.unpaidCents)} hot small={inv.draftCount ? `${money(inv.draftCents)} in drafts` : 'No drafts'} />
        </button>
        <button type="button" className="text-left" onClick={() => go('invoices')}>
          <Stat label="Not invoiced yet" big={money(unbilledCents)} small="Tap to invoice" />
        </button>
      </section>

      <Heading right={<button type="button" className="min-h-12 px-2 font-bold underline" onClick={() => go('entries')}>All time</button>}>Recent</Heading>
      <div className="rule">
        {recent.length ? recent.map(e => {
          const pr = projectMap.get(e.projectId);
          return <EntryRow key={e.id} e={e} project={pr} client={pr ? clientMap.get(pr.clientId) : undefined} currency={s.currency} onClick={() => setEditing(e)} who={e.employeeId != null ? employeeMap.get(e.employeeId)?.name : undefined} />;
        }) : <Empty>Nothing logged yet. Tap Start, then Stop when you’re done.</Empty>}
      </div>
      <EntrySheet open={!!editing} entry={editing} onClose={() => setEditing(null)} />
      <EntrySheet open={adding} entry={null} defaults={{ projectId, note }} onClose={() => setAdding(false)} />
    </div>
  );
}

function Stat({ label, big, small, hot }: { label: string; big: string; small: string; hot?: boolean }) {
  return (
    <div className="border-b border-neutral-300 py-3 dark:border-neutral-700">
      <div className="text-sm text-neutral-500">{label}</div>
      <div className={`num text-[clamp(24px,7vw,36px)] font-extrabold leading-tight ${hot ? 'text-accent-ink dark:text-accent-light' : ''}`}>{big}</div>
      <div className="num text-sm text-neutral-500">{small}</div>
    </div>
  );
}
