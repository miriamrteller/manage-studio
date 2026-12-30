import type { StudioProfile } from '@shared/index';
import { supabase } from '@/lib/supabase';
import type { Language } from '@shared/i18n/languages';

/**
 * Payment choices, in the order the wizard shows them. Mirrors STUDIO_PAYMENT_PROVIDERS (edge).
 * iCount and Tranzila are not offered until they are finished (packages/shared/src/providerPairing.ts).
 */
export const STUDIO_PAYMENT_OPTIONS = ['takbull', 'grow', 'invoice4u', 'ypay', 'offline'] as const;
/**
 * Document choices. Mirrors STUDIO_INVOICING_PROVIDERS (edge). Yesh and Tranzila invoicing are
 * not offered until they are built; which ones fit a payment choice: packages/shared/src/providerPairing.ts.
 */
export const STUDIO_INVOICING_OPTIONS = [
  'takbull',
  'grow',
  'invoice4u',
  'ypay',
  'green_invoice',
  'none',
] as const;

export type StudioPaymentProvider = (typeof STUDIO_PAYMENT_OPTIONS)[number];
export type StudioInvoicingProvider = (typeof STUDIO_INVOICING_OPTIONS)[number];

export interface StudioSetupRequest {
  name: string;
  subdomain: string;
  plan: 'essential' | 'professional';
  vertical: string;
  ownerEmail: string;
  languageDefault: Language;
  country: 'IL' | 'US';
  currency: string;
  phoneRegion: string;
  paymentProvider: StudioPaymentProvider;
  invoicingProvider: StudioInvoicingProvider;
  primaryColor: string;
  accentColor: string;
  /** The payments step: card payments asked for, and receipts made in other software. */
  payments: { cardsWanted: boolean; cardsDeclined: boolean; invoicingElsewhere: boolean };
  /** How clients pay and which areas the studio uses (stored on the new studio). */
  profile: StudioProfile;
  /** Optional business address, phone and number, stored in the studio's legal profile. */
  contact: { address?: string; phone?: string; businessNumber?: string };
}

export type OwnerInviteStatus =
  | { status: 'invited' }
  | { status: 'already_owner' }
  | { status: 'failed'; reason: 'email_in_other_studio' | 'email_is_platform_owner' | 'invite_failed'; message?: string };

export interface StudioSetupResult {
  tenantId: string;
  subdomain: string;
  owner: OwnerInviteStatus;
}

/** Error the server sent back, or a plain message. */
export async function functionError(error: unknown): Promise<Error> {
  const context = (error as { context?: { json?: () => Promise<unknown> } } | null)?.context;
  if (context?.json) {
    try {
      const body = (await context.json()) as { error?: unknown };
      if (typeof body?.error === 'string') return new Error(body.error);
    } catch {
      // fall through to the generic message
    }
  }
  return error instanceof Error ? error : new Error(String(error));
}

export async function createStudio(request: StudioSetupRequest): Promise<StudioSetupResult> {
  const { data, error } = await supabase.functions.invoke('provision-studio', {
    body: { action: 'provision', ...request },
  });
  if (error) throw await functionError(error);
  return data as StudioSetupResult;
}

export async function resendOwnerInvite(tenantId: string, ownerEmail: string): Promise<OwnerInviteStatus> {
  const { data, error } = await supabase.functions.invoke('provision-studio', {
    body: { action: 'invite_owner', tenantId, ownerEmail },
  });
  if (error) throw await functionError(error);
  return (data as { owner: OwnerInviteStatus }).owner;
}
