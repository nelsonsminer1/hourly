import { useEffect, useRef, useState } from 'react';

/**
 * Four-digit PIN entry with big keys. `check` returns true to accept.
 * After 5 wrong tries the pad pauses for 30 seconds.
 */
export function PinPad({ title, subtitle, check, onCancel, extra }: {
  title: string;
  subtitle?: string;
  check: (pin: string) => Promise<boolean>;
  onCancel?: () => void;
  extra?: React.ReactNode;
}) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fails = useRef(0);
  const [pausedUntil, setPausedUntil] = useState(0);
  const [, force] = useState(0);
  const paused = pausedUntil > Date.now();

  useEffect(() => {
    if (!paused) return;
    const t = setInterval(() => force(x => x + 1), 1000);
    return () => clearInterval(t);
  }, [paused]);

  async function press(d: string) {
    if (busy || paused || pin.length >= 4) return;
    const next = pin + d;
    setPin(next);
    setError('');
    if (next.length < 4) return;
    setBusy(true);
    const ok = await check(next);
    setBusy(false);
    if (ok) { fails.current = 0; return; }
    fails.current += 1;
    setPin('');
    if (fails.current >= 5) { fails.current = 0; setPausedUntil(Date.now() + 30_000); setError('Too many tries. Wait 30 seconds.'); }
    else setError('Wrong PIN. Try again.');
  }

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') setPin(p => p.slice(0, -1));
      else if (e.key === 'Escape') onCancel?.();
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  });

  const wait = Math.ceil((pausedUntil - Date.now()) / 1000);
  const key = 'min-h-18 text-3xl font-bold border-2 border-black active:bg-black active:text-white disabled:opacity-40 dark:border-neutral-300 dark:active:bg-neutral-100 dark:active:text-black';
  return (
    <div className="mx-auto w-full max-w-sm py-4 text-center">
      <h2 className="text-3xl font-extrabold">{title}</h2>
      {subtitle && <p className="mt-1 text-neutral-500">{subtitle}</p>}
      <div className="my-6 flex justify-center gap-4" aria-label={`${pin.length} of 4 digits entered`} role="status">
        {[0, 1, 2, 3].map(i => (
          <span key={i} className={`size-5 rounded-full border-2 border-black dark:border-neutral-200 ${i < pin.length ? 'bg-accent border-accent' : ''}`} />
        ))}
      </div>
      <p className="min-h-6 font-semibold text-danger dark:text-red-400" role="alert">{paused ? `Too many tries. Wait ${wait}s.` : error}</p>
      <div className="mt-3 grid grid-cols-3 gap-3">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(d => (
          <button key={d} type="button" className={key} disabled={paused} onClick={() => press(d)}>{d}</button>
        ))}
        <button type="button" className="min-h-18 text-lg font-bold" onClick={onCancel} disabled={!onCancel}>{onCancel ? 'Cancel' : ''}</button>
        <button type="button" className={key} disabled={paused} onClick={() => press('0')}>0</button>
        <button type="button" className="min-h-18 text-lg font-bold" aria-label="Delete digit" onClick={() => setPin(p => p.slice(0, -1))}>⌫</button>
      </div>
      {extra && <div className="mt-6">{extra}</div>}
    </div>
  );
}
