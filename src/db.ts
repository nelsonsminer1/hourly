import Dexie, { type EntityTable } from 'dexie';

export interface Client {
  id?: number;
  name: string;
  email: string;
  address: string;
  /** Hourly rate in the settings currency, e.g. 85 or 92.5 */
  rate: number;
  createdAt: number;
}

export interface Project {
  id?: number;
  clientId: number;
  name: string;
  /** Overrides the client's rate when set; null = use the client's rate */
  rate: number | null;
  archived: boolean;
  createdAt: number;
}

export interface Entry {
  id?: number;
  projectId: number;
  /** Epoch milliseconds */
  start: number;
  end: number;
  note: string;
  /** Set once the entry is on an invoice, so it is never billed twice */
  invoiceId: number | null;
  /** Who did the work: an employee's id, or null/missing for you (the owner) */
  employeeId?: number | null;
}

export interface Employee {
  id?: number;
  name: string;
  /** SHA-256 of salt + PIN; the PIN itself is never stored */
  pinHash: string;
  pinSalt: string;
  /** What you pay them per hour, for labor cost on jobs; null = not set */
  payRate: number | null;
  active: boolean;
  createdAt: number;
}

/** A fixed-cost line on an invoice, e.g. goods or materials, with an optional receipt photo */
export interface InvoiceItem {
  /** Unique within the invoice */
  id: string;
  description: string;
  amountCents: number;
  /** Id in the receipts table, if a photo was added */
  receiptId: number | null;
}

export interface Receipt {
  id?: number;
  invoiceId: number;
  /** JPEG data URL, already shrunk to a sensible size */
  image: string;
  w: number;
  h: number;
  createdAt: number;
}

export type InvoiceStatus = 'draft' | 'sent' | 'paid';

export interface InvoiceLine {
  description: string;
  hours: number;
  rate: number;
  amountCents: number;
  entryIds: number[];
}

export interface Invoice {
  id?: number;
  number: string;
  seq: number;
  clientId: number;
  /** Copy of the client's details when the invoice was made */
  client: { name: string; email: string; address: string };
  issueDate: string; // YYYY-MM-DD
  dueDate: string;
  periodFrom: string | null;
  periodTo: string | null;
  lines: InvoiceLine[];
  subtotalCents: number;
  taxRate: number;
  taxCents: number;
  totalCents: number;
  status: InvoiceStatus;
  entryIds: number[];
  notes: string;
  createdAt: number;
  sentAt: number | null;
  paidAt: number | null;
  /** Fixed-cost items (goods, materials…), added on top of the time lines */
  items?: InvoiceItem[];
  /** For a weekly invoice: the Monday (YYYY-MM-DD) of its Monday–Saturday week. Kept up to date while it is a draft. */
  week?: string | null;
}

export type Grouping = 'entry' | 'project';

export interface Settings {
  id: 'app';
  businessName: string;
  email: string;
  phone: string;
  address: string;
  paymentDetails: string;
  logo: string | null; // PNG data URL
  logoW: number;
  logoH: number;
  currency: string;
  taxRate: number;
  paymentTermsDays: number;
  invoicePrefix: string;
  nextInvoiceSeq: number;
  grouping: Grouping;
  invoiceNotes: string;
  /** Shared shop device: opens to the employee clock-in screen; the rest needs the manager PIN */
  shopMode: boolean;
  managerPinHash: string | null;
  managerPinSalt: string;
  /** Lets you reset a forgotten manager PIN */
  recoveryHash: string | null;
  recoverySalt: string;
  autoLockMinutes: number;
  employeeOnInvoice: boolean;
  /** Put each client's Monday–Saturday time on one invoice automatically */
  weeklyInvoices: boolean;
  /** Monday (YYYY-MM-DD) from which weekly invoicing applies; set the first time it runs */
  weeklyFrom: string | null;
  /** "clientId|monday" weeks whose weekly invoice you deleted, so it isn't made again */
  weeklySkip: string[];
}

export interface RunningTimer {
  /** 'current' for your own timer, 'emp-<id>' for an employee's (see timerKey) */
  id: string;
  employeeId?: number | null;
  projectId: number | null;
  note: string;
  /** Epoch ms when the current stretch of work began. Elapsed time is always worked out from timestamps, so locking or closing the app can't lose time. */
  startedAt: number;
  /** Set while paused (epoch ms of the pause); the clock stands still until resumed */
  pausedAt?: number | null;
  /** Stretches already worked before a pause; each becomes its own entry when the timer stops */
  segments?: { start: number; end: number }[];
}

export const DEFAULT_SETTINGS: Settings = {
  id: 'app',
  businessName: '',
  email: '',
  phone: '',
  address: '',
  paymentDetails: '',
  logo: null,
  logoW: 0,
  logoH: 0,
  currency: 'USD',
  taxRate: 0,
  paymentTermsDays: 14,
  invoicePrefix: 'INV-',
  nextInvoiceSeq: 1,
  grouping: 'entry',
  invoiceNotes: 'Thank you for your business.',
  shopMode: false,
  managerPinHash: null,
  managerPinSalt: '',
  recoveryHash: null,
  recoverySalt: '',
  autoLockMinutes: 2,
  employeeOnInvoice: true,
  weeklyInvoices: true,
  weeklyFrom: null,
  weeklySkip: []
};

/** Each person has their own running timer, so several employees can be clocked in at once. */
export const timerKey = (employeeId: number | null | undefined) => (employeeId == null ? 'current' : `emp-${employeeId}`);

export class HourlyDB extends Dexie {
  clients!: EntityTable<Client, 'id'>;
  projects!: EntityTable<Project, 'id'>;
  entries!: EntityTable<Entry, 'id'>;
  invoices!: EntityTable<Invoice, 'id'>;
  settings!: EntityTable<Settings, 'id'>;
  timer!: EntityTable<RunningTimer, 'id'>;
  employees!: EntityTable<Employee, 'id'>;
  receipts!: EntityTable<Receipt, 'id'>;

  constructor() {
    super('hourly');
    this.version(1).stores({
      clients: '++id, name',
      projects: '++id, clientId',
      entries: '++id, projectId, start, invoiceId',
      invoices: '++id, seq, clientId, status',
      settings: 'id',
      timer: 'id'
    });
    // v2: employees, and who worked each entry. Existing entries stay yours (no employeeId).
    this.version(2).stores({
      entries: '++id, projectId, start, invoiceId, employeeId',
      employees: '++id, name'
    });
    // v3: receipt photos for invoice items. Adds a table only; nothing existing changes.
    this.version(3).stores({
      receipts: '++id, invoiceId'
    });
  }
}

export const db = new HourlyDB();

export async function getSettings(): Promise<Settings> {
  return { ...DEFAULT_SETTINGS, ...((await db.settings.get('app')) ?? {}) };
}
