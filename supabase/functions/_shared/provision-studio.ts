import { isStudioLoginKey, realLoginEmail } from "./email-dist/studioLogin.js";
import { checkWordChoices } from "./email-dist/config/studio-words.js";
import { z } from "npm:zod@4.6.7";
import { invoicingPairsWithPayment } from "./email-dist/providerPairing.js";
import {
  bookingsCloseAfterTrial,
  parsePrivateCode,
  PLATFORM_TRIAL_DAYS,
  PRIVATE_OFFER_METADATA_KEY,
  TRIAL_LEADS_IN_HQ,
} from "./email-dist/platformPlan.js";
import type { TrialLeadInput } from "./platform-hq-leads.ts";
import { DEFAULT_CURRENCY } from "./email-dist/currency.js";
import { normaliseSignupFrom, SIGNUP_FROM_METADATA } from "./email-dist/selfServeSignup.js";

/**
 * Payment options the setup wizard offers: finished live providers only (never mock or stripe;
 * iCount and Tranzila are not finished, see packages/shared/src/providerPairing.ts). A new studio starts
 * with "offline"; card payments open later (packages/shared/src/cardOnboarding.ts).
 */
export const STUDIO_PAYMENT_PROVIDERS = ["offline", "grow", "invoice4u", "ypay", "takbull"] as const;
/**
 * Invoicing options: `none` = no documents through OpalSwift. Yesh and Tranzila invoicing are
 * not built yet, and iCount documents only come with iCount payments, which are not finished:
 * none of the three is offered (see packages/shared/src/providerPairing.ts).
 */
export const STUDIO_INVOICING_PROVIDERS = [
  "none",
  "grow",
  "invoice4u",
  "ypay",
  "green_invoice",
  "takbull",
] as const;

const HEX = /^#[0-9A-Fa-f]{6}$/;

/**
 * How the studio works: how clients pay and which areas it uses. Decides what is on by default
 * (see get_tenant_features). Optional: a request without it starts general (both payment flows,
 * every switch off).
 */
export const BusinessProfileSchema = z.object({
  paymentFlow: z.enum(["recurring", "project", "both"]).default("both"),
  teachesClasses: z.boolean().default(false),
  familyAccounts: z.boolean().default(false),
  clientBooking: z.boolean().default(false),
  /** Clients sign a health declaration (prefilled from the field). Missing: from the field. */
  healthDeclaration: z.boolean().optional(),
  /** What the studio calls its projects and appointments. Missing: the field's own word. */
  words: z.unknown().transform((given, ctx) => {
    const words = checkWordChoices(given);
    if (!words) ctx.addIssue({ code: "custom", message: "words must be a choice for project and/or appointment" });
    return words ?? {};
  }).optional(),
});
export type BusinessProfileInput = z.infer<typeof BusinessProfileSchema>;

/**
 * The business address and phone the owner gave on the wizard's first screen, and the business number
 * from its payments step (all optional).
 * They go into the studio's legal profile, which the legal documents pre-fill from.
 */
export const BusinessContactSchema = z.object({
  address: z.string().trim().max(300).optional(),
  phone: z.string().trim().max(40).optional(),
  businessNumber: z.string().trim().regex(/^\d{8,9}$/).optional(),
  /**
   * "Business email (clients see this)": tenants.contact_email (Reply-To on client emails,
   * enquiry alerts). Separate from the login; when missing, the owner's email stays the studio email.
   */
  email: z.string().trim().toLowerCase().email().max(254).optional(),
});
export type BusinessContactInput = z.infer<typeof BusinessContactSchema>;

const GENERAL_BUSINESS_PROFILE: BusinessProfileInput = {
  paymentFlow: "both",
  teachesClasses: false,
  familyAccounts: false,
  clientBooking: false,
};

/**
 * Stores the profile on a freshly created studio. Best effort: the studio already exists, so a
 * failure is logged and the studio keeps the general defaults (the owner can change them in
 * Settings, "Your business") instead of the whole signup failing.
 */
async function applyProfileBestEffort(
  deps: { applyProfile?(tenantId: string, profile: BusinessProfileInput): Promise<void> },
  tenantId: string,
  profile: BusinessProfileInput,
): Promise<void> {
  if (!deps.applyProfile) return;
  try {
    await deps.applyProfile(tenantId, profile);
  } catch (err) {
    console.error("provision-studio: storing the business profile failed:", err);
  }
}

/** The wizard's payments step: card payments asked for, and receipts made in other software. */
export const PaymentsWishSchema = z.object({
  cardsWanted: z.boolean().default(false),
  /** The owner unticked cards: the business number then doesn't ask for them by itself. */
  cardsDeclined: z.boolean().default(false),
  invoicingElsewhere: z.boolean().default(false),
});
export type PaymentsWish = z.infer<typeof PaymentsWishSchema>;

/** Stores the payments answers on a new studio; best effort like the profile. */
async function applyPaymentsBestEffort(
  deps: { applyPayments?(tenantId: string, wish: PaymentsWish): Promise<void> },
  tenantId: string,
  wish: PaymentsWish,
): Promise<void> {
  if (!deps.applyPayments || (!wish.cardsWanted && !wish.cardsDeclined && !wish.invoicingElsewhere)) return;
  try {
    await deps.applyPayments(tenantId, wish);
  } catch (err) {
    console.error("provision-studio: storing the payments answers failed:", err);
  }
}

async function applySignupFromBestEffort(
  deps: { applySignupFrom?(tenantId: string, from: string): Promise<void> },
  tenantId: string,
  from: string | null,
): Promise<void> {
  if (!from || !deps.applySignupFrom) return;
  try {
    await deps.applySignupFrom(tenantId, from);
  } catch (err) {
    console.error("provision-studio: storing the sign-up tag failed:", err);
  }
}

/** Stores the optional address / phone / business number on a new studio; best effort like the profile. */
async function applyContactBestEffort(
  deps: { applyContact?(tenantId: string, contact: BusinessContactInput): Promise<void> },
  tenantId: string,
  contact: BusinessContactInput,
): Promise<void> {
  if (!deps.applyContact || (!contact.address && !contact.phone && !contact.businessNumber && !contact.email)) return;
  try {
    await deps.applyContact(tenantId, contact);
  } catch (err) {
    console.error("provision-studio: storing the business contact failed:", err);
  }
}

const ProvisionStudioFields = z.object({
  name: z.string().trim().min(1).max(120),
  subdomain: z.string().trim().toLowerCase().regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/),
  plan: z.enum(["essential", "professional"]),
  vertical: z.string().trim().min(1),
  ownerEmail: z.string().trim().toLowerCase().email(),
  languageDefault: z.enum(["he", "en"]).default("en"),
  country: z.enum(["IL", "US"]).default("IL"),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default(DEFAULT_CURRENCY),
  phoneRegion: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/).default("IL"),
  paymentProvider: z.enum(STUDIO_PAYMENT_PROVIDERS),
  invoicingProvider: z.enum(STUDIO_INVOICING_PROVIDERS),
  primaryColor: z.string().regex(HEX).default("#5B6CFF"),
  accentColor: z.string().regex(HEX).default("#21D1C2"),
  profile: BusinessProfileSchema.default(GENERAL_BUSINESS_PROFILE),
  contact: BusinessContactSchema.default({}),
  payments: PaymentsWishSchema.default({ cardsWanted: false, cardsDeclined: false, invoicingElsewhere: false }),
});

/** Rejects an invoicing service that cannot issue documents for the chosen payment provider. */
const PAIRING_RULE = {
  check: (v: { paymentProvider: string; invoicingProvider: string }) =>
    invoicingPairsWithPayment(v.paymentProvider, v.invoicingProvider),
  message: "This invoicing service cannot issue documents for this payment provider",
  path: ["invoicingProvider"],
};

export const ProvisionStudioSchema = ProvisionStudioFields.refine(PAIRING_RULE.check, {
  message: PAIRING_RULE.message,
  path: PAIRING_RULE.path,
});
export type ProvisionStudioInput = z.infer<typeof ProvisionStudioSchema>;

export const InviteOwnerSchema = z.object({
  tenantId: z.string().guid(),
  ownerEmail: z.string().trim().toLowerCase().email(),
});

/**
 * An email as an exact ILIKE pattern: `_` and `%` are wildcards in LIKE, so
 * "a_b@x.com" would also match "axb@x.com". Escapes them (and the escape
 * character) so the lookup is an exact, case-insensitive match.
 */
export function exactIlikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export interface ProvisionStudioDeps {
  /** provision_studio RPC; resolves to the new tenant id. */
  provisionStudio(input: ProvisionStudioInput): Promise<string>;
  /** The profile already using this email, if any. */
  findProfileByEmail(email: string): Promise<{ id: string; tenant_id: string; role?: string[] | null } | null>;
  /** Studio subdomain for a tenant id. */
  tenantSubdomain(tenantId: string): Promise<string | null>;
  /** Sends the invite email; the account is created in the studio named by `subdomain`. */
  inviteUser(email: string, subdomain: string): Promise<{ userId: string }>;
  /** assign_studio_owner RPC. */
  assignOwner(tenantId: string, userId: string): Promise<void>;
  /** Stores the business profile on the new studio (best effort). */
  applyProfile?(tenantId: string, profile: BusinessProfileInput): Promise<void>;
  /** Stores the business address / phone in the legal profile (best effort). */
  applyContact?(tenantId: string, contact: BusinessContactInput): Promise<void>;
  /** Stores the payments step's answers (best effort). */
  applyPayments?(tenantId: string, wish: PaymentsWish): Promise<void>;
  /** Starts the free trial on a studio OpalSwift creates by hand (opening release, 26 Dec 2026). */
  startTrial(tenantId: string, trial: StudioTrial): Promise<void>;
  /** For tests: the current time. */
  now?: () => Date;
}

/** The two moments of a new studio's free trial. */
export interface StudioTrial {
  endsAt: string;
  bookingsCloseAt: string;
}

/** A trial that starts now: PLATFORM_TRIAL_DAYS free, then bookings pause TRIAL_GRACE_DAYS later. */
export function newStudioTrial(start: Date): StudioTrial {
  const endsAt = new Date(start.getTime() + PLATFORM_TRIAL_DAYS * 86_400_000).toISOString();
  return { endsAt, bookingsCloseAt: bookingsCloseAfterTrial(endsAt) };
}

export type OwnerInviteResult =
  | { status: "invited" }
  | { status: "already_owner" }
  | { status: "failed"; reason: OwnerRefusal | "invite_failed"; message?: string };

/**
 * Why an owner email is refused. `email_is_platform_owner`: the platform owner's own
 * account (super_admin) already manages every studio; making it one studio's admin
 * would move the account and replace its platform role, so a studio owner needs a
 * different email.
 */
export type OwnerRefusal = "email_in_other_studio" | "email_is_platform_owner";

function refusalFor(
  profile: { tenant_id: string; role?: string[] | null },
  tenantId: string | null,
): OwnerRefusal | null {
  if ((profile.role ?? []).includes("super_admin")) return "email_is_platform_owner";
  if (profile.tenant_id !== tenantId) return "email_in_other_studio";
  return null;
}

/**
 * Invites the owner to the studio and makes them its admin. An email that already
 * belongs to another studio is refused: an account belongs to one studio, and moving
 * it would cut that person off from their own studio.
 */
export async function inviteStudioOwner(
  deps: ProvisionStudioDeps,
  tenantId: string,
  email: string,
): Promise<OwnerInviteResult> {
  const existing = await deps.findProfileByEmail(email);
  if (existing) {
    const refusal = refusalFor(existing, tenantId);
    if (refusal) return { status: "failed", reason: refusal };
    await deps.assignOwner(tenantId, existing.id);
    return { status: "already_owner" };
  }
  const subdomain = await deps.tenantSubdomain(tenantId);
  if (!subdomain) return { status: "failed", reason: "invite_failed", message: "Studio not found" };
  try {
    const { userId } = await deps.inviteUser(email, subdomain);
    await deps.assignOwner(tenantId, userId);
    return { status: "invited" };
  } catch (err) {
    return { status: "failed", reason: "invite_failed", message: err instanceof Error ? err.message : String(err) };
  }
}

export type ProvisionStudioResult =
  | { ok: true; tenantId: string; subdomain: string; owner: OwnerInviteResult }
  | { ok: false; error: OwnerRefusal };

/**
 * Creates the studio, starts its free trial, then invites its owner. The email is checked
 * first, so a studio is never created for an owner who can't be invited to it. Since the
 * opening (26 Dec 2026) a studio made by hand gets the same 14-day trial as a self-serve one;
 * studios made before it are untouched.
 */
export async function provisionStudio(
  deps: ProvisionStudioDeps,
  input: ProvisionStudioInput,
): Promise<ProvisionStudioResult> {
  const existing = await deps.findProfileByEmail(input.ownerEmail);
  if (existing) return { ok: false, error: refusalFor(existing, null) ?? "email_in_other_studio" };
  const tenantId = await deps.provisionStudio(input);
  await deps.startTrial(tenantId, newStudioTrial(deps.now?.() ?? new Date()));
  await applyProfileBestEffort(deps, tenantId, input.profile);
  // The answers first: saving the business number then keeps to them (tenants_takbull_for_business_number).
  await applyPaymentsBestEffort(deps, tenantId, input.payments);
  await applyContactBestEffort(deps, tenantId, input.contact);
  const owner = await inviteStudioOwner(deps, tenantId, input.ownerEmail);
  return { ok: true, tenantId, subdomain: input.subdomain, owner };
}

// ── Self-serve signup (free beta) ────────────────────────────────────────────

/** The wizard's self-serve request: the owner is the signed-in account, so no email. */
export const SelfServeStudioSchema = ProvisionStudioFields.omit({ ownerEmail: true }).extend({
  /** Version of the platform terms + DPA the owner ticked (see apps/web legal/acceptance.ts). */
  termsVersion: z.string().trim().min(1).max(64),
  termsLanguage: z.enum(["he", "en"]),
  /** Cloudflare Turnstile token; required only when TURNSTILE_SECRET_KEY is set. */
  captchaToken: z.string().max(4096).optional(),
  /**
   * The check couldn't load on the owner's network (filters). The account has already
   * proved its inbox (email_confirmed_at) and has one studio at most, so it goes ahead.
   */
  checkUnavailable: z.boolean().optional(),
  /** The ?from= tag from the sign-up link. Sanitised again on the server; a bad value is dropped. */
  signupFrom: z.string().max(200).nullable().optional(),
  /** A private offer code from the sign-up link. */
  offerCode: z.string().max(60).optional(),
}).refine(PAIRING_RULE.check, { message: PAIRING_RULE.message, path: PAIRING_RULE.path });
export type SelfServeStudioInput = z.infer<typeof SelfServeStudioSchema>;

/** Why a self-serve request is refused, with the HTTP status the function returns. */
export type SelfServeRefusal =
  | "self_serve_disabled"
  | "email_not_confirmed"
  | "captcha_failed"
  | "account_has_studio"
  | "subdomain_unavailable";

export const SELF_SERVE_REFUSAL_STATUS: Record<SelfServeRefusal, number> = {
  self_serve_disabled: 403,
  email_not_confirmed: 403,
  captcha_failed: 403,
  account_has_studio: 409,
  subdomain_unavailable: 409,
};

export interface SelfServeDeps {
  /** SELF_SERVE_SIGNUP_ENABLED=true on the project. */
  enabled: boolean;
  /**
   * Separate logins are on for this project (separateStudioLoginsOnServer: the dev project
   * until they go live). Off, a sign-up under the sign-up key makes no studio.
   */
  separateLogins?: boolean;
  /**
   * While sign-up is off: the only accounts that may still sign up, by confirmed email
   * (SELF_SERVE_PRIVATE_EMAILS, comma-separated, kept as a secret so no address is in the code).
   * Lets the platform owner test the real sign-up on the live site before it opens.
   */
  privateEmails?: readonly string[];
  /** Verifies a Turnstile token; null when no TURNSTILE_SECRET_KEY is set (no CAPTCHA). */
  verifyCaptcha: ((token: string) => Promise<boolean>) | null;
  /** create_self_serve_studio RPC; resolves to the new tenant id. */
  createStudio(userId: string, input: SelfServeStudioInput, trial: { endsAt: string; bookingsCloseAt: string }): Promise<string>;
  /** For tests: the current time. */
  now?: () => Date;
  /** Stores the business profile on the new studio (best effort). */
  applyProfile?(tenantId: string, profile: BusinessProfileInput): Promise<void>;
  /** Stores the business address / phone in the legal profile (best effort). */
  applyContact?(tenantId: string, contact: BusinessContactInput): Promise<void>;
  /** Stores the payments step's answers (best effort). */
  applyPayments?(tenantId: string, wish: PaymentsWish): Promise<void>;
  /** Stores the sign-up link's ?from= tag on the new studio (best effort). */
  applySignupFrom?(tenantId: string, from: string): Promise<void>;
  /** Uses a private offer code for the new studio; true when it gets the offer. Required, like addTrialLead. */
  claimOffer(tenantId: string, code: string): Promise<boolean>;
  /**
   * Adds the new trial studio as a lead in HQ (platform-hq-leads.ts). Required, so a caller that
   * forgets it fails the type check instead of skipping the lead silently (self-serve-signup-hq-lead).
   */
  addTrialLead(lead: TrialLeadInput): Promise<void>;
  /** TRIAL_LEADS_IN_HQ; tests set it. */
  trialLeadsOn?: boolean;
}

export type SelfServeResult =
  /** offerApplied: only when the sign-up carried a private code. */
  | { ok: true; tenantId: string; subdomain: string; offerApplied?: boolean }
  | { ok: false; error: SelfServeRefusal | "invalid"; message?: string };

/** create_self_serve_studio / provision_studio error text → a refusal code, if it is one. */
export function selfServeRefusalFor(message: string): SelfServeRefusal | null {
  if (message.includes("account_has_studio")) return "account_has_studio";
  if (message.includes("email_not_confirmed")) return "email_not_confirmed";
  if (/Subdomain (is reserved|already taken)/.test(message)) return "subdomain_unavailable";
  // Two requests racing for the same address: the unique index wins.
  if (message.includes("tenants_subdomain")) return "subdomain_unavailable";
  return null;
}

/** Pure: the owner's name from the sign-up form (user_metadata first_name / last_name). */
export function ownerNameOf(meta: Record<string, unknown> | undefined): string {
  const part = (k: string) => (typeof meta?.[k] === "string" ? (meta[k] as string).trim() : "");
  return [part("first_name"), part("last_name")].filter(Boolean).join(" ");
}

/** Pure: the sign-up link's tag from the request, else from the account metadata kept at email send. */
export function signupFromOf(
  input: { signupFrom?: string | null },
  meta: Record<string, unknown> | undefined,
): string | null {
  return normaliseSignupFrom(input.signupFrom) ??
    normaliseSignupFrom(typeof meta?.[SIGNUP_FROM_METADATA] === "string" ? meta[SIGNUP_FROM_METADATA] as string : null);
}

/** Pure: the comma-separated SELF_SERVE_PRIVATE_EMAILS value as trimmed, lower-case addresses. */
export function parsePrivateEmails(raw: string | null | undefined): string[] {
  return (raw ?? "").split(",").map((e) => e.trim().toLowerCase()).filter((e) => e.includes("@"));
}

/** Pure: whether this confirmed account is on the private sign-up list (exact address, + part included). */
export function isPrivateSignup(
  list: readonly string[] | undefined,
  user: { email?: string | null; email_confirmed_at?: string | null; user_metadata?: Record<string, unknown> },
): boolean {
  const email = realLoginEmail(user).toLowerCase();
  return !!email && !!user.email_confirmed_at && (list ?? []).includes(email);
}

/**
 * Creates a studio for the signed-in account and makes it the studio's admin, on a
 * PLATFORM_TRIAL_DAYS free trial.
 * Off unless the project enables it. The email must be confirmed; the database
 * checks that again, and that the account has no studio yet.
 */
export async function selfServeStudio(
  deps: SelfServeDeps,
  user: { id: string; email?: string | null; email_confirmed_at?: string | null; user_metadata?: Record<string, unknown> },
  input: SelfServeStudioInput,
): Promise<SelfServeResult> {
  if (!deps.enabled && !isPrivateSignup(deps.privateEmails, user)) return { ok: false, error: "self_serve_disabled" };
  if (!user.email_confirmed_at) return { ok: false, error: "email_not_confirmed" };
  if (isStudioLoginKey(String(user.email ?? "")) && deps.separateLogins !== true) {
    return { ok: false, error: "self_serve_disabled" };
  }
  if (deps.verifyCaptcha && !(input.checkUnavailable === true && !input.captchaToken)) {
    const passed = input.captchaToken ? await deps.verifyCaptcha(input.captchaToken) : false;
    if (!passed) return { ok: false, error: "captcha_failed" };
  }
  try {
    // A self-serve studio starts on the free trial (owner, 23 Dec 2026).
    const trial = newStudioTrial(deps.now?.() ?? new Date());
    const endsAt = trial.endsAt;
    const tenantId = await deps.createStudio(user.id, input, trial);
    await applyProfileBestEffort(deps, tenantId, input.profile);
    // The answers first: saving the business number then keeps to them (tenants_takbull_for_business_number).
    await applyPaymentsBestEffort(deps, tenantId, input.payments);
    await applyContactBestEffort(deps, tenantId, input.contact);
    const signupFrom = signupFromOf(input, user.user_metadata);
    await applySignupFromBestEffort(deps, tenantId, signupFrom);
    // Trial studios show as HQ leads: hidden until TRIAL_LEADS_IN_HQ, except the private test list.
    const testSignup = isPrivateSignup(deps.privateEmails, user);
    if (((deps.trialLeadsOn ?? TRIAL_LEADS_IN_HQ) || testSignup)) {
      await deps.addTrialLead({
        studioTenantId: tenantId,
        studioName: input.name,
        subdomain: input.subdomain,
        ownerName: ownerNameOf(user.user_metadata),
        email: realLoginEmail(user) || null,
        trialEndsAt: endsAt,
        campaign: signupFrom,
        testSignup,
      });
    }
    // The link's code, else the one kept on the account (the email link opened on another device).
    const code = parsePrivateCode(input.offerCode) ?? parsePrivateCode(user.user_metadata?.[PRIVATE_OFFER_METADATA_KEY]);
    if (!code) return { ok: true, tenantId, subdomain: input.subdomain };
    // Never blocks the sign-up: the studio can still enter its code on its plan page.
    const offerApplied = await deps.claimOffer(tenantId, code).catch((err) => {
      console.error("private offer code not used", tenantId, err);
      return false;
    });
    return { ok: true, tenantId, subdomain: input.subdomain, offerApplied };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const refusal = selfServeRefusalFor(message);
    if (refusal) return { ok: false, error: refusal };
    return { ok: false, error: "invalid", message };
  }
}

export { verifyTurnstile } from "./turnstile.ts";
