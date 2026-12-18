import { createContext, useCallback, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';

type Variant = 'primary' | 'accent' | 'plain' | 'danger';
const variants: Record<Variant, string> = {
  primary: 'bg-black text-white border-black dark:bg-neutral-100 dark:text-black dark:border-neutral-100',
  accent: 'bg-accent text-white border-accent',
  plain: 'bg-transparent border-black dark:border-neutral-300',
  danger: 'bg-transparent border-accent-ink text-accent-ink dark:text-red-400 dark:border-red-400'
};

export function Button({ variant = 'plain', className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type="button"
      {...p}
      className={`min-h-12 border-2 px-4 font-bold active:opacity-70 disabled:opacity-40 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent ${variants[variant]} ${className}`}
    />
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-sm text-neutral-500">{hint}</span>}
    </label>
  );
}

export function Heading({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mt-8 mb-3 flex items-end justify-between gap-3 first:mt-0">
      <h2 className="text-2xl font-extrabold tracking-tight">{children}</h2>
      {right}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-neutral-500">{children}</p>;
}

/** Bottom sheet. Closes on backdrop tap or Escape. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // Keep the latest onClose without re-running the effect below: parents often pass a new
  // function on every render (e.g. once a second while the timer runs).
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // Runs only when the sheet opens, so the cursor is never pulled back to the first field.
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current();
    addEventListener('keydown', k);
    ref.current?.querySelector<HTMLElement>('input,select,textarea')?.focus({ preventScroll: true });
    return () => removeEventListener('keydown', k);
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 sm:items-center" onClick={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={e => e.stopPropagation()}
        className="max-h-[92dvh] w-full max-w-lg overflow-y-auto border-t-[6px] border-accent bg-white px-safe pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] dark:bg-neutral-950"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="text-2xl font-extrabold">{title}</h3>
          <button type="button" onClick={onClose} className="min-h-12 min-w-12 text-lg font-bold" aria-label="Close">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, string][]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid auto-cols-fr grid-flow-col border-2 border-black dark:border-neutral-300">
      {options.map(([v, t]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={`min-h-12 px-2 font-bold ${value === v ? 'bg-black text-white dark:bg-neutral-100 dark:text-black' : ''}`}
        >
          {t}
        </button>
      ))}
    </div>
  );
}

/* ---- toast ---- */
interface ToastMsg { text: string; undo?: () => void; id: number }
const ToastCtx = createContext<(text: string, undo?: () => void) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<ToastMsg | null>(null);
  const show = useCallback((text: string, undo?: () => void) => setMsg({ text, undo, id: Date.now() }), []);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), msg.undo ? 6000 : 3000);
    return () => clearTimeout(t);
  }, [msg]);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {msg && (
        <div role="status" className="no-print fixed inset-x-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[35] mx-auto flex max-w-md items-center justify-between gap-3 bg-black px-4 py-2 text-white dark:bg-neutral-100 dark:text-black">
          <span className="py-2">{msg.text}</span>
          {msg.undo && (
            <button type="button" className="min-h-11 px-3 font-bold text-red-300 dark:text-accent" onClick={() => { msg.undo!(); setMsg(null); }}>
              Undo
            </button>
          )}
        </div>
      )}
    </ToastCtx.Provider>
  );
}

/** Current time, ticking once a second while `active`; also refreshes when the app comes back to the foreground. */
export function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    const vis = () => setNow(Date.now());
    document.addEventListener('visibilitychange', vis);
    addEventListener('focus', vis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis); removeEventListener('focus', vis); };
  }, [active]);
  return now;
}
