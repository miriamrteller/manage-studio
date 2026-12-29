import { supabase } from '@/lib/supabase';
import { newPrivateCode, PRIVATE_OFFER_PARAM } from '@shared/platformPlan';
import { SELF_SERVE_PATH } from '@shared/selfServeSignup';

/** The private offer and its codes, as the platform owner sets them (Platform → Billing). */
export type PrivateOfferStatus = { monthly_agorot: number; yearly_agorot: number | null; setup_agorot: number | null; places: number; last_day: string; taken: number };
export type PrivateCode = { id: string; code: string; label: string; active: boolean; joined: number; paid: number };

/** The sign-up link for a code: the platform page is on the same address as sign-up. */
export function privateOfferLink(code: string, origin: string = window.location.origin): string {
  return `${origin}${SELF_SERVE_PATH}?${PRIVATE_OFFER_PARAM}=${encodeURIComponent(code)}`;
}

export async function fetchPrivateOfferStatus(): Promise<PrivateOfferStatus | null> {
  const { data, error } = await supabase.rpc('platform_private_offer_status');
  if (error) throw error;
  return ((data as PrivateOfferStatus[] | null) ?? [])[0] ?? null;
}

export async function savePrivateOffer(offer: Omit<PrivateOfferStatus, 'taken'>): Promise<void> {
  const { error } = await supabase.rpc('save_platform_private_offer', {
    p_monthly_agorot: offer.monthly_agorot,
    // The database takes NULL for "monthly only" and "no set-up call"; the generated types can't say so.
    p_yearly_agorot: offer.yearly_agorot as number,
    p_setup_agorot: offer.setup_agorot as number,
    p_places: offer.places,
    p_last_day: offer.last_day,
  });
  if (error) throw error;
}

export async function fetchPrivateCodes(): Promise<PrivateCode[]> {
  const { data, error } = await supabase.rpc('platform_private_code_list');
  if (error) throw error;
  return (data as PrivateCode[] | null) ?? [];
}

/** A new code for a group, from its name and four characters nobody can guess. */
export async function addPrivateCode(label: string): Promise<void> {
  const secureRandom = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
  const { error } = await supabase.rpc('add_platform_private_code', { p_code: newPrivateCode(label, secureRandom), p_label: label.trim() });
  if (error) throw error;
}

export async function setPrivateCodeActive(id: string, active: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_platform_private_code_active', { p_id: id, p_active: active });
  if (error) throw error;
}
