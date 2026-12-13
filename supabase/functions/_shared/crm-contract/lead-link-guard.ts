/**
 * Limits for send-lead-form-link (pure, unit-tested from apps/web).
 * Per studio: at most TENANT_HOURLY_LIMIT link emails an hour (all lead kinds together).
 * Enrol reminders go to the studio's own clients, often a whole school at once before a
 * term starts, so they have their own, larger hourly limit (ENROL_REMINDER_HOURLY_LIMIT,
 * the same as one group email).
 * Per recipient: one email of each kind every RECIPIENT_COOLDOWN_MINUTES.
 */
export const TENANT_HOURLY_LIMIT = 30;
export const ENROL_REMINDER_HOURLY_LIMIT = 500;
export const RECIPIENT_COOLDOWN_MINUTES = 10;

export type LeadLinkKind = "form" | "web_instructions" | "class_link" | "booking_link" | "enrol_reminder";

/** The hourly limit for a kind, and which kinds' sends count towards it. */
export function tenantLimitFor(kind: LeadLinkKind): { limit: number; actions: string[] } {
  if (kind === "enrol_reminder") {
    return { limit: ENROL_REMINDER_HOURLY_LIMIT, actions: [LEAD_LINK_ACTIONS.enrol_reminder] };
  }
  return {
    limit: TENANT_HOURLY_LIMIT,
    actions: Object.entries(LEAD_LINK_ACTIONS)
      .filter(([k]) => k !== "enrol_reminder")
      .map(([, action]) => action),
  };
}

export const LEAD_LINK_ACTIONS: Record<LeadLinkKind, string> = {
  form: "leads.form_link_sent",
  web_instructions: "leads.web_instructions_sent",
  class_link: "leads.class_link_sent",
  booking_link: "leads.booking_link_sent",
  enrol_reminder: "clients.enrol_reminder_sent",
};

export function leadLinkLimitError(input: {
  sentByTenantLastHour: number;
  sentToRecipientRecently: boolean;
  /** Defaults to TENANT_HOURLY_LIMIT (the lead kinds). */
  hourlyLimit?: number;
}): "tenant_limit" | "recipient_cooldown" | null {
  if (input.sentByTenantLastHour >= (input.hourlyLimit ?? TENANT_HOURLY_LIMIT)) return "tenant_limit";
  if (input.sentToRecipientRecently) return "recipient_cooldown";
  return null;
}

const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/;

/** Lower-cased, trimmed address, or null when it is not a plausible single email address. */
export function normaliseRecipient(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  return email.length <= 254 && EMAIL_RE.test(email) ? email : null;
}
