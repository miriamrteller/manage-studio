/**
 * The "Finish setup" checklist: which rows a studio sees, and which tick themselves.
 * Pure: the hook gathers the facts, this decides what to show.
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

/** The rows, from the studio's ticks only (audit N5: never from its skin). */
export function buildSetupRows(facts: SetupFacts, modes: SetupModes): SetupRow[] {
  return rowsForModes(modes)
    .flatMap((id): SetupRowId[] => (id === 'payments' && facts.onlinePayments ? [id, 'connect_payments'] : [id]))
    .map((id) => ({ id, done: isRowDone(id, facts) }));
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

export function setupProgress(rows: SetupRow[], skipped: readonly string[]): SetupProgress {
  const open = rows.filter((r) => !r.done && !(skipped.includes(r.id) && canSkipRow(r.id)));
  return {
    resolved: rows.length - open.length,
    total: rows.length,
    next: open[0] ?? null,
    complete: open.length === 0,
  };
}
