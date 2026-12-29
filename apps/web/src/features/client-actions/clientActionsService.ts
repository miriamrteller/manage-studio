import { supabase } from '@/lib/supabase';
import { functionInvokeErrorMessage, parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';
import { onlyLeadsWhoAgreed } from '@/features/notifications-admin/services/notificationBlastService';
import type { BlastRecipientPreview } from '@/features/notifications-admin/lib/notificationBlastSchema';
import type { DiscountUnit } from '@/features/settings/lib/classDiscounts';
import type { ClassHints } from './classSuggestions';
import { parseTermPriceSnapshot, type TermPrice, type TermPriceSnapshot } from '@shared/termPricing';

/**
 * Actions that start from the client (owner, 2 Dec 2026): from a client's own page, or from the
 * rows ticked in the Clients or Leads table. The admin never types an email into an action.
 */

/** Who an action is for: a client (a person in OpalSwift) or a lead (no person record yet). */
export interface ClientTarget {
  /** The person's id; null for a lead. */
  personId: string | null;
  /** The client's (or the lead's) name, as the table shows it. */
  name: string;
  /** Where emails about them go: the parent's email for a child, else their own. */
  email: string | null;
  /** The name to greet in a link email (the parent for a child). */
  greetName?: string | null;
  /** What points to classes for them, to tick classes first in a class link. */
  classHints?: ClassHints;
}

export interface SendResult {
  sent: number;
  failed: number;
  total: number;
}

/** Pure: the emails of the targets, trimmed, one per address (case-insensitive), no blanks. */
export function uniqueEmails(targets: ReadonlyArray<Pick<ClientTarget, 'email'>>): string[] {
  const seen = new Map<string, string>();
  for (const target of targets) {
    const email = target.email?.trim();
    if (email && !seen.has(email.toLowerCase())) seen.set(email.toLowerCase(), email);
  }
  return [...seen.values()];
}

/** Who the email to these ticked clients goes to (parents for children; opt-outs left out). */
export async function previewPeopleRecipients(personIds: string[]): Promise<BlastRecipientPreview[]> {
  const { data, error } = await supabase.rpc('preview_people_blast_recipients', { p_person_ids: personIds });
  if (error) throw new Error(error.message);
  return (data ?? []) as BlastRecipientPreview[];
}

/** Which of these leads' emails an email can go to: open leads, and for an advertisement only those who agreed. */
export async function previewLeadRecipients(
  emails: string[],
  purpose: 'service' | 'marketing' = 'service',
): Promise<BlastRecipientPreview[]> {
  const { data, error } = await supabase.rpc('preview_notification_blast_recipients', { p_scope: 'leads' });
  if (error) throw new Error(error.message);
  const wanted = new Set(emails.map((e) => e.trim().toLowerCase()));
  const rows = ((data ?? []) as BlastRecipientPreview[]).filter((row) => wanted.has(row.recipient_email.trim().toLowerCase()));
  return purpose === 'marketing' ? onlyLeadsWhoAgreed(rows) : rows;
}

export type EmailTarget = { kind: 'people'; personIds: string[] } | { kind: 'leads'; emails: string[] };

export async function sendEmail(
  tenantId: string,
  target: EmailTarget,
  message: { subject: string; body: string; purpose: 'service' | 'marketing' },
): Promise<SendResult> {
  const body =
    target.kind === 'people'
      ? { mode: 'admin_blast', tenantId, scope: 'people', personIds: target.personIds, ...message }
      : {
          mode: 'admin_blast',
          tenantId,
          scope: 'leads',
          selectedRecipientEmails: target.emails,
          ...message,
        };
  const { data, error } = await supabase.functions.invoke('send-notification', { body });
  const response = await parseFunctionInvokeBody(data, error);
  if (error || response?.error) {
    throw new Error(functionInvokeErrorMessage(error, response, 'Failed to send'));
  }
  if (!response || typeof response.sent !== 'number') throw new Error('Unexpected response from send-notification');
  return {
    sent: response.sent,
    failed: typeof response.failed === 'number' ? response.failed : 0,
    total: typeof response.total === 'number' ? response.total : response.sent,
  };
}

export interface ClientDiscountRow {
  id: string;
  email: string;
  unit: DiscountUnit;
  value: number;
  note: string | null;
}

/** The special prices on file for these emails. */
export async function fetchClientDiscounts(tenantId: string, emails: string[]): Promise<ClientDiscountRow[]> {
  if (emails.length === 0) return [];
  const { data, error } = await supabase
    .from('class_discount_clients')
    .select('id, email, unit, value, note')
    .eq('tenant_id', tenantId)
    .in('email', emails.map((e) => e.trim().toLowerCase()));
  if (error) throw error;
  return (data ?? []) as ClientDiscountRow[];
}

/** Give each email the same special price (replaces one already on file). */
export async function saveClientDiscounts(
  tenantId: string,
  emails: string[],
  discount: { unit: DiscountUnit; value: number; note: string | null },
): Promise<void> {
  const rows = emails.map((email) => ({ tenant_id: tenantId, email: email.trim().toLowerCase(), ...discount }));
  const { error } = await supabase.from('class_discount_clients').upsert(rows, { onConflict: 'tenant_id,email' });
  if (error) throw error;
}

/**
 * Apply the client's own discount now on file (or none, after removing it) to their enrolments
 * that still have payments to come. Payments already made stay as they are. Returns how many
 * enrolments changed.
 */
export async function applyClientDiscountNow(emails: string[]): Promise<number> {
  const { data, error } = await supabase.rpc('apply_client_discount_now', {
    p_emails: emails.map((e) => e.trim().toLowerCase()),
  });
  if (error) throw error;
  return data ?? 0;
}

export async function removeClientDiscounts(tenantId: string, emails: string[]): Promise<void> {
  const { error } = await supabase
    .from('class_discount_clients')
    .delete()
    .eq('tenant_id', tenantId)
    .in('email', emails.map((e) => e.trim().toLowerCase()));
  if (error) throw error;
}

/**
 * A fixed special price (owner, 17 Dec 2026): the client's own price a month for the classes
 * they are in now, in place of the usual price and their % or amount off. Paying the whole term
 * up front is the studio's own up-front price when given (owner, 21 Dec 2026), else that price
 * for each month less the studio's up-front discount, rounded down.
 * Null takes it off. Returns how many classes changed.
 */
export async function setOwnMonthlyPrice(
  personIds: string[],
  monthlyMinor: number | null,
  note: string | null,
  upfrontMinor: number | null = null,
): Promise<number> {
  const { data, error } = await supabase.rpc('set_own_monthly_price', {
    p_person_ids: personIds,
    p_monthly_minor: monthlyMinor,
    p_note: note,
    p_upfront_minor: upfrontMinor,
  } as never);
  if (error) throw error;
  return (data as number | null) ?? 0;
}

export interface OwnPriceOnFile {
  person_id: string;
  own_monthly_minor: number;
  own_upfront_minor: number | null;
  own_price_note: string | null;
}

export interface OwnPriceContext {
  /** The own prices already set on these clients' classes. */
  onFile: OwnPriceOnFile[];
  /** A term price saved on one of their open classes, to work out paying up front from. */
  term: TermPrice | null;
  /** The studio's rounding for term prices. */
  roundMinor: number;
}

/** What the fixed price form starts from: own prices on file, and the term they pay for. */
export async function fetchOwnPriceContext(tenantId: string, personIds: string[]): Promise<OwnPriceContext> {
  if (personIds.length === 0) return { onFile: [], term: null, roundMinor: 500 };
  const [{ data, error }, { data: rules }] = await Promise.all([
    supabase
      .from('engagements')
      .select('person_id, own_monthly_minor, own_upfront_minor, own_price_note, term_price')
      .eq('tenant_id', tenantId)
      .in('person_id', personIds)
      .in('status', ['pending_payment', 'pending_waiver', 'active']),
    supabase.from('tenant_term_pricing').select('round_minor').eq('tenant_id', tenantId).maybeSingle(),
  ]);
  if (error) throw error;
  const rows = (data ?? []) as unknown as Array<OwnPriceOnFile & { own_monthly_minor: number | null; term_price: unknown }>;
  const term = rows.map((r) => parseTermPriceSnapshot(r.term_price)).find((t): t is TermPriceSnapshot => t !== null) ?? null;
  return {
    onFile: rows
      .filter((r): r is typeof r & { own_monthly_minor: number } => r.own_monthly_minor != null)
      .map(({ person_id, own_monthly_minor, own_upfront_minor, own_price_note }) => ({
        person_id,
        own_monthly_minor,
        own_upfront_minor: own_upfront_minor ?? null,
        own_price_note,
      })),
    term,
    roundMinor: (rules?.round_minor as number | null | undefined) ?? 500,
  };
}
