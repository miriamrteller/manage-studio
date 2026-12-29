import type { StudioProfile } from '@shared/index';
import type { LogoTone } from '../lib/theme/logoTone';
import type { Language } from '@shared/i18n/languages';
import type { Database } from '@shared/database.types';

export type TenantWhiteLabel = {
  primary_color: string;
  secondary_color?: string;
  accent_color?: string;
  logo?: { url: string; height?: string };
  logo_dark?: { url: string; height?: string };
  logo_url?: string;
  logo_dark_url?: string;
};

export type TenantConfig = {
  id: string;
  name: string;
  subdomain: string;
  language: Language;
  language_default?: Language;
  country: 'IL' | 'US';
  currency: string;
  white_label?: TenantWhiteLabel;
  stripe_publishable_key?: string | null;
  stripe_secret_configured?: boolean;
  stripe_webhook_configured?: boolean;
  stripe_credentials_updated_at?: string | null;
  payment_provider: string;
  payment_provider_public_key?: string | null;
  payment_provider_secret_configured?: boolean;
  payment_provider_webhook_configured?: boolean;
  payment_provider_updated_at?: string | null;
  invoicing_provider: string;
  /** Studio legal pages (https). NULL = platform VITE_* fallback. See lib/legalLinks.ts. */
  privacy_policy_url?: string | null;
  terms_url?: string | null;
  accessibility_statement_url?: string | null;
  /** Studio-written "pay at the studio" text; used when payment_provider === 'offline'. */
  offline_payment_instructions?: string | null;
  /** Settings > Online payments > "Card (online)" (tenants.takes_cards). Absent: on. See cardPaymentOffered. */
  takes_cards?: boolean;
  business_preset: string;
  /** Payment flow and the three switches; a missing value reads as an existing studio (all on). */
  profile?: StudioProfile;
  /** Vertical id (tenants.skin): photographer | beautician | dance-studio | generic */
  vertical: string;
  /** The studio's skin id as stored (tenants.skin); `vertical` is its built-in code skin ('generic' for a data skin). */
  skin?: string;
  /** The studio's own words for its work (tenants.labels.words). */
  word_choices?: import('@shared/index').WordChoices;
  entity_label_overrides?: Record<string, Record<string, string>>;
  entity_labels?: Record<string, string>;
  modules?: string[];
  enabled_features?: string[];
  font_pair?: string | null;
  logo_url?: string | null;
  logo_dark_url?: string | null;
  /** Header & footer style (tenants.chrome_style): soft gradients (default) or solid brand colour. */
  chrome_style?: ChromeStyle;
  /** Measured logo tones (tenants.logo_tone / logo_dark_tone), used for the header logo fix. */
  logo_tone?: LogoTone | null;
  logo_dark_tone?: LogoTone | null;
  /** False: show the logo exactly as uploaded, never auto-fixed. */
  logo_autofix?: boolean;
};

export type ChromeStyle = 'soft' | 'solid';

/** One row of get_my_profile(), as the database returns it (generated types). */
type ProfileRow = Database['public']['Functions']['get_my_profile']['Returns'][number];

/**
 * The signed-in person's profile. Built from the generated get_my_profile() row, so
 * the app can only read fields the database actually returns: a hand-written
 * `full_name` that nothing filled once left every name pre-fill empty (bug 26 Dec
 * 2026). Fields are optional because the demo and some fallbacks give partial rows;
 * `email` is always the session's own email.
 */
export type UserProfile = Partial<Omit<ProfileRow, 'id' | 'role' | 'language'>> & {
  id: string;
  role: string[];
  language?: Language | null;
  /** The studio switched this client's sign-in off ("No receipts sent, and no sign-in, for this client"). */
  sign_in_off?: boolean;
};

export type LoginCredentials = {
  email: string;
  password: string;
};

export type RegisterCredentials = {
  email: string;
  password: string;
  full_name: string;
  tenant_subdomain?: string;
};

export type PasswordResetRequest = {
  email: string;
};

export type PasswordUpdateRequest = {
  password: string;
};
