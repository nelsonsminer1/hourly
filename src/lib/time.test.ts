import { describe, expect, it } from 'vitest';
import { addDays, elapsedMs, entryMinutes, formatClock, formatHM, fromLocal, localDate, parseDuration, startOfMonth, startOfWeek } from './time';

const at = (y: number, mo: number, d: number, h = 0, mi = 0, s = 0) => new Date(y, mo - 1, d, h, mi, s).getTime();

describe('timer', () => {
  it('measures elapsed time from the stored start, so a closed app or locked phone loses nothing', () => {
    const startedAt = at(2026, 12, 18, 9, 0, 0);
    // The app is "closed" — nothing ticks. Reopened 2h 17m 42s later:
    const reopened = at(2026, 12, 18, 11, 17, 42);
    expect(formatClock(elapsedMs(startedAt, reopened))).toBe('2:17:42');
  });
  it('keeps counting across midnight and past 24 hours', () => {
    const startedAt = at(2026, 12, 18, 23, 30);
    expect(formatClock(elapsedMs(startedAt, at(2026, 12, 19, 0, 45)))).toBe('1:15:00');
    expect(formatClock(elapsedMs(startedAt, at(2026, 12, 20, 0, 30)))).toBe('25:00:00');
  });
  it('never shows negative time if the clock moves backwards', () => {
    expect(elapsedMs(1000, 500)).toBe(0);
    expect(formatClock(0)).toBe('0:00:00');
  });
  it('formats clock and hours:minutes', () => {
    expect(formatClock(3_725_000)).toBe('1:02:05');
    expect(formatClock(59_999)).toBe('0:00:59');
    expect(formatHM(150)).toBe('2:30');
    expect(formatHM(5)).toBe('0:05');
  });
  it('rounds entries to the nearest minute', () => {
    const s = at(2026, 1, 5, 9);
    expect(entryMinutes({ start: s, end: s + 90 * 60_000 })).toBe(90);
    expect(entryMinutes({ start: s, end: s + 29_000 })).toBe(0);
    expect(entryMinutes({ start: s, end: s + 31_000 })).toBe(1);
  });
});

describe('dates', () => {
  it('round-trips local dates and times', () => {
    const ms = fromLocal('2026-12-18', '09:30');
    expect(localDate(ms)).toBe('2026-12-18');
    expect(new Date(ms).getHours()).toBe(9);
  });
  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-18', 14)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });
  it('starts weeks on Monday and months on the 1st', () => {
    expect(localDate(startOfWeek(at(2026, 12, 18, 15)))).toBe('2026-12-14'); // Friday -> Monday
    expect(localDate(startOfWeek(at(2026, 12, 20, 15)))).toBe('2026-12-14'); // Sunday -> previous Monday
    expect(localDate(startOfWeek(at(2026, 12, 14, 0)))).toBe('2026-12-14'); // Monday itself
    expect(localDate(startOfMonth(at(2026, 12, 18)))).toBe('2026-12-01');
  });
});

describe('manual entry duration', () => {
  it('reads h:mm, decimal hours and minutes', () => {
    expect(parseDuration('1:30')).toBe(90);
    expect(parseDuration('0:05')).toBe(5);
    expect(parseDuration('1.5')).toBe(90);
    expect(parseDuration('1,25')).toBe(75);
    expect(parseDuration('2h')).toBe(120);
    expect(parseDuration('45m')).toBe(45);
  });
  it('rejects junk', () => {
    expect(parseDuration('')).toBeNaN();
    expect(parseDuration('abc')).toBeNaN();
    expect(parseDuration('1:x')).toBeNaN();
  });
});
