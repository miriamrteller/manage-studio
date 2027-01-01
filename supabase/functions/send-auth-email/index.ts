import "@supabase/functions-js/edge-runtime.d.ts";
import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";
import { sendHtmlEmail } from "../_shared/email-client.ts";

const MAGIC_LINK_TEMPLATE = "magic_link";
import {
  composeAuthEmail,
  composeLoginEmailChangedNotice,
  composeSecurityNotice,
  isSecurityNoticeAction,
  SECURITY_NOTICE_ACTIONS,
  composeOtherStudioSignInNotice,
  composeSignupEmailInUseNotice,
} from "./compose.ts";
import {
  isOtherStudioSignIn,
  isPageSignInAction,
  isSignupWithStudioLogin,
  redirectOnStudio,
  sendsToOwnStudio,
  type PageHost, pageHostFromRedirect } from "./page-studio.ts";
import { authEmailRecipients } from "./recipients.ts";
import { isStudioLoginKey, realLoginEmail } from "../_shared/email-dist/studioLogin.js";
import { appRootDomain, normaliseCustomDomain, tenantBaseUrl, tenantBaseUrlFor } from "../_shared/tenant-url.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import {
  getEmailTemplateOverrides,
  getTenantBySubdomain,
  getTenantEmailConfig,
  getTenantForAuthUser,
  type TenantEmailConfig,
} from "../_shared/tenant-email.ts";
import { recordSignupLead } from "../_shared/platform-hq-leads.ts";
import { signupLinkLead } from "./signup-lead.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { signInEmailIsOff } from "../_shared/no-receipts.ts";
import { resolveEmailLanguage } from "../_shared/resolve-email-language.ts";

interface AuthEmailHookUser {
  id?: string;
  email: string;
  /** Set during an email change: the address being changed to. */
  new_email?: string | null;
  user_metadata?: Record<string, unknown>;
}

interface AuthEmailHookData {
  token: string;
  token_hash: string;
  /** email_change with secure change on: see recipients.ts (the names are reversed). */
  token_new?: string;
  token_hash_new?: string;
  /** email_changed_notification: the address the login was changed from. */
  old_email?: string;
  redirect_to: string;
  email_action_type: string;
  site_url: string;
}

interface AuthEmailHookPayload {
  user: AuthEmailHookUser;
  email_data: AuthEmailHookData;
}

const AUTH_EMAIL_ACTIONS = new Set([
  "signup",
  "magiclink",
  "recovery",
  "invite",
  "email_change",
  "email_changed_notification",
  ...Object.keys(SECURITY_NOTICE_ACTIONS),
]);

/**
 * Link straight to the app callback with token_hash so sign-in works from any
 * browser/device (Supabase /verify + PKCE requires the same browser that requested the code).
 */
function buildConfirmationUrl(emailData: AuthEmailHookData, tokenHash: string = emailData.token_hash): string {
  const redirectTo = emailData.redirect_to?.trim() || emailData.site_url?.trim();
  if (!redirectTo) {
    throw new Error("Missing redirect_to for auth email link");
  }

  const url = new URL(redirectTo);
  url.searchParams.delete("login_method");
  url.searchParams.set("token_hash", tokenHash);
  url.searchParams.set("type", emailData.email_action_type);
  return url.toString();
}

/**
 * Every sign-in email carries the 6-digit code as well as the button, so someone who opens the
 * email on another device (where the one-time link may not work) can type the code instead.
 * Nothing to include when Auth sent no code (it always does for OTP and magic-link sign-in).
 */
function shouldIncludeOtpInEmail(emailData: AuthEmailHookData): boolean {
  return Boolean(emailData.token?.trim());
}

/** The studio's address for the welcome email; null falls back to the plain invite. */
/** The studio's sign-in page, or null (the notice then names the page without a link). */
async function signInPageFor(
  supabase: ReturnType<typeof createServiceClient>,
  tenantId: string | null | undefined,
): Promise<string | null> {
  if (!tenantId) return null;
  try {
    return `${await tenantBaseUrlFor(supabase, tenantId)}/login`;
  } catch (error) {
    console.warn("send-auth-email: cannot build the sign-in page address:", error instanceof Error ? error.message : error);
    return null;
  }
}

function studioUrlFor(subdomain: string): string | null {
  if (!subdomain) return null;
  try {
    return tenantBaseUrl(subdomain);
  } catch (error) {
    console.warn("send-auth-email: cannot build the studio address:", error);
    return null;
  }
}

/** The studio whose page asked for this email (from redirect_to), or null for no studio. */
async function studioOfPage(
  supabase: ReturnType<typeof createServiceClient>,
  page: PageHost,
): Promise<TenantEmailConfig | null> {
  if (page.kind === "subdomain") return await getTenantBySubdomain(supabase, page.subdomain);
  if (page.kind === "custom_domain") {
    const host = normaliseCustomDomain(page.host);
    if (!host) return null;
    const { data } = await supabase.from("tenants").select("id").eq("custom_domain", host).maybeSingle();
    return data?.id ? await getTenantEmailConfig(supabase, data.id as string) : null;
  }
  return null;
}

/** True when this login runs its studio (tenant_admin) or is the platform owner. */
async function isStudioOwner(
  supabase: ReturnType<typeof createServiceClient>,
  userId: string | undefined,
): Promise<boolean> {
  if (!userId) return false;
  const { data } = await supabase.from("user_profiles").select("role").eq("id", userId).maybeSingle();
  const roles = Array.isArray(data?.role) ? (data.role as string[]) : [];
  return roles.includes("tenant_admin") || roles.includes("super_admin");
}

/**
 * Where a login's emails go: its Auth email, or for a studio login key the login's real
 * email (its profile, else the email it was made for).
 */
async function deliveryEmailFor(
  supabase: ReturnType<typeof createServiceClient>,
  user: AuthEmailHookUser,
): Promise<string> {
  if (!isStudioLoginKey(user.email)) return user.email;
  if (user.id) {
    const { data } = await supabase.from("user_profiles").select("email").eq("id", user.id).maybeSingle();
    if (typeof data?.email === "string" && data.email.includes("@")) return data.email;
  }
  const real = realLoginEmail(user);
  if (real.includes("@")) return real;
  throw new Error("No real email for this login");
}

function rootDomainOrEmpty(): string {
  try {
    return appRootDomain();
  } catch {
    return "";
  }
}

Deno.serve(withMonitoring("send-auth-email", async (req) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json" },
    });
  }

  const hookSecretRaw = Deno.env.get("SEND_EMAIL_HOOK_SECRET")?.trim().replace(
    /^["']|["']$/g,
    "",
  );
  if (!hookSecretRaw) {
    console.error(
      "SEND_EMAIL_HOOK_SECRET is not configured on the project (supabase secrets set)",
    );
    return new Response(JSON.stringify({ error: "Hook secret missing" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Supabase provides v1,whsec_<base64> — library expects whsec_<base64> or raw base64.
  const hookSecret = hookSecretRaw.startsWith("v1,whsec_")
    ? hookSecretRaw.replace(/^v1,whsec_/, "whsec_")
    : hookSecretRaw.startsWith("whsec_")
    ? hookSecretRaw
    : `whsec_${hookSecretRaw}`;
  const wh = new Webhook(hookSecret);

  try {
    const payload = await req.text();
    // Collect all headers (Supabase Auth sends webhook-id, webhook-timestamp, webhook-signature).
    const headers: Record<string, string> = {};
    req.headers.forEach((value, key) => {
      headers[key] = value;
    });

    if (!headers["webhook-signature"] && !headers["Webhook-Signature"]) {
      console.error(
        "send-auth-email: missing webhook-signature — request is not from Auth hook (curl/tests omit it)",
      );
      return new Response(JSON.stringify({ error: "Missing required headers" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }

    const verified = wh.verify(payload, headers) as AuthEmailHookPayload;

    const { user: authUser, email_data: emailData } = verified;
    // A studio login key is never an inbox: deliver to the login's real email.
    const user = { ...authUser, email: await deliveryEmailFor(createServiceClient(), authUser) };
    const action = emailData.email_action_type;

    if (!AUTH_EMAIL_ACTIONS.has(action)) {
      console.warn(`Unhandled auth email action: ${action}`);
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    const fromEmail = Deno.env.get("NOTIFICATION_FROM_EMAIL");
    if (!fromEmail) {
      throw new Error("NOTIFICATION_FROM_EMAIL is not configured");
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    if (!supabaseUrl) {
      throw new Error("SUPABASE_URL is not configured");
    }

    const supabase = createServiceClient();
    const studio = await getTenantForAuthUser(supabase, user);

    // The "create your studio" page with an email that already has a studio login: a
    // neutral OpalSwift note, never that studio's sign-in email.
    if (isSignupWithStudioLogin({ action, redirectTo: emailData.redirect_to, loginStudioId: studio.id })) {
      const note = composeSignupEmailInUseNotice({ language: studio.language });
      await sendHtmlEmail({ to: user.email, from: fromEmail, subject: note.subject, html: note.html, replyTo: note.replyTo });
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Studios are entirely separate: a studio's sign-in page never sends another studio's
    // sign-in email, link or name. The person gets a short note from the page's own studio
    // instead, and the page shows the same "check your email" as for a login there.
    if (isPageSignInAction(action)) {
      const pageStudio = await studioOfPage(
        supabase,
        pageHostFromRedirect(emailData.redirect_to, rootDomainOrEmpty()),
      );
      if (
        pageStudio &&
        isOtherStudioSignIn({ action, pageStudioId: pageStudio.id, loginStudioId: studio.id })
      ) {
        const notice = composeOtherStudioSignInNotice({
          tenant: {
            ...pageStudio,
            language: await resolveEmailLanguage(supabase, {
              tenantId: pageStudio.id,
              userId: null,
              email: user.email,
              tenantDefault: pageStudio.language,
            }),
          },
        });
        await sendHtmlEmail({
          to: user.email,
          from: fromEmail,
          subject: notice.subject,
          html: notice.html,
          replyTo: notice.replyTo,
        });
        return new Response(JSON.stringify({}), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
    }
    // The studio ticked "No receipts sent, and no sign-in, for this client": nothing is sent.
    if (await signInEmailIsOff(supabase, { action, tenantId: studio.id, email: user.email, userId: user.id })) {
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    // app.opalswift.com is the door for studio owners: a client or teacher who asks there
    // gets their own studio's sign-in email, opening their studio's own address, no code.
    let emailDataToSend = emailData;
    let withCode = shouldIncludeOtpInEmail(emailData);
    if (
      sendsToOwnStudio({
        action,
        redirectTo: emailData.redirect_to,
        rootDomain: rootDomainOrEmpty(),
        loginStudioId: studio.id,
        isStudioOwner: await isStudioOwner(supabase, user.id),
        keyLogin: isStudioLoginKey(user.email),
      })
    ) {
      emailDataToSend = {
        ...emailData,
        redirect_to: redirectOnStudio(emailData.redirect_to, await tenantBaseUrlFor(supabase, studio.id)),
      };
      withCode = false;
    }

    // A studio's sign-in emails go in the person's own language (their login's, else the
    // one they booked in), else the studio's.
    const tenant = studio.id
      ? {
        ...studio,
        language: await resolveEmailLanguage(supabase, {
          tenantId: studio.id,
          userId: user.id ?? null,
          email: user.email,
          tenantDefault: studio.language,
        }),
      }
      : studio;
    // The platform host's emails (no studio) have no studio customisations.
    const overrides = tenant.id
      ? await getEmailTemplateOverrides(supabase, tenant.id, MAGIC_LINK_TEMPLATE, tenant.language)
      : null;

    const strings = overrides ?? {};

    // One email for most actions; an email change can need two (both addresses confirm),
    // and the "login email changed" notice goes to the old address.
    // A security notice links to the studio's own sign-in page (custom domain included).
    const signInUrl = isSecurityNoticeAction(action) ? await signInPageFor(supabase, tenant.id) : null;

    for (const planned of authEmailRecipients(user, emailData)) {
      const message = action === "email_changed_notification"
        ? composeLoginEmailChangedNotice({ tenant, newEmail: user.email })
        : isSecurityNoticeAction(action)
        ? composeSecurityNotice({ action, tenant, signInUrl })
        : composeAuthEmail({
          action,
          tenant,
          confirmationUrl: buildConfirmationUrl(emailDataToSend, planned.tokenHash),
          otpCode: withCode ? planned.token : undefined,
          strings,
          studioUrl: studioUrlFor(tenant.subdomain),
        });

      await sendHtmlEmail({
        to: planned.to,
        from: fromEmail,
        subject: message.subject,
        html: message.html,
        replyTo: message.replyTo,
      });
    }

    // The link is on its way: now they are a lead in HQ, or the lead they already were moves on.
    // Supabase Auth waits only a few seconds for this answer, so it is saved after answering.
    const lead = signupLinkLead({
      action,
      redirectTo: emailData.redirect_to,
      loginStudioId: studio.id,
      email: user.email,
      metadata: user.user_metadata,
    });
    if (lead) {
      const work = recordSignupLead(supabase, lead).catch((err) => console.error("send-auth-email: sign-up lead not saved", err));
      const runtime = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
      if (runtime?.waitUntil) runtime.waitUntil(work);
      else await work;
    }

    return new Response(JSON.stringify({}), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Hook failed";
    const errorName = error instanceof Error ? error.name : "Error";

    if (errorName === "WebhookVerificationError") {
      console.error(
        "send-auth-email: SEND_EMAIL_HOOK_SECRET does not match Auth → Hooks → Send Email. Regenerate secret in dashboard, update .env, run: pnpm secrets:email",
      );
    } else {
      console.error(`send-auth-email hook error [${errorName}]:`, message);
    }

    return new Response(JSON.stringify({ error: message, errorName }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}));
