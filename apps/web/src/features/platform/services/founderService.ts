import { parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';
import { supabase } from '@/lib/supabase';
import { newBookingCode } from '@shared/bookingLink';
import { founderLink } from '@shared/founderInvitation';
import { FOUNDER_CODE_PREFIX } from '@shared/platformPlan';

/** Founder places and the set-up call, as the platform owner sees them (Platform → Billing). */
export type FounderOffer = { monthly_agorot: number; places: number; used: number; free_call: boolean };
export type FounderPlace = {
  id: string;
  email: string;
  code: string;
  last_day: string;
  invited_at: string | null;
  /** The place counts as used: its code still works, or its studio has it. */
  running: boolean;
  studio: 'none' | 'open' | 'paying';
  studio_name: string | null;
  call: 'none' | 'booked' | 'done' | 'missed';
  call_at: string | null;
  free_call: boolean;
};
export type InvitationResult = 'sent' | 'no_consent' | 'ended' | 'failed';
export type SetupCallChoice = { offering_id: string; name: string; booking_texts: unknown; price_minor: number; currency: string; chosen: boolean };

/** Reasons the database refuses a place, each with its own words (platform_billing.founder_error_*). */
const PLACE_REFUSALS = ['founder_no_places', 'founder_offer_not_set', 'founder_last_day_passed'] as const;
export function placeRefusal(error: unknown): (typeof PLACE_REFUSALS)[number] | null {
  const message = (error as { message?: unknown } | null)?.message;
  return PLACE_REFUSALS.find((r) => typeof message === 'string' && message.includes(r)) ?? null;
}

/** The sign-up link for a code: the platform page is on the same address as sign-up. */
export function founderPlaceLink(code: string): string {
  return founderLink(window.location.origin, code);
}

export async function fetchFounderOffer(): Promise<FounderOffer | null> {
  const { data, error } = await supabase.rpc('platform_founder_offer');
  if (error) throw error;
  return ((data as FounderOffer[] | null) ?? [])[0] ?? null;
}

export async function saveFounderOffer(offer: Pick<FounderOffer, 'monthly_agorot' | 'places'>): Promise<void> {
  const { error } = await supabase.rpc('save_platform_founder_offer', { p_monthly_agorot: offer.monthly_agorot, p_places: offer.places });
  if (error) throw error;
}

export async function fetchFounderPlaces(): Promise<FounderPlace[]> {
  const { data, error } = await supabase.rpc('platform_founder_places');
  if (error) throw error;
  return (data as FounderPlace[] | null) ?? [];
}

const randomBelow = (max: number) => crypto.getRandomValues(new Uint32Array(1))[0] % max;

/** Gives an address a place; an address that already has one keeps it. Answers the place's id. */
export async function addFounderPlace(email: string, lastDay: string): Promise<string> {
  const { data, error } = await supabase.rpc('add_platform_founder_place', {
    p_email: email,
    p_code: newBookingCode(FOUNDER_CODE_PREFIX, randomBelow),
    p_last_day: lastDay,
  });
  if (error) throw error;
  return data as string;
}

export async function endFounderPlace(id: string): Promise<void> {
  const { error } = await supabase.rpc('end_platform_founder_place', { p_id: id });
  if (error) throw error;
}

/** Emails places to those who agreed to OpalSwift's emails; says what happened to each. */
export async function inviteFounders(placeIds: string[]): Promise<Record<string, InvitationResult>> {
  const { data, error } = await supabase.functions.invoke('run-platform-billing', {
    body: { action: 'invite_founders', place_ids: placeIds },
  });
  const body = await parseFunctionInvokeBody(data, error);
  if (body?.ok !== true) throw error ?? new Error('invitations not sent');
  return (body.results ?? {}) as Record<string, InvitationResult>;
}

export async function fetchSetupCallChoices(): Promise<SetupCallChoice[]> {
  const { data, error } = await supabase.rpc('platform_setup_call_choices');
  if (error) throw error;
  return (data as SetupCallChoice[] | null) ?? [];
}

export async function saveSetupCall(offeringId: string | null): Promise<void> {
  // The database takes NULL for "none"; the generated type can't say so.
  const { error } = await supabase.rpc('save_platform_setup_call', { p_offering_id: offeringId as string });
  if (error) throw error;
}
