import {
  renderAuthMagicLinkHtml,
  renderStudioOwnerWelcome,
} from "../_shared/render-auth-email.ts";
import { isPlatformEmailConfig, type TenantEmailConfig } from "../_shared/tenant-email.ts";
import { OPALSWIFT_EMAIL_ANCHOR } from "../_shared/render-auth-email.ts";
import { directionOf } from "../_shared/email-dist/i18n/languages.js";
import { copyIn } from "../_shared/email-dist/i18n/copy.js";

export interface ComposeAuthEmailInput {
  action: string;
  tenant: TenantEmailConfig;
  confirmationUrl: string;
  otpCode?: string;
  /** The studio's magic-link string overrides (subject etc.). */
  strings: Record<string, unknown>;
  /** The studio's address, e.g. https://<sub>.opalswift.com; null if it cannot be built. */
  studioUrl: string | null;
}

export interface AuthEmailMessage {
  subject: string;
  html: string;
  replyTo?: string;
}

export function subjectForAction(
  action: string,
  schoolName: string,
  strings: Record<string, unknown>,
): string {
  if (action === "magiclink" || action === "signup") {
    const template = String(strings.subject || strings.preview || "Sign in to {schoolName}");
    return template.replace("{schoolName}", schoolName);
  }
  if (action === "recovery") {
    return `Reset your password — ${schoolName}`;
  }
  if (action === "invite") {
    return `You've been invited to ${schoolName}`;
  }
  if (action === "email_change") {
    return `Confirm your email change — ${schoolName}`;
  }
  return `Notification from ${schoolName}`;
}

/**
 * Subject, HTML and Reply-To for one auth email. An "invite" for a studio (only
 * provision-studio sends invites: a new studio's owner) gets the OpalSwift
 * welcome; everything else is the studio's magic-link email, as before.
 */
export function composeAuthEmail(input: ComposeAuthEmailInput): AuthEmailMessage {
  const { action, tenant, confirmationUrl, otpCode, strings, studioUrl } = input;

  if (action === "invite" && tenant.id && studioUrl) {
    return renderStudioOwnerWelcome({
      language: tenant.language,
      studioName: tenant.name,
      studioUrl,
      inviteUrl: confirmationUrl,
    });
  }

  return {
    subject: subjectForAction(action, tenant.name, strings),
    html: renderAuthMagicLinkHtml({
      language: tenant.language,
      schoolName: tenant.name,
      magicLinkUrl: confirmationUrl,
      otpCode,
      primaryColor: tenant.primary_color,
      accentColor: tenant.accent_color,
      // OpalSwift's own mail (platform host) shifts toward its purple; a studio's toward its accent.
      gradientAnchor: isPlatformEmailConfig(tenant) ? OPALSWIFT_EMAIL_ANCHOR : undefined,
    }),
  };
}

const HELP_EMAIL = "hello@opalswift.com";

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * The notice to the OLD address after a login-email change (Supabase
 * email_changed_notification). No link: it only says what happened and who to contact.
 */
export function composeLoginEmailChangedNotice(input: { tenant: TenantEmailConfig; newEmail: string }): AuthEmailMessage {
  const language = input.tenant.language;
  const t = copyIn(language);
  const studio = escapeHtml(input.tenant.name);
  const newEmail = escapeHtml(input.newEmail);
  const subject = t("login_email_changed.subject", { studio: input.tenant.name });
  const lines = [
    t("login_email_changed.changed", { studio, email: newEmail }),
    t("login_email_changed.not_you", { help: `<a href="mailto:${HELP_EMAIL}">${HELP_EMAIL}</a>` }),
  ];
  const html = `<!doctype html><html lang="${language}" dir="${directionOf(language)}"><body style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#1f2937;padding:24px">${
    lines.map((l) => `<p>${l}</p>`).join("")
  }</body></html>`;
  return { subject, html, replyTo: HELP_EMAIL };
}

/** Supabase's security notices (Auth → Emails → Security notifications) that we send. */
export const SECURITY_NOTICE_ACTIONS = {
  password_changed_notification: "password",
  mfa_factor_enrolled_notification: "two_step_on",
  mfa_factor_unenrolled_notification: "two_step_off",
} as const;

export type SecurityNoticeAction = keyof typeof SECURITY_NOTICE_ACTIONS;

export function isSecurityNoticeAction(action: string): action is SecurityNoticeAction {
  return Object.hasOwn(SECURITY_NOTICE_ACTIONS, action);
}

/**
 * The notice after a password change or a two-step sign-in change. No link that signs in:
 * it says what happened and, if it wasn't them, how to choose a new password and whom to tell.
 * signInUrl is the studio's own sign-in page; without it the page is named, not linked.
 */
export function composeSecurityNotice(input: {
  action: SecurityNoticeAction;
  tenant: TenantEmailConfig;
  signInUrl: string | null;
}): AuthEmailMessage {
  const language = input.tenant.language;
  const t = copyIn(language);
  const kind = SECURITY_NOTICE_ACTIONS[input.action];
  const studio = escapeHtml(input.tenant.name);
  const pageName = t("security_notice.signin_page", { studio });
  const signin = input.signInUrl ? `<a href="${escapeHtml(input.signInUrl)}">${pageName}</a>` : pageName;
  const subject = t(`security_notice.${kind}_subject`, { studio: input.tenant.name });
  const lines = [
    t(kind === "password" ? "security_notice.password_changed" : `security_notice.${kind}`, { studio }),
    t("security_notice.was_you"),
    t("security_notice.not_you", { signin, help: `<a href="mailto:${HELP_EMAIL}">${HELP_EMAIL}</a>` }),
  ];
  const html = `<!doctype html><html lang="${language}" dir="${directionOf(language)}"><body style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#1f2937;padding:24px">${
    lines.map((l) => `<p>${l}</p>`).join("")
  }</body></html>`;
  return { subject, html, replyTo: HELP_EMAIL };
}

/**
 * Sent instead of a sign-in email when a studio's sign-in page was used with an email whose
 * login belongs to a different studio (see page-studio.ts). It carries only the page's own
 * studio: no link, no code, and nothing about any other studio, so studios stay separate.
 */
export function composeOtherStudioSignInNotice(input: { tenant: TenantEmailConfig }): AuthEmailMessage {
  const language = input.tenant.language;
  const t = copyIn(language);
  const studio = escapeHtml(input.tenant.name);
  const studioReplyTo = input.tenant.contact_email?.trim() || null;
  const subject = t("other_studio_sign_in.subject", { studio: input.tenant.name });
  const lines = [
    t("other_studio_sign_in.asked", { studio }),
    t("other_studio_sign_in.no_link", { studio }),
    studioReplyTo
      ? t("other_studio_sign_in.help_studio", { studio })
      : t("other_studio_sign_in.help_opalswift", { help: `<a href="mailto:${HELP_EMAIL}">${HELP_EMAIL}</a>` }),
    t("other_studio_sign_in.payments", { studio }),
    t("other_studio_sign_in.not_you"),
  ];
  const html = `<!doctype html><html lang="${language}" dir="${directionOf(language)}"><body style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#1f2937;padding:24px">${
    lines.map((l) => `<p>${l}</p>`).join("")
  }</body></html>`;
  return { subject, html, replyTo: studioReplyTo ?? HELP_EMAIL };
}

/**
 * Sent instead of a sign-in email when the "create your studio" page was used with an email
 * that already has a login at a studio (see page-studio.ts). OpalSwift's own note: no link,
 * and no studio named, so it never shows where the email is already used.
 */
export function composeSignupEmailInUseNotice(input: { language: TenantEmailConfig["language"] }): AuthEmailMessage {
  const language = input.language;
  const t = copyIn(language);
  const help = `<a href="mailto:${HELP_EMAIL}">${HELP_EMAIL}</a>`;
  const lines = [
    t("signup_email_in_use.asked"),
    t("signup_email_in_use.cant"),
    t("signup_email_in_use.next", { help }),
    t("signup_email_in_use.not_you"),
  ];
  const html = `<!doctype html><html lang="${language}" dir="${directionOf(language)}"><body style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#1f2937;padding:24px">${
    lines.map((l) => `<p>${l}</p>`).join("")
  }</body></html>`;
  return { subject: t("signup_email_in_use.subject"), html, replyTo: HELP_EMAIL };
}
