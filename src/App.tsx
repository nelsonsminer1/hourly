import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState, type ReactNode } from 'react';
import { useNow } from './components/ui';
import { db } from './db';
import { elapsedMs, formatClock } from './lib/time';
import { Clients } from './screens/Clients';
import { Entries } from './screens/Entries';
import { Home } from './screens/Home';
import { Invoices } from './screens/Invoices';
import { Settings } from './screens/Settings';

type Tab = 'home' | 'entries' | 'invoices' | 'clients' | 'settings';
const TITLES: Record<Tab, string> = { home: 'Hourly', entries: 'Time log', invoices: 'Invoices', clients: 'Clients', settings: 'Settings' };

const icon = (d: ReactNode) => <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const ICONS: Record<Tab, ReactNode> = {
  home: icon(<><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2.5M9 2h6" /></>),
  entries: icon(<><path d="M8 6h12M8 12h12M8 18h12" /><circle cx="4" cy="6" r="1" /><circle cx="4" cy="12" r="1" /><circle cx="4" cy="18" r="1" /></>),
  invoices: icon(<><path d="M6 2h9l4 4v16H6z" /><path d="M14 2v5h5M9 13h7M9 17h5" /></>),
  clients: icon(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16 4.8a3.4 3.4 0 0 1 0 6.4M18.5 14.8c1.6.8 2.6 2.5 3 5.2" /></>),
  settings: icon(<><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.9 4.9 7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1" /></>)
};

export default function App() {
  const [tab, setTab] = useState<Tab>(() => (localStorage.getItem('hourly.tab') as Tab) || 'home');
  useEffect(() => { localStorage.setItem('hourly.tab', tab); window.scrollTo(0, 0); }, [tab]);

  return (
    <div className="mx-auto flex min-h-full max-w-2xl flex-col">
      <header className="no-print sticky top-0 z-20 border-t-[6px] border-accent bg-white/95 pt-safe backdrop-blur dark:bg-[#0e0e0e]/95">
        <div className="flex min-h-14 items-center justify-between gap-3 border-b-[3px] border-black px-safe dark:border-neutral-200">
          <h1 className="text-2xl font-black tracking-tight">{TITLES[tab]}</h1>
          {tab !== 'home' && <RunningClock onClick={() => setTab('home')} />}
        </div>
      </header>

      <main className="flex-1 px-safe pt-5 pb-[calc(6rem+env(safe-area-inset-bottom))]">
        {tab === 'home' && <Home go={setTab} />}
        {tab === 'entries' && <Entries />}
        {tab === 'invoices' && <Invoices />}
        {tab === 'clients' && <Clients />}
        {tab === 'settings' && <Settings />}
      </main>

      <nav aria-label="Sections" className="no-print fixed inset-x-0 bottom-0 z-30 border-t-[3px] border-black bg-white pb-safe dark:border-neutral-200 dark:bg-[#0e0e0e]">
        <div className="mx-auto grid max-w-2xl grid-cols-5 px-[env(safe-area-inset-left)]">
          {(Object.keys(TITLES) as Tab[]).map(t => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              aria-current={tab === t ? 'page' : undefined}
              className={`flex min-h-16 flex-col items-center justify-center gap-0.5 border-t-4 text-xs font-bold ${tab === t ? 'border-accent text-accent-ink dark:text-accent-light' : 'border-transparent'}`}
            >
              {ICONS[t]}
              {t === 'home' ? 'Timer' : TITLES[t]}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}

/** Header clock while the timer runs. Ticks on its own so the rest of the app doesn't redraw every second. */
function RunningClock({ onClick }: { onClick: () => void }) {
  const timer = useLiveQuery(() => db.timer.get('current'), []);
  const now = useNow(!!timer);
  if (!timer) return null;
  return (
    <button type="button" onClick={onClick} className="num flex min-h-11 items-center gap-2 bg-accent px-3 font-bold text-white" aria-label="Timer running, go to timer">
      <span className="size-2 animate-pulse rounded-full bg-white motion-reduce:animate-none" />
      {formatClock(elapsedMs(timer.startedAt, now))}
    </button>
  );
}
