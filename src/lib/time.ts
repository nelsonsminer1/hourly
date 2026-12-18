const pad = (n: number) => String(n).padStart(2, '0');

/** Elapsed ms for a timer started at `startedAt`. Never negative (guards against clock changes). */
export function elapsedMs(startedAt: number, now: number = Date.now()): number {
  return Math.max(0, now - startedAt);
}

/** 3725000 -> "1:02:05" */
export function formatClock(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

/** Whole minutes in an entry, rounded to the nearest minute */
export function entryMinutes(e: { start: number; end: number }): number {
  return Math.max(0, Math.round((e.end - e.start) / 60000));
}

/** 150 -> "2:30" */
export function formatHM(minutes: number): string {
  const m = Math.round(minutes);
  return `${Math.floor(m / 60)}:${pad(m % 60)}`;
}

/** Local calendar date for an epoch ms, as YYYY-MM-DD */
export function localDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local HH:MM for an epoch ms */
export function localTime(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "2026-12-18" + "09:30" -> epoch ms in local time */
export function fromLocal(date: string, time = '00:00'): number {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  return new Date(y, mo - 1, d, h || 0, mi || 0).getTime();
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return localDate(new Date(y, m - 1, d + days).getTime());
}

export function today(now: number = Date.now()): string {
  return localDate(now);
}

/** Monday 00:00 local of the week containing `now` */
export function startOfWeek(now: number = Date.now()): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

export function startOfMonth(now: number = Date.now()): number {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}

export function prettyDate(date: string): string {
  return new Date(fromLocal(date)).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function dayHeading(date: string): string {
  return new Date(fromLocal(date)).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

/** "1:30", "1.5", "90m" -> minutes; NaN if unreadable */
export function parseDuration(v: string): number {
  const t = v.trim().toLowerCase();
  if (!t) return NaN;
  if (t.includes(':')) {
    const [h, m] = t.split(':');
    if (!/^\d*$/.test(h) || !/^\d*$/.test(m)) return NaN;
    return (Number(h) || 0) * 60 + (Number(m) || 0);
  }
  if (t.endsWith('m')) return Math.round(Number(t.slice(0, -1)));
  return Math.round(Number(t.replace(/h$/, '').replace(',', '.')) * 60);
}

interface TimerTimes { startedAt: number; pausedAt?: number | null; segments?: { start: number; end: number }[] }

/** Time worked on a timer, leaving out any paused stretches. */
export function timerElapsedMs(t: TimerTimes, now: number = Date.now()): number {
  const done = (t.segments ?? []).reduce((s, x) => s + Math.max(0, x.end - x.start), 0);
  return done + (t.pausedAt != null ? 0 : elapsedMs(t.startedAt, now));
}

/** When the timer was first started (before any pauses). */
export function timerFirstStart(t: TimerTimes): number {
  return t.segments?.[0]?.start ?? t.startedAt;
}

/** The Monday (YYYY-MM-DD) of the Monday–Saturday work week an entry starting at `ms` falls in; null on a Sunday. */
export function workWeek(ms: number): string | null {
  if (new Date(ms).getDay() === 0) return null;
  return localDate(startOfWeek(ms));
}

/** "2026-12-14" (a Monday) -> "2026-12-19" (that Saturday) */
export function weekSaturday(monday: string): string {
  return addDays(monday, 5);
}
