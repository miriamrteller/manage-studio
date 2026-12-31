/**
 * provision-studio: the operator setup wizard's one call (platform owner only).
 *
 * POST { action: "provision", ...ProvisionStudioInput } creates a studio with its
 * settings and emails the owner an invite; they become the studio's admin.
 * POST { action: "invite_owner", tenantId, ownerEmail } re-sends a failed invite.
 *
 * POST { action: "self_serve", ...SelfServeStudioInput } (any signed-in account
 * with a confirmed email, free beta): creates a studio and makes the caller its
 * admin. Off unless SELF_SERVE_SIGNUP_ENABLED=true. If TURNSTILE_SECRET_KEY is
 * set, a Turnstile token (captchaToken) is required.
 */
import { corsHeaders, jsonResponse, internalError } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { tenantBaseUrl } from "../_shared/tenant-url.ts";
import { seedSignedTemplate, type SeedDeps, type SeedTenant } from "../_shared/signed-template-seed.ts";
import { addTrialLead } from "../_shared/platform-hq-leads.ts";
import { SELF_SERVE_SIGNUP_OPEN } from "../_shared/email-dist/platformPlan.js";
import { separateStudioSignupOnServer } from "../_shared/email-dist/studioLogin.js";
import {
  exactIlikePattern,
  InviteOwnerSchema,
  inviteStudioOwner,
  provisionStudio,
  ProvisionStudioSchema,
  SELF_SERVE_REFUSAL_STATUS,
  selfServeStudio,
  parsePrivateEmails,
  SelfServeStudioSchema,
  verifyTurnstile,
  type PaymentsWish,
  type ProvisionStudioDeps,
  type SelfServeDeps,
} from "../_shared/provision-studio.ts";

type ServiceClient = ReturnType<typeof createServiceClient>;

function serviceDeps(service: ServiceClient): ProvisionStudioDeps {
  return {
    async provisionStudio(input) {
      const { data, error } = await service.rpc("provision_studio", {
        p_name: input.name,
        p_subdomain: input.subdomain,
        p_plan: input.plan,
        p_vertical: input.vertical,
        p_owner_email: input.ownerEmail,
        p_language_default: input.languageDefault,
        p_country: input.country,
        p_currency: input.currency,
        p_phone_region: input.phoneRegion,
        p_payment_provider: input.paymentProvider,
        p_invoicing_provider: input.invoicingProvider,
        p_primary_color: input.primaryColor,
        p_accent_color: input.accentColor,
      });
      if (error) throw new Error(error.message);
      return data as string;
    },
    async findProfileByEmail(email) {
      const { data, error } = await service
        .from("user_profiles")
        .select("id, tenant_id, role")
        .ilike("email", exactIlikePattern(email))
        .limit(1)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data as { id: string; tenant_id: string; role: string[] | null } | null;
    },
    async tenantSubdomain(tenantId) {
      const { data } = await service.from("tenants").select("subdomain").eq("id", tenantId).maybeSingle();
      return (data?.subdomain as string | undefined) ?? null;
    },
    async inviteUser(email, subdomain) {
      const { data, error } = await service.auth.admin.inviteUserByEmail(email, {
        data: { subdomain },
        redirectTo: `${tenantBaseUrl(subdomain)}/auth/callback`,
      });
      if (error || !data.user) throw new Error(error?.message ?? "Invite failed");
      return { userId: data.user.id };
    },
    async assignOwner(tenantId, userId) {
      const { error } = await service.rpc("assign_studio_owner", { p_tenant_id: tenantId, p_user_id: userId });
      if (error) throw new Error(error.message);
    },
    applyPayments: (tenantId, wish) => savePaymentsWish(service, tenantId, wish),
    async applyContact(tenantId, contact) {
      const { data, error: readError } = await service.from("tenants").select("legal_profile").eq("id", tenantId).maybeSingle();
      if (readError) throw new Error(readError.message);
      const current = (data?.legal_profile as Record<string, unknown> | null) ?? {};
      const next = {
        ...current,
        ...(contact.address ? { address: contact.address } : {}),
        ...(contact.phone ? { phone: contact.phone } : {}),
        ...(contact.businessNumber ? { business_number: contact.businessNumber } : {}),
      };
      const { error } = await service
        .from("tenants")
        .update({ legal_profile: next, ...(contact.email ? { contact_email: contact.email } : {}) })
        .eq("id", tenantId);
      if (error) throw new Error(error.message);
    },
    async startTrial(tenantId, trial) {
      const { error } = await service
        .from("tenants")
        .update({ trial_ends_at: trial.endsAt, bookings_close_at: trial.bookingsCloseAt })
        .eq("id", tenantId);
      if (error) throw new Error(error.message);
    },
    async applyProfile(tenantId, profile) {
      const { error } = await service
        .from("tenants")
        .update({
          payment_flow: profile.paymentFlow,
          teaches_classes: profile.teachesClasses,
          family_accounts: profile.familyAccounts,
          client_booking: profile.clientBooking,
          ...(profile.healthDeclaration === undefined ? {} : { health_declaration: profile.healthDeclaration }),
          ...(profile.words && Object.keys(profile.words).length > 0 ? { labels: { words: profile.words } } : {}),
        })
        .eq("id", tenantId);
      if (error) throw new Error(error.message);
    },
  };
}

/** The payments step's answers, kept on the new studio with the profile and contact. */
async function savePaymentsWish(service: ServiceClient, tenantId: string, wish: PaymentsWish): Promise<void> {
  const { error } = await service
    .from("tenants")
    .update({
      ...(wish.cardsWanted ? { card_payments_state: "wanted" } : {}),
      ...(wish.cardsDeclined ? { card_payments_declined_at: new Date().toISOString() } : {}),
      invoicing_elsewhere: wish.invoicingElsewhere,
    })
    .eq("id", tenantId);
  if (error) throw new Error(error.message);
}

function seedDeps(service: ServiceClient): SeedDeps {
  return {
    async hasTemplate(tenantId) {
      const { count, error } = await service
        .from("consent_templates")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", tenantId);
      if (error) throw new Error(error.message);
      return (count ?? 0) > 0;
    },
    async activeVersions(tenantId) {
      const { data, error } = await service
        .from("consent_templates")
        .select("audience, language")
        .eq("tenant_id", tenantId)
        .eq("status", "active");
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<{ audience: string | null; language: string | null }>;
    },
    async insertTemplate(row) {
      const { error } = await service.from("consent_templates").insert(row);
      if (error) throw new Error(error.message);
    },
  };
}

const SEED_TENANT_COLUMNS =
  "id, name, skin, language_default, contact_email, legal_profile, health_declaration, verticals(name_en, name_he, default_switches, legal_addon)";

/**
 * Every new studio gets the form its clients sign, right away. Best effort: a
 * failure is logged and reported (formSeeded: false); ensure_signed_template
 * (or the admin's acknowledgement) fills the gap, and a studio whose type needs
 * a form cannot go live without one (acknowledge_studio_legal_pack).
 */
async function seedNewStudio(service: ServiceClient, tenantId: string): Promise<boolean> {
  try {
    const { data } = await service.from("tenants").select(SEED_TENANT_COLUMNS).eq("id", tenantId).maybeSingle();
    if (!data) return false;
    await seedSignedTemplate(seedDeps(service), data as SeedTenant);
    return true;
  } catch (err) {
    console.error("provision-studio: seeding the signed template failed:", err);
    return false;
  }
}

function selfServeDeps(service: ServiceClient, req: Request): SelfServeDeps {
  const secret = Deno.env.get("TURNSTILE_SECRET_KEY")?.trim();
  const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  return {
    enabled: SELF_SERVE_SIGNUP_OPEN || Deno.env.get("SELF_SERVE_SIGNUP_ENABLED")?.trim() === "true",
    separateLogins: separateStudioSignupOnServer(Deno.env.get("SUPABASE_URL")),
    privateEmails: parsePrivateEmails(Deno.env.get("SELF_SERVE_PRIVATE_EMAILS")),
    verifyCaptcha: secret ? (token) => verifyTurnstile(secret, token, ip) : null,
    async claimOffer(tenantId, code) {
      const { data, error } = await service.rpc("claim_private_offer_for", { p_tenant_id: tenantId, p_code: code });
      if (error) throw new Error(error.message);
      return data === "ok";
    },
    addTrialLead: (lead) => addTrialLead(service, lead),
    async createStudio(userId, input, trial) {
      const { data, error } = await service.rpc("create_self_serve_studio", {
        p_user_id: userId,
        p_name: input.name,
        p_subdomain: input.subdomain,
        p_plan: input.plan,
        p_vertical: input.vertical,
        p_language_default: input.languageDefault,
        p_country: input.country,
        p_currency: input.currency,
        p_phone_region: input.phoneRegion,
        p_payment_provider: input.paymentProvider,
        p_invoicing_provider: input.invoicingProvider,
        p_primary_color: input.primaryColor,
        p_accent_color: input.accentColor,
        p_terms_version: input.termsVersion,
        p_terms_language: input.termsLanguage,
        p_ip_address: ip,
        p_user_agent: req.headers.get("user-agent"),
        p_trial_ends_at: trial.endsAt,
        p_bookings_close_at: trial.bookingsCloseAt,
      });
      if (error) throw new Error(error.message);
      return data as string;
    },
    applyPayments: (tenantId, wish) => savePaymentsWish(service, tenantId, wish),
    async applyContact(tenantId, contact) {
      const { data, error: readError } = await service.from("tenants").select("legal_profile").eq("id", tenantId).maybeSingle();
      if (readError) throw new Error(readError.message);
      const current = (data?.legal_profile as Record<string, unknown> | null) ?? {};
      const next = {
        ...current,
        ...(contact.address ? { address: contact.address } : {}),
        ...(contact.phone ? { phone: contact.phone } : {}),
        ...(contact.businessNumber ? { business_number: contact.businessNumber } : {}),
      };
      const { error } = await service
        .from("tenants")
        .update({ legal_profile: next, ...(contact.email ? { contact_email: contact.email } : {}) })
        .eq("id", tenantId);
      if (error) throw new Error(error.message);
    },
    async applySignupFrom(tenantId, from) {
      const { error } = await service.from("tenants").update({ signup_from: from }).eq("id", tenantId);
      if (error) throw new Error(error.message);
    },
    async applyProfile(tenantId, profile) {
      const { error } = await service
        .from("tenants")
        .update({
          payment_flow: profile.paymentFlow,
          teaches_classes: profile.teachesClasses,
          family_accounts: profile.familyAccounts,
          client_booking: profile.clientBooking,
          ...(profile.healthDeclaration === undefined ? {} : { health_declaration: profile.healthDeclaration }),
          ...(profile.words && Object.keys(profile.words).length > 0 ? { labels: { words: profile.words } } : {}),
        })
        .eq("id", tenantId);
      if (error) throw new Error(error.message);
    },
  };
}

Deno.serve(withMonitoring("provision-studio", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("authorization") ?? "").replace("Bearer ", "");
  if (!token) return jsonResponse({ error: "Missing authorization" }, 401);

  const service = createServiceClient();
  const { data: { user }, error: authError } = await service.auth.getUser(token);
  if (authError || !user) return jsonResponse({ error: "Unauthorized" }, 401);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON" }, 400);
  }

  // Self-serve: the caller creates their own studio (checks inside).
  if (body.action === "self_serve") {
    const parsed = SelfServeStudioSchema.safeParse(body);
    if (!parsed.success) return jsonResponse({ error: "Invalid request", issues: parsed.error.issues }, 400);
    const result = await selfServeStudio(selfServeDeps(service, req), user, parsed.data);
    if (result.ok) return jsonResponse({ ...result, formSeeded: await seedNewStudio(service, result.tenantId) });
    if (result.error === "invalid") return jsonResponse({ error: result.message ?? "Invalid request" }, 400);
    return jsonResponse({ error: result.error }, SELF_SERVE_REFUSAL_STATUS[result.error]);
  }

  const { data: profile } = await service.from("user_profiles").select("role").eq("id", user.id).maybeSingle();
  const roles = (profile?.role as string[] | null) ?? [];

  // Backfill: the signed form for studios that have none. A studio admin may
  // ask for their own studio; the platform owner for one studio or all of them.
  if (body.action === "ensure_signed_template") {
    const isSuperAdmin = roles.includes("super_admin");
    const { data: me } = await service.from("user_profiles").select("tenant_id").eq("id", user.id).maybeSingle();
    const ownTenant = (me?.tenant_id as string | null) ?? null;
    const requested = typeof body.tenantId === "string" ? body.tenantId : null;
    if (!isSuperAdmin && !(roles.includes("tenant_admin") && ownTenant && (!requested || requested === ownTenant))) {
      return jsonResponse({ error: "Forbidden" }, 403);
    }
    const target = isSuperAdmin ? requested : ownTenant;
    // fillMissing (super_admin, one named studio): add the language / audience
    // versions an existing studio lacks; its active forms are left as they are.
    const fillMissing = body.fillMissing === true;
    if (fillMissing && !(isSuperAdmin && requested)) {
      return jsonResponse({ error: "fillMissing needs a super_admin and a tenantId" }, 400);
    }
    let query = service.from("tenants").select(SEED_TENANT_COLUMNS);
    if (target) query = query.eq("id", target);
    const { data: tenants, error } = await query;
    if (error) return internalError("provision-studio", error);
    let seeded = 0;
    for (const t of tenants ?? []) {
      seeded += await seedSignedTemplate(seedDeps(service), t as SeedTenant, { fillMissing });
    }
    return jsonResponse({ seeded, checked: (tenants ?? []).length });
  }
  if (!roles.includes("super_admin")) return jsonResponse({ error: "Forbidden" }, 403);
  const deps = serviceDeps(service);

  if (body.action === "invite_owner") {
    const parsed = InviteOwnerSchema.safeParse(body);
    if (!parsed.success) return jsonResponse({ error: "Invalid request", issues: parsed.error.issues }, 400);
    const owner = await inviteStudioOwner(deps, parsed.data.tenantId, parsed.data.ownerEmail);
    return jsonResponse({ owner });
  }

  const parsed = ProvisionStudioSchema.safeParse(body);
  if (!parsed.success) return jsonResponse({ error: "Invalid request", issues: parsed.error.issues }, 400);
  try {
    const result = await provisionStudio(deps, parsed.data);
    if (!result.ok) return jsonResponse({ error: result.error }, 409);
    return jsonResponse({ ...result, formSeeded: await seedNewStudio(service, result.tenantId) });
  } catch (err) {
    // provision_studio's messages are plain validation text (taken subdomain etc.).
    return jsonResponse({ error: err instanceof Error ? err.message : "Provisioning failed" }, 400);
  }
}));
