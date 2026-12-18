import type { Client, Entry, Project } from '../db';
import { effectiveRate } from '../lib/invoice';
import { amountCents, formatMoney, hoursFromMinutes } from '../lib/money';
import { entryMinutes, formatHM, localTime } from '../lib/time';

export function EntryRow({ e, project, client, currency, onClick, who }: { e: Entry; project?: Project; client?: Client; currency: string; onClick: () => void; who?: string }) {
  const m = entryMinutes(e);
  const cents = amountCents(hoursFromMinutes(m), effectiveRate(project, client));
  return (
    <button type="button" onClick={onClick} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 border-b border-neutral-300 py-3 text-left dark:border-neutral-700">
      <span className="min-w-0">
        <span className="block truncate font-semibold">
          {e.note || project?.name || 'Untitled'}
          {e.invoiceId != null && <span className="ml-2 border border-neutral-400 px-1 text-xs font-bold text-neutral-500">Billed</span>}
        </span>
        <span className="block truncate text-sm text-neutral-500">
          {[who, client?.name, e.note ? project?.name : null].filter(Boolean).join(' · ')} · {localTime(e.start)}–{localTime(e.end)}
        </span>
      </span>
      <span className="num text-right">
        <span className="block font-bold">{formatHM(m)}</span>
        <span className="block text-sm text-neutral-500">{formatMoney(cents, currency)}</span>
      </span>
    </button>
  );
}
