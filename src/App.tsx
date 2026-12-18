import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState, type ReactNode } from 'react';
import { PinPad } from './components/PinPad';
import { Button, useNow, useToast } from './components/ui';
import { db } from './db';
import { useSettingsLoaded, useWeeklyInvoices } from './hooks';
import { LockCtx } from './lock';
import { checkSecret, normalizeCode } from './lib/pin';
import { formatClock, timerElapsedMs } from './lib/time';
import { Clients } from './screens/Clients';
import { Entries } from './screens/Entries';
import { Home } from './screens/Home';
import { Invoices } from './screens/Invoices';
import { Settings } from './screens/Settings';
import { Shop } from './screens/Shop';
import { Team } from './screens/Team';

type Tab = 'home' | 'entries' | 'invoices' | 'clients' | 'team' | 'settings';
const TITLES: Record<Tab, string> = { home: 'Hourly', entries: 'Time log', invoices: 'Invoices', clients: 'Clients', team: 'Team', settings: 'Settings' };
const LABELS: Record<Tab, string> = { ...TITLES, home: 'Timer' };

const icon = (d: ReactNode) => <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const ICONS: Record<Tab, ReactNode> = {
  home: icon(<><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2.5M9 2h6" /></>),
  entries: icon(<><path d="M8 6h12M8 12h12M8 18h12" /><circle cx="4" cy="6" r="1" /><circle cx="4" cy="12" r="1" /><circle cx="4" cy="18" r="1" /></>),
  invoices: icon(<><path d="M6 2h9l4 4v16H6z" /><path d="M14 2v5h5M9 13h7M9 17h5" /></>),
  clients: icon(<><path d="M3 21V8l9-5 9 5v13" /><path d="M9 21v-6h6v6" /></>),
  team: icon(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16 4.8a3.4 3.4 0 0 1 0 6.4M18.5 14.8c1.6.8 2.6 2.5 3 5.2" /></>),
  settings: icon(<><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.9 4.9 7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1" /></>)
};

export default function App() {
  const s = useSettingsLoaded();
  useWeeklyInvoices();
  const [unlocked, setUnlocked] = useState(false);
  const [gate, setGate] = useState<'shop' | 'pin' | 'recover'>('shop');
  const [tab, setTab] = useState<Tab>(() => (localStorage.getItem('hourly.tab') as Tab) || 'home');
  useEffect(() => { localStorage.setItem('hourly.tab', tab); window.scrollTo(0, 0); }, [tab]);

  const shop = !!s?.shopMode && !!s.managerPinHash;
  const locked = shop && !unlocked;
  const lock = () => { setUnlocked(false); setGate('shop'); };
  const unlock = () => { setUnlocked(true); setGate('shop'); };

  // On a shared device, lock again after a few idle minutes or when the app is put away.
  useEffect(() => {
    if (!shop || !unlocked) return;
    const ms = Math.max(1, s!.autoLockMinutes || 2) * 60_000;
    let t = setTimeout(lock, ms);
    const reset = () => { clearTimeout(t); t = setTimeout(lock, ms); };
    const hide = () => document.visibilityState === 'hidden' && lock();
    addEventListener('pointerdown', reset);
    addEventListener('keydown', reset);
    document.addEventListener('visibilitychange', hide);
    return () => { clearTimeout(t); removeEventListener('pointerdown', reset); removeEventListener('keydown', reset); document.removeEventListener('visibilitychange', hide); };
  }, [shop, unlocked, s?.autoLockMinutes]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!s) return null; // settings still loading: show nothing rather than flash the unlocked app

  if (locked) {
    if (gate === 'pin') {
      return (
        <div className="px-safe pt-safe">
          <PinPad
            title="Manager"
            subtitle="Enter the manager PIN"
            onCancel={() => setGate('shop')}
            check={async pin => { const ok = await checkSecret(pin, s.managerPinHash, s.managerPinSalt); if (ok) unlock(); return ok; }}
            extra={<button type="button" className="min-h-12 font-bold underline" onClick={() => setGate('recover')}>Forgot PIN?</button>}
          />
        </div>
      );
    }
    if (gate === 'recover') return <Recover onCancel={() => setGate('pin')} onOk={() => { unlock(); setTab('settings'); }} />;
    return <Shop onManager={() => setGate('pin')} />;
  }

  const tabs = (Object.keys(TITLES) as Tab[]).filter(t => t !== 'team' || shop);
  const current = tabs.includes(tab) ? tab : 'home';

  return (
    <LockCtx.Provider value={{ lock, unlock }}>
      <div className="mx-auto flex min-h-full max-w-2xl flex-col">
        <header className="no-print sticky top-0 z-20 border-t-[6px] border-accent bg-white/95 pt-safe backdrop-blur dark:bg-[#0e0e0e]/95">
          <div className="flex min-h-14 items-center justify-between gap-3 border-b-[3px] border-black px-safe dark:border-neutral-200">
            <h1 className="text-2xl font-black tracking-tight">{TITLES[current]}</h1>
            <div className="flex items-center gap-2">
              {current !== 'home' && <RunningClock onClick={() => setTab('home')} />}
              {shop && <Button variant="primary" className="min-h-11 px-3" onClick={lock}>Lock</Button>}
            </div>
          </div>
        </header>

        <main className="flex-1 px-safe pt-5 pb-[calc(6rem+env(safe-area-inset-bottom))]">
          {current === 'home' && <Home go={setTab} />}
          {current === 'entries' && <Entries />}
          {current === 'invoices' && <Invoices />}
          {current === 'clients' && <Clients />}
          {current === 'team' && <Team />}
          {current === 'settings' && <Settings />}
        </main>

        <nav aria-label="Sections" className="no-print fixed inset-x-0 bottom-0 z-30 border-t-[3px] border-black bg-white pb-safe dark:border-neutral-200 dark:bg-[#0e0e0e]">
          <div className="mx-auto grid max-w-2xl px-[env(safe-area-inset-left)]" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
            {tabs.map(t => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                aria-current={current === t ? 'page' : undefined}
                className={`flex min-h-16 flex-col items-center justify-center gap-0.5 border-t-4 text-xs font-bold ${current === t ? 'border-accent text-accent-ink dark:text-accent-light' : 'border-transparent'}`}
              >
                {ICONS[t]}
                {LABELS[t]}
              </button>
            ))}
          </div>
        </nav>
      </div>
    </LockCtx.Provider>
  );
}

/** Reset a forgotten manager PIN with the recovery code shown when the PIN was set. */
function Recover({ onCancel, onOk }: { onCancel: () => void; onOk: () => void }) {
  const s = useSettingsLoaded();
  const toast = useToast();
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  return (
    <div className="mx-auto max-w-sm px-safe pt-safe py-8">
      <h2 className="text-3xl font-extrabold">Forgot PIN</h2>
      <p className="mt-2">Enter the recovery code you wrote down when you set the manager PIN. You can then set a new PIN in Settings.</p>
      <label className="mt-5 block"><span className="label">Recovery code</span>
        <input className="input num uppercase tracking-widest" value={code} onChange={e => { setCode(e.target.value); setErr(''); }} placeholder="XXXX-XXXX" autoComplete="off" autoCapitalize="characters" />
      </label>
      {err && <p role="alert" className="mt-2 font-semibold text-danger dark:text-red-400">{err}</p>}
      <div className="mt-5 grid grid-cols-2 gap-3">
        <Button onClick={onCancel}>Back</Button>
        <Button variant="primary" onClick={async () => {
          if (s && await checkSecret(normalizeCode(code), s.recoveryHash, s.recoverySalt)) { toast('Unlocked. Set a new manager PIN under Shop mode.'); onOk(); }
          else setErr('That code doesn’t match.');
        }}>Unlock</Button>
      </div>
    </div>
  );
}

/** Header clock while your own timer runs. Ticks on its own so the rest of the app doesn't redraw every second. */
function RunningClock({ onClick }: { onClick: () => void }) {
  const timer = useLiveQuery(() => db.timer.get('current'), []);
  const now = useNow(!!timer && timer.pausedAt == null);
  if (!timer) return null;
  const paused = timer.pausedAt != null;
  return (
    <button type="button" onClick={onClick} className={`num flex min-h-11 items-center gap-2 px-3 font-bold ${paused ? 'border-2 border-accent text-accent-ink dark:text-accent-light' : 'bg-accent text-white'}`} aria-label={paused ? 'Timer paused, go to timer' : 'Timer running, go to timer'}>
      {paused ? <span aria-hidden="true">❚❚</span> : <span className="size-2 animate-pulse rounded-full bg-white motion-reduce:animate-none" />}
      {formatClock(timerElapsedMs(timer, now))}
    </button>
  );
}
