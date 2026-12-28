/**
 * Tenant-facing base URL.
 *
 * APP_URL is a single platform-wide value, so building a tenant's links from it
 * only works while exactly one tenant exists. With APP_URL set to
 * https://creativeballet.opalswift.com — as the go-live plan instructs — a
 * second studio's parents would receive booking and waiver links pointing at
 * Creative Ballet's site. The waiver token itself carries `tid` and is rejected
 * on mismatch, so the link would land on the wrong studio and then fail.
 *
 * Tenant-specific values belong in the database. The subdomain already lives on
 * `tenants.subdomain`; the only platform-wide part is the root domain.
 *
 * Genuinely platform-level URLs must NOT use this: the Google OAuth redirect_uri
 * has to match the single URI registered with Google, so those keep APP_URL.
 */
import { getEnv } from "./edge-runtime/env.ts";

/**
 * Root domain shared by every tenant, e.g. "opalswift.com".
 * Falls back to deriving from APP_URL so existing single-tenant deployments keep
 * working, but prefer setting it explicitly.
 */
export function appRootDomain(): string {
  const explicit = getEnv("APP_ROOT_DOMAIN")?.trim();
  if (explicit) return explicit.replace(/^https?:\/\//, "").replace(/\/$/, "");

  const appUrl = getEnv("APP_URL")?.trim();
  if (!appUrl) {
    throw new Error(
      "APP_ROOT_DOMAIN is not configured (e.g. opalswift.com) and APP_URL is unset — " +
        "cannot build tenant links.",
    );
  }
  const host = appUrl.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  // Strip a leading subdomain label so a legacy APP_URL of
  // creativeballet.opalswift.com still yields opalswift.com.
  const parts = host.split(".");
  return parts.length > 2 ? parts.slice(1).join(".") : host;
}

/** The tenant fields a link needs: the subdomain, plus the optional custom domain. */
export interface TenantUrlInput {
  subdomain: string | null | undefined;
  /** tenants.custom_domain, e.g. app.creativeballetacademy.com. Preferred when set. */
  custom_domain?: string | null;
}

/** A clean host (lower-case, no scheme, path, port or trailing dot), or null. */
export function normaliseCustomDomain(value: string | null | undefined): string | null {
  const host = value
    ?.trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "")
    .replace(/\.$/, "");
  return host ? host : null;
}

/**
 * Base URL for a specific tenant: https://<custom_domain> when the tenant has one,
 * else https://<subdomain>.<root>, e.g. https://creativeballet.opalswift.com.
 * Accepts the tenant row (preferred: pass both columns, see TENANT_URL_COLUMNS) or,
 * for older callers, just the subdomain. No trailing slash — callers append their path.
 */
export function tenantBaseUrl(tenant: TenantUrlInput | string | null | undefined): string {
  const input: TenantUrlInput =
    typeof tenant === "string" || tenant == null ? { subdomain: tenant } : tenant;
  const sub = input.subdomain?.trim().toLowerCase();
  if (!sub) {
    throw new Error("Cannot build a tenant URL without a subdomain.");
  }
  const root = appRootDomain();
  // localhost keeps its port and gains no subdomain — dev runs a single tenant
  // resolved via VITE_DEV_TENANT_SUBDOMAIN, not via the hostname. A custom domain
  // is ignored there too, so dev links never leave the dev machine.
  if (root.startsWith("localhost") || root.startsWith("127.0.0.1")) {
    return `http://${root}`;
  }
  const custom = normaliseCustomDomain(input.custom_domain);
  if (custom) return `https://${custom}`;
  return `https://${sub}.${root}`;
}

/**
 * The PLATFORM's own origin. Exactly one thing may use this: an OAuth
 * redirect_uri.
 *
 * It is NOT a pattern and cannot contain a wildcard. Two independent reasons:
 *
 *   1. It is concatenated with a path — `${APP_URL}/admin/...` — so
 *      "https://*.opalswift.com" yields a string that is not a URL.
 *   2. Google requires redirect URIs to match EXACTLY: scheme, host, port and
 *      path. Wildcards are not permitted, so a pattern could never be
 *      registered in the first place.
 *
 * Wildcards belong to the layers that MATCH rather than CONSTRUCT — the DNS
 * record and the Cloudflare Workers route (`*.opalswift.com/*` in
 * apps/web/wrangler.jsonc). Per-tenant addressing is tenantBaseUrl().
 *
 * If you are about to use this to build a link that a PARENT will click, you
 * want tenantBaseUrl(subdomain) instead — otherwise every tenant's families are
 * sent to whichever studio happens to be named in APP_URL.
 */
export function platformAppUrl(): string {
  const url = getEnv("APP_URL")?.trim();
  if (!url) {
    throw new Error("APP_URL is not configured on the server");
  }
  if (url.includes("*")) {
    throw new Error(
      "APP_URL must be a concrete origin, not a wildcard — it is concatenated " +
        "with a path, and OAuth redirect URIs must match exactly. For per-tenant " +
        "links use tenantBaseUrl(subdomain).",
    );
  }
  return url.replace(/\/$/, "");
}

/**
 * The tenant's own origins: its custom domain (when set) and <subdomain>.<root>. A studio
 * with a custom domain can be signed in on either, and a sign-in on one does not carry
 * to the other (each origin keeps its own session).
 */
export function tenantOrigins(tenant: TenantUrlInput): string[] {
  const origins = new Set<string>([tenantBaseUrl(tenant)]);
  const sub = tenant.subdomain?.trim().toLowerCase();
  const root = appRootDomain();
  if (sub && !root.startsWith("localhost") && !root.startsWith("127.0.0.1")) {
    origins.add(`https://${sub}.${root}`);
  }
  return [...origins];
}

/**
 * `origin` when it is one of the tenant's own origins (exact match, case-insensitive,
 * no path), else null. Never trust a browser-supplied origin for a redirect without this.
 */
export function tenantOwnOrigin(tenant: TenantUrlInput, origin: string | null | undefined): string | null {
  const clean = origin?.trim().toLowerCase().replace(/\/$/, "");
  if (!clean) return null;
  return tenantOrigins(tenant).find((o) => o.toLowerCase() === clean) ?? null;
}

/**
 * Where to send an admin back to after a trip away from the studio (Google or SmugMug
 * sign-in, a card page): the studio address they started on, when it is one of the
 * studio's own, else its default address. Sending them to the studio's OTHER address
 * signs them out, because each address keeps its own sign-in (Google Calendar, 26 Dec
 * 2026). Use this, not tenantBaseUrl, for every such return; a source guard checks it.
 */
export function tenantReturnUrl(tenant: TenantUrlInput, startOrigin: string | null | undefined): string {
  return tenantOwnOrigin(tenant, startOrigin) ?? tenantBaseUrl(tenant);
}

/** Columns a caller must select for tenantBaseUrl() to work. */
export const TENANT_URL_COLUMNS = "subdomain, custom_domain";

/**
 * Look the subdomain up by tenant id. For call sites that build a link before
 * they have the tenant row — cheaper than reordering their queries, and it
 * keeps the tenant-awareness impossible to forget.
 */
export async function tenantBaseUrlFor(
  // deno-lint-ignore no-explicit-any -- chained Postgrest builder; only awaited
  service: { from: (t: string) => any },
  tenantId: string,
): Promise<string> {
  const { data, error } = await service
    .from("tenants")
    .select(TENANT_URL_COLUMNS)
    .eq("id", tenantId)
    .single();
  if (error || !data?.subdomain) {
    throw new Error(`Cannot resolve subdomain for tenant ${tenantId} — cannot build its links.`);
  }
  return tenantBaseUrl({
    subdomain: data.subdomain as string,
    custom_domain: (data.custom_domain as string | null | undefined) ?? null,
  });
}

/** tenantReturnUrl, looking the tenant row up by id. */
export async function tenantReturnUrlFor(
  // deno-lint-ignore no-explicit-any -- chained Postgrest builder; only awaited
  service: { from: (t: string) => any },
  tenantId: string,
  startOrigin: string | null | undefined,
): Promise<string> {
  const { data, error } = await service
    .from("tenants")
    .select(TENANT_URL_COLUMNS)
    .eq("id", tenantId)
    .single();
  if (error || !data?.subdomain) {
    throw new Error(`Cannot resolve subdomain for tenant ${tenantId} — cannot build its links.`);
  }
  return tenantReturnUrl(
    { subdomain: data.subdomain as string, custom_domain: (data.custom_domain as string | null | undefined) ?? null },
    startOrigin,
  );
}

/** True when the sign-in page was OpalSwift's own app host (app.<root>), not a studio's. */
export function isPlatformAppPage(redirectTo: string | null | undefined, rootDomain: string): boolean {
  const root = rootDomain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!root || root.startsWith("localhost") || root.startsWith("127.0.0.1")) return false;
  try {
    const host = new URL(String(redirectTo ?? "").trim()).hostname.toLowerCase().replace(/\.$/, "");
    return host === `app.${root}`;
  } catch {
    return false;
  }
}
