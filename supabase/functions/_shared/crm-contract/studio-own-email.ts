/**
 * An enquiry sent with the studio's own email address is not a lead: it is
 * someone at the studio trying the form (a fake lead). This refuses it on the
 * studio enquiry form (crm-lead-capture) and on the opalswift.com contact
 * form, which files leads in the hq studio (crm-lead-ingest).
 *
 * "The studio's own" means any of:
 *   - the business email and sending address on the studio (tenants);
 *   - the emails on its legal pages (legal_profile);
 *   - the login email of anyone with a staff role in the studio;
 *   - the email on any staff record;
 *   - any address at the studio's own domain (the domain of its business,
 *     sending or legal-page email, e.g. anything@studio.com), unless that is a
 *     public mail service such as gmail.com.
 *
 * Addresses match ignoring case and a "+tag" before the @.
 *
 * The lookup never blocks a real enquiry: if it fails, the enquiry goes
 * through as before.
 */

/** Roles that mean a login belongs to the studio, not to a client. */
export const STUDIO_STAFF_ROLES = [
  "tenant_admin",
  "super_admin",
  "staff",
  "teacher",
  "photographer",
] as const;

/** Legal-page fields that hold an email address. */
const LEGAL_EMAIL_KEYS = ["email", "privacy_contact_email", "accessibility_contact_email"] as const;

/** Lower case, trimmed, with any "+tag" before the @ removed. Null when not an address. */
export function normaliseEmailForMatch(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  const at = email.lastIndexOf("@");
  if (at <= 0 || at === email.length - 1) return null;
  const local = email.slice(0, at).replace(/\+.*$/, "");
  if (!local) return null;
  return `${local}@${email.slice(at + 1)}`;
}

/**
 * Mail services anyone can sign up to. A studio whose business email is at one
 * of these has no domain of its own, so only its exact addresses match.
 */
export const PUBLIC_MAIL_DOMAINS: ReadonlySet<string> = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "hotmail.co.uk", "live.com",
  "msn.com", "yahoo.com", "yahoo.co.uk", "ymail.com", "icloud.com", "me.com", "mac.com",
  "aol.com", "proton.me", "protonmail.com", "pm.me", "gmx.com", "gmx.net", "mail.com",
  "zoho.com", "yandex.com", "walla.co.il", "walla.com", "012.net.il", "013.net",
  "bezeqint.net", "netvision.net.il", "zahav.net.il", "inter.net.il",
]);

/** The studio's own domain from one of its addresses; null for public mail services. */
export function ownDomainOf(value: unknown): string | null {
  const email = normaliseEmailForMatch(value);
  if (!email) return null;
  const domain = email.slice(email.lastIndexOf("@") + 1);
  return PUBLIC_MAIL_DOMAINS.has(domain) ? null : domain;
}

/**
 * True when `email` is one of the studio's own addresses, or is at one of the
 * studio's own domains (`ownDomains`, from ownDomainOf).
 */
export function isStudioOwnEmail(
  email: string | null | undefined,
  ownEmails: Iterable<unknown>,
  ownDomains: Iterable<string | null> = [],
): boolean {
  const target = normaliseEmailForMatch(email);
  if (!target) return false;
  for (const own of ownEmails) {
    if (normaliseEmailForMatch(own) === target) return true;
  }
  const domain = target.slice(target.lastIndexOf("@") + 1);
  for (const own of ownDomains) {
    if (own && own === domain) return true;
  }
  return false;
}

/** The studio's email fields as stored on the tenant row. */
export function tenantOwnEmails(tenant: {
  contact_email?: string | null;
  from_email?: string | null;
  legal_profile?: unknown;
}): string[] {
  const out: string[] = [];
  if (tenant.contact_email) out.push(tenant.contact_email);
  if (tenant.from_email) out.push(tenant.from_email);
  const legal = tenant.legal_profile;
  if (legal && typeof legal === "object") {
    for (const key of LEGAL_EMAIL_KEYS) {
      const v = (legal as Record<string, unknown>)[key];
      if (typeof v === "string" && v.trim()) out.push(v);
    }
  }
  return out;
}

/** Only what this check needs from a Supabase service client. */
// deno-lint-ignore no-explicit-any
type ServiceClient = { from: (table: string) => any };

/**
 * True when `email` belongs to the studio itself. Reads the tenant's own
 * email fields, staff logins and staff records. Any read error counts as
 * "not the studio's", so a real enquiry is never lost to it.
 */
export async function enquiryUsesStudioEmail(
  service: ServiceClient,
  tenantId: string,
  email: string | null | undefined,
): Promise<boolean> {
  if (!normaliseEmailForMatch(email)) return false;
  try {
    const [tenantRes, profilesRes, staffRes] = await Promise.all([
      service
        .from("tenants")
        .select("contact_email, from_email, legal_profile")
        .eq("id", tenantId)
        .maybeSingle(),
      service
        .from("user_profiles")
        .select("email")
        .eq("tenant_id", tenantId)
        .overlaps("role", [...STUDIO_STAFF_ROLES]),
      service
        .from("staff")
        .select("email")
        .eq("tenant_id", tenantId)
        .not("email", "is", null),
    ]);
    const own: unknown[] = [];
    // Only the studio's own email fields give a domain: a teacher's or staff
    // login's work address (say, at a school) must not shut out that domain.
    const ownDomains: Array<string | null> = [];
    if (tenantRes.error) console.error("studio-own-email: tenant read failed", tenantRes.error.message);
    else if (tenantRes.data) {
      const tenantEmails = tenantOwnEmails(tenantRes.data);
      own.push(...tenantEmails);
      ownDomains.push(...tenantEmails.map(ownDomainOf));
    }
    if (profilesRes.error) console.error("studio-own-email: staff logins read failed", profilesRes.error.message);
    else for (const row of profilesRes.data ?? []) own.push(row.email);
    if (staffRes.error) console.error("studio-own-email: staff read failed", staffRes.error.message);
    else for (const row of staffRes.data ?? []) own.push(row.email);
    return isStudioOwnEmail(email, own, ownDomains);
  } catch (err) {
    console.error("studio-own-email: check failed", err);
    return false;
  }
}
