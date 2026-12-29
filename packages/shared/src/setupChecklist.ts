/**
 * The "Finish setup" checklist: which rows a studio sees, which tick themselves, and which come
 * first. Pure: the app's setup guide (features/setup-guide) and OpalSwift's "What's left to set up"
 * email (studioTips.ts) gather the facts and ask this, so both always show the same steps.
 */

export type SetupRowId =
  | 'branding'
  | 'import'
  | 'levels'
  | 'season'
  | 'classes'
  | 'packages'
  | 'offerings'
  | 'payments'
  | 'connect_payments'
  | 'legal'
  | 'leads'
  | 'test_enrolment'
  | 'first_quote';

/** What we know about the studio right now (from real data). */
export interface SetupFacts {
  hasLogo: boolean;
  /** Clients the studio has, however they got there. */
  clients: number;
  /** Payment and expense sheets brought in (not undone). */
  moneyImports: number;
  levels: number;
  seasons: number;
  /** Active classes (dance) or active packages/services (everything else). */
  offerings: number;
  enrolments: number;
  leads: number;
  quotes: number;
  /** Studio has said how customers pay (instructions written, or a card provider connected). */
  paymentsReady: boolean;
  /** The studio chose online card payment (a provider, not pay-at-the-studio). */
  onlinePayments: boolean;
  /** Online payment keys are saved. */
  paymentsConnected: boolean;
  /** Legal pages published. */
  legalPublished: boolean;
  /** Clients who have paid (a payment that went through): the "first paid client" moment. */
  paidClients: number;
}

export const EMPTY_FACTS: SetupFacts = {
  hasLogo: false,
  clients: 0,
  moneyImports: 0,
  levels: 0,
  seasons: 0,
  offerings: 0,
  enrolments: 0,
  leads: 0,
  quotes: 0,
  paymentsReady: false,
  onlinePayments: false,
  paymentsConnected: false,
  legalPublished: false,
  paidClients: 0,
};

export type SetupFlavour = 'dance' | 'photographer' | 'general';

/** Wording only (the legal row's title): which rows show comes from the ticks (rowsForModes). */
export function setupFlavour(vertical: string | null | undefined): SetupFlavour {
  if (vertical === 'dance-studio') return 'dance';
  if (vertical === 'photographer') return 'photographer';
  return 'general';
}

export interface SetupRow {
  id: SetupRowId;
  done: boolean;
}

export function isRowDone(id: SetupRowId, f: SetupFacts): boolean {
  switch (id) {
    case 'branding':
      return f.hasLogo;
    case 'import':
      return f.clients > 0 || f.moneyImports > 0;
    case 'levels':
      return f.levels > 0;
    case 'season':
      return f.seasons > 0;
    case 'classes':
    case 'packages':
    case 'offerings':
      return f.offerings > 0;
    case 'payments':
      return f.paymentsReady;
    case 'connect_payments':
      return f.paymentsConnected;
    case 'legal':
      return f.legalPublished;
    case 'leads':
      return f.leads > 0;
    case 'test_enrolment':
      return f.enrolments > 0;
    case 'first_quote':
      return f.quotes > 0;
  }
}

/** The ticks in Settings › Business that decide which rows a studio sees. */
export interface SetupModes {
  classes: boolean;
  projects: boolean;
  appointments: boolean;
}

/**
 * Rows from the studio's ticks, not its business type (owner, 13 Nov 2026): class steps only
 * with Classes, packages and the first quote only with Projects, services with Appointments.
 */
export function rowsForModes(modes: SetupModes): SetupRowId[] {
  // What the studio already has comes in early, for every way of working (owner, 28 Dec 2026).
  // A studio starting fresh presses Skip; one that already has clients sees it ticked.
  const rows: SetupRowId[] = ['branding', 'import'];
  if (modes.classes) rows.push('levels', 'season', 'classes');
  // A class studio's classes already count as what it offers; services get their own row only without classes.
  if (modes.projects) rows.push('packages');
  else if (!modes.classes) rows.push('offerings');
  rows.push('payments', 'legal');
  if (modes.projects || !modes.classes) rows.push('leads');
  if (modes.classes) rows.push('test_enrolment');
  if (modes.projects) rows.push('first_quote');
  return rows;
}

/**
 * "What would help you most first?" (owner, 29 Dec 2026): one optional tap at the top of the setup
 * guide. The answer (tenants.setup_first) puts its steps first; 'not_now' keeps the usual order.
 */
export const SETUP_FIRST = ['clients', 'leads', 'paid', 'quotes', 'signups', 'bookings'] as const;
export type SetupFirst = (typeof SETUP_FIRST)[number];
export type SetupFirstAnswer = SetupFirst | 'not_now';

export function parseSetupFirst(value: unknown): SetupFirstAnswer | null {
  return value === 'not_now' || (SETUP_FIRST as readonly unknown[]).includes(value) ? (value as SetupFirstAnswer) : null;
}

/** The steps each answer puts first, in order. */
const FIRST_ROWS: Record<SetupFirst, readonly SetupRowId[]> = {
  clients: ['import'],
  leads: ['leads'],
  paid: ['payments', 'connect_payments'],
  quotes: ['packages', 'first_quote'],
  signups: ['levels', 'season', 'classes'],
  bookings: ['offerings'],
};

/** The steps an answer is about. */
export function setupFirstSteps(first: SetupFirstAnswer): readonly SetupRowId[] {
  return first === 'not_now' ? [] : FIRST_ROWS[first];
}

/** The rows an answer is about in this studio (connecting payments only with online payment). */
function rowsOfFirst(first: SetupFirst, facts: SetupFacts): SetupRowId[] {
  return FIRST_ROWS[first].filter((id) => id !== 'connect_payments' || facts.onlinePayments);
}

/** Everything the answer is about is already done. */
export function isFirstDone(first: SetupFirst, facts: SetupFacts): boolean {
  return rowsOfFirst(first, facts).every((id) => isRowDone(id, facts));
}

/** The answers to offer: three for everyone and one for how the studio works, never one that's done. */
export function setupFirstChoices(modes: SetupModes, facts: SetupFacts): SetupFirst[] {
  const own: SetupFirst[] = modes.projects ? ['quotes'] : modes.classes ? ['signups'] : modes.appointments ? ['bookings'] : [];
  return (['clients', 'leads', 'paid', ...own] as SetupFirst[]).filter((first) => !isFirstDone(first, facts));
}

/** The rows, from the studio's ticks only (audit N5: never from its skin), with its answer's steps first. */
export function buildSetupRows(facts: SetupFacts, modes: SetupModes, first: SetupFirstAnswer | null = null): SetupRow[] {
  const rows = rowsForModes(modes).flatMap((id): SetupRowId[] => (id === 'payments' && facts.onlinePayments ? [id, 'connect_payments'] : [id]));
  const front = first && first !== 'not_now' ? rowsOfFirst(first, facts) : [];
  // A class studio's list has no enquiry form step; it gets one when it asks for more leads.
  const known = front.filter((id) => rows.includes(id) || id === 'leads');
  return [...known, ...rows.filter((id) => !known.includes(id))].map((id) => ({ id, done: isRowDone(id, facts) }));
}

export interface SetupProgress {
  /** Rows that are done or skipped. */
  resolved: number;
  total: number;
  /** First row still to do: the "next step". */
  next: SetupRow | null;
  complete: boolean;
}

/** Rows that cannot be skipped: going live depends on them (legal: parents can't sign until it's confirmed). */
export const UNSKIPPABLE_ROWS: readonly SetupRowId[] = ['legal'];

export function canSkipRow(id: SetupRowId): boolean {
  return !UNSKIPPABLE_ROWS.includes(id);
}

/** The rows still to do: not done, and not skipped. */
export function openRows(rows: SetupRow[], skipped: readonly string[]): SetupRow[] {
  return rows.filter((r) => !r.done && !(skipped.includes(r.id) && canSkipRow(r.id)));
}

export function setupProgress(rows: SetupRow[], skipped: readonly string[]): SetupProgress {
  const open = openRows(rows, skipped);
  return {
    resolved: rows.length - open.length,
    total: rows.length,
    next: open[0] ?? null,
    complete: open.length === 0,
  };
}

/** Rough minutes per step: shown on the next-step button. */
export const ROW_MINUTES: Record<SetupRowId, number> = {
  branding: 2,
  import: 5,
  levels: 3,
  season: 3,
  classes: 5,
  packages: 5,
  offerings: 5,
  payments: 3,
  connect_payments: 5,
  legal: 10,
  leads: 2,
  test_enrolment: 3,
  first_quote: 5,
};

/** Wording differs by studio: health declaration (dance), contract (photographer), form (others). */
export function setupRowKey(id: SetupRowId, flavour: SetupFlavour): string {
  return id === 'legal' ? `legal_${flavour}` : id;
}

/** Where each row sends the owner. Existing pages only. */
export function setupRowPath(id: SetupRowId): string {
  switch (id) {
    case 'branding':
      return '/admin/settings?tab=branding';
    case 'import':
      return '/admin/import?from=setup';
    case 'levels':
      return '/admin/classes/levels';
    case 'season':
      return '/admin/classes/seasons';
    // Rows follow the ticks: the classes row exists only with Classes, the others only for packages.
    case 'classes':
      return '/admin/classes';
    case 'packages':
    case 'offerings':
      return '/admin/bookings/packages';
    case 'payments':
    case 'connect_payments':
      return '/admin/settings?tab=payment';
    case 'legal':
      return '/admin/settings?tab=legal';
    case 'leads':
      return '/admin/leads/get';
    case 'test_enrolment':
      return '/classes';
    case 'first_quote':
      return '/admin/projects/quotes';
  }
}
