import { recordMethodBody, type RecordMethod } from '@shared/paymentMethods';
import { supabase } from '@/lib/supabase';
import { referenceBody } from '@/features/finance/lib/payerReference';
import type { Database } from '@shared/database.types';
import { isAdultAge } from '@shared/age';
import { studioDate } from '@shared/studioTime';

export type ClassCardSettingsRow = Database['public']['Tables']['tenant_class_card_settings']['Row'];
export type ClassCardTypeRow = Database['public']['Tables']['class_card_types']['Row'];

export interface ClassCardType extends ClassCardTypeRow {
  offering_ids: string[];
}

export interface StudioClass {
  id: string;
  name: string;
  min_age: number | null;
}

/** What a studio gets before it saves anything: switched off, 12 hours, 3 months. */
export const DEFAULT_CLASS_CARD_SETTINGS = {
  enabled: false,
  cancel_cutoff_hours: 12,
  extension_months: 3,
} as const;

/** Classes ticked on a new card: the adult classes (18+). If the studio has none marked 18+, all of them. */
export function defaultCoveredClasses(classes: StudioClass[]): string[] {
  const adult = classes.filter((c) => c.min_age != null && isAdultAge(c.min_age));
  return (adult.length > 0 ? adult : classes).map((c) => c.id);
}

export async function fetchClassCardSettings(tenantId: string) {
  const { data, error } = await supabase
    .from('tenant_class_card_settings')
    .select('*')
    .eq('tenant_id', tenantId)
    .maybeSingle();
  if (error) throw error;
  return { ...DEFAULT_CLASS_CARD_SETTINGS, ...(data ?? {}) };
}

export async function saveClassCardSettings(
  tenantId: string,
  values: { enabled: boolean; cancel_cutoff_hours: number; extension_months: number },
) {
  const { error } = await supabase
    .from('tenant_class_card_settings')
    .upsert({ tenant_id: tenantId, ...values }, { onConflict: 'tenant_id' });
  if (error) throw error;
}

export async function fetchStudioClasses(tenantId: string): Promise<StudioClass[]> {
  const { data, error } = await supabase
    .from('offerings')
    .select('id, name, min_age')
    .eq('tenant_id', tenantId)
    .eq('offering_type', 'class')
    .neq('status', 'cancelled')
    .order('name');
  if (error) throw error;
  return data ?? [];
}

export async function fetchClassCardTypes(tenantId: string): Promise<ClassCardType[]> {
  const { data, error } = await supabase
    .from('class_card_types')
    .select('*, class_card_type_offerings(offering_id)')
    .eq('tenant_id', tenantId)
    .order('created_at');
  if (error) throw error;
  return (data ?? []).map(({ class_card_type_offerings, ...row }) => ({
    ...row,
    offering_ids: ((class_card_type_offerings ?? []) as { offering_id: string }[]).map((o) => o.offering_id),
  }));
}

export interface ClassCardTypeInput {
  name: string;
  class_count: number;
  price_minor: number;
  valid_months: number | null;
  /** Set = every card is valid until this day, whenever bought (overrides valid_months). */
  ends_on: string | null;
  shareable: boolean;
  is_active: boolean;
  offering_ids: string[];
}

/** Creates or updates a card and sets the classes it covers. */
export async function saveClassCardType(tenantId: string, currency: string, input: ClassCardTypeInput, id?: string) {
  const { offering_ids, ...fields } = input;
  let typeId = id;
  if (typeId) {
    const { error } = await supabase.from('class_card_types').update(fields).eq('id', typeId);
    if (error) throw error;
  } else {
    const { data, error } = await supabase
      .from('class_card_types')
      .insert({ ...fields, tenant_id: tenantId, currency })
      .select('id')
      .single();
    if (error) throw error;
    typeId = data.id;
  }

  const { data: current, error: readError } = await supabase
    .from('class_card_type_offerings')
    .select('offering_id')
    .eq('card_type_id', typeId);
  if (readError) throw readError;
  const have = new Set((current ?? []).map((r) => r.offering_id));
  const want = new Set(offering_ids);
  const remove = [...have].filter((o) => !want.has(o));
  const add = [...want].filter((o) => !have.has(o));
  if (remove.length > 0) {
    const { error } = await supabase
      .from('class_card_type_offerings')
      .delete()
      .eq('card_type_id', typeId)
      .in('offering_id', remove);
    if (error) throw error;
  }
  if (add.length > 0) {
    const { error } = await supabase
      .from('class_card_type_offerings')
      .insert(add.map((offering_id) => ({ card_type_id: typeId!, tenant_id: tenantId, offering_id })));
    if (error) throw error;
  }
  return typeId;
}

export interface PersonClassCard {
  id: string;
  name: string;
  class_count: number;
  classes_left: number;
  status: string;
  starts_on: string | null;
  valid_until: string | null;
  shared: boolean;
  extension_requested_at: string | null;
  extended_at: string | null;
  payment_id: string | null;
  created_at: string;
}

/** A person's cards (theirs, and shared ones in their family account), newest first. */
export async function fetchPersonClassCards(personId: string): Promise<PersonClassCard[]> {
  const { data, error } = await supabase.rpc('get_person_class_cards', { p_person_id: personId });
  if (error) throw error;
  return (data ?? []) as PersonClassCard[];
}
export type StudioPaymentMethod = RecordMethod;

/**
 * Sell a card paid at the studio: record the payment the usual way (receipt where the studio's
 * invoicing service gives one), then give the card, linked to that payment. A free card (price 0)
 * records no payment.
 */
export async function sellClassCardAtStudio(input: {
  cardTypeId: string;
  cardName: string;
  personId: string;
  amountMinor: number;
  method: StudioPaymentMethod;
  sendConfirmation: boolean;
  note: string;
  /** PayPal only: the reference the studio typed (optional). */
  reference?: string;
  /** Set on a retry after the payment was recorded but the card was not given. */
  paymentId?: string | null;
  /** The form's key: the same press again records no second payment (record-request-key.ts). */
  requestKey?: string;
}): Promise<{ cardId: string; paymentId: string | null }> {
  let paymentId: string | null = input.paymentId ?? null;
  if (!paymentId && input.amountMinor > 0) {
    const { data, error } = await supabase.functions.invoke('record-payment', {
      body: {
        person_id: input.personId,
        amount_minor: input.amountMinor,
        ...recordMethodBody(input.method),
        note: input.note,
        ...referenceBody(input.method, input.reference ?? ''),
        ...(input.sendConfirmation ? {} : { send_confirmation: false }),
        ...(input.requestKey ? { request_key: input.requestKey } : {}),
      },
    });
    if (error) throw error;
    if (data?.error) throw new Error(String(data.error));
    paymentId = (data?.paymentId as string | undefined) ?? null;
  }
  const { data: card, error } = await supabase.rpc('issue_class_card', {
    p_card_type_id: input.cardTypeId,
    p_person_id: input.personId,
    p_payment_id: paymentId,
  });
  if (error) throw new CardNotGivenError(paymentId, error.message);
  return { cardId: (card as { id: string }).id, paymentId };
}

/** The payment was recorded but the card was not given: retry with the same payment. */
export class CardNotGivenError extends Error {
  constructor(public readonly paymentId: string | null, message: string) {
    super(message);
  }
}

export interface RegisterVisit {
  visit_id: string;
  card_id: string;
  person_id: string;
  name: string;
  card_name: string;
  status: 'booked' | 'attended' | 'no_show' | 'late_cancelled';
  walk_in: boolean;
}

export interface RegisterCard {
  card_id: string;
  person_id: string;
  name: string;
  card_name: string;
  classes_left: number;
  valid_until: string | null;
}

export interface ClassCardRegister {
  runs: boolean;
  visits: RegisterVisit[];
  cards: RegisterCard[];
}

/** Today, or the next day the class runs (weekly classes), as YYYY-MM-DD in studio time. */
export function nextSessionDate(dayOfWeek: number | null, now: Date = new Date()): string {
  const today = studioDate(now);
  if (dayOfWeek == null) return today;
  const d = new Date(`${today}T12:00:00Z`);
  const ahead = (dayOfWeek - d.getUTCDay() + 7) % 7;
  d.setUTCDate(d.getUTCDate() + ahead);
  return d.toISOString().slice(0, 10);
}

export async function fetchClassCardRegister(offeringId: string, date: string): Promise<ClassCardRegister> {
  const { data, error } = await supabase.rpc('get_class_card_register', {
    p_offering_id: offeringId,
    p_session_date: date,
  });
  if (error) throw error;
  return data as ClassCardRegister;
}

export async function checkInWithCard(cardId: string, offeringId: string, date: string, personId?: string) {
  const { error } = await supabase.rpc('check_in_with_class_card', {
    p_card_id: cardId,
    p_offering_id: offeringId,
    p_session_date: date,
    ...(personId ? { p_person_id: personId } : {}),
  });
  if (error) throw error;
}

export async function setVisitStatus(visitId: string, status: 'no_show' | 'returned') {
  const { error } = await supabase.rpc('set_class_card_visit_status', { p_visit_id: visitId, p_status: status });
  if (error) throw error;
}

export interface MyClassCard {
  id: string;
  person_id: string;
  name: string;
  class_count: number;
  classes_left: number;
  status: string;
  starts_on: string | null;
  valid_until: string | null;
  shared: boolean;
  extension_requested_at: string | null;
  extended_at: string | null;
  /** Set while the card waits for payment: the /pay/:token link. */
  pay_token: string | null;
}

export interface CardOnSale {
  id: string;
  name: string;
  class_count: number;
  price_minor: number;
  currency: string;
  valid_months: number | null;
  ends_on: string | null;
  shareable: boolean;
}

/** Cards the studio sells (clients only see the ones on sale). */
export async function fetchCardsOnSale(tenantId: string): Promise<CardOnSale[]> {
  const { data, error } = await supabase
    .from('class_card_types')
    .select('id, name, class_count, price_minor, currency, valid_months, ends_on, shareable')
    .eq('tenant_id', tenantId)
    .eq('is_active', true)
    .order('class_count');
  if (error) throw error;
  return (data ?? []) as CardOnSale[];
}

/**
 * Client: start buying a card. Returns the pay link token, or null when the card was free and
 * has started. Starting again for the same card reuses the open purchase.
 */
export async function startCardPurchase(cardTypeId: string): Promise<{ cardId: string; payToken: string | null }> {
  const { data, error } = await supabase.rpc('start_class_card_purchase', { p_card_type_id: cardTypeId });
  if (error) throw error;
  const r = data as { card_id: string; pay_token: string | null };
  return { cardId: r.card_id, payToken: r.pay_token };
}

export interface CardSession {
  offering_id: string;
  name: string;
  location: string | null;
  session_date: string;
  starts_at: string;
  is_session: boolean;
  places_left: number;
  visit_id: string | null;
  visit_status: 'booked' | 'attended' | 'late_cancelled' | 'no_show' | null;
  visit_person_id: string | null;
}

export async function fetchMyClassCards(): Promise<MyClassCard[]> {
  const { data, error } = await supabase.rpc('get_my_class_cards');
  if (error) throw error;
  return (data ?? []) as MyClassCard[];
}

export async function fetchMyCardSessions(cardId: string): Promise<{ cancel_cutoff_hours: number; sessions: CardSession[] }> {
  const { data, error } = await supabase.rpc('get_my_class_card_sessions', { p_card_id: cardId, p_days: 14 });
  if (error) throw error;
  return data as { cancel_cutoff_hours: number; sessions: CardSession[] };
}

export async function bookWithCard(cardId: string, offeringId: string, date: string, personId?: string) {
  const { error } = await supabase.rpc('book_class_with_card', {
    p_card_id: cardId,
    p_offering_id: offeringId,
    p_session_date: date,
    ...(personId ? { p_person_id: personId } : {}),
  });
  if (error) throw error;
}

export async function cancelCardBooking(visitId: string): Promise<string> {
  const { data, error } = await supabase.rpc('cancel_class_card_booking', { p_visit_id: visitId });
  if (error) throw error;
  return (data as { status: string }).status;
}

export async function askForMoreTime(cardId: string) {
  const { error } = await supabase.rpc('request_class_card_extension', { p_card_id: cardId });
  if (error) throw error;
}

/** Admin: give a card more time, once (the studio's "extra time on request" length). */
export async function extendClassCard(cardId: string) {
  const { error } = await supabase.rpc('extend_class_card', { p_card_id: cardId });
  if (error) throw error;
}

/** Is it past the free-cancellation cutoff for a session? */
export function isLateCancel(startsAt: string, cutoffHours: number, now: Date = new Date()): boolean {
  return now.getTime() > new Date(startsAt).getTime() - cutoffHours * 3600 * 1000;
}

/** Error code from the database ("class_card: class_full" → "class_full"), or null. */
export function classCardErrorCode(err: unknown): string | null {
  const message = err instanceof Error ? err.message : typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : '';
  const m = /class_card: ([a-z_]+)/.exec(message);
  return m ? m[1] : null;
}

/** "2027-05-14" -> "14 May 2027" in the viewer's language. */
export function formatEndDate(isoDate: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${isoDate}T12:00:00Z`),
  );
}
