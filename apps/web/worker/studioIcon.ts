/**
 * The studio's own icon in the HTML the browser first receives.
 *
 * The app swaps the tab icon with JavaScript after it loads (src/components/StudioFavicon.tsx).
 * Safari and iOS (and bookmark / home-screen icons) read the static <link rel="icon"> and
 * /favicon.ico instead, so on a studio's own address they showed the OpalSwift icon.
 * The Worker (worker/index.ts) uses these helpers to put the studio's logo into the page
 * itself and to answer /favicon.ico and /apple-touch-icon.png with it.
 *
 * Pure functions, no Cloudflare APIs, so they are unit-tested: src/__tests__/studio-icon-worker.test.ts.
 */
import { studioFaviconUrl, studioTabTitle } from '../src/lib/studioFavicon';
import { parseLogoTone } from '../src/lib/theme/logoTone';
import { RESERVED_SUBDOMAINS } from '../src/lib/reservedSubdomains';
import type { StudioConfigRow } from '../src/lib/pageStudio';

export interface IconEnv {
  /** Public project URL (the same value the browser bundle uses). */
  SUPABASE_URL?: string;
  /** Public publishable key (the same value the browser bundle uses). */
  SUPABASE_PUBLISHABLE_KEY?: string;
  /** e.g. opalswift.com: hosts under it are studio subdomains. */
  APP_ROOT_DOMAIN?: string;
}

export type HostLookup = { kind: 'subdomain'; subdomain: string } | { kind: 'host'; host: string };

/** The app's own list (src/lib/resolveTenantSubdomain.ts): these names never identify a studio. */
const RESERVED = RESERVED_SUBDOMAINS;

/** How to find the studio for this host, or null when the host is not a studio's (OpalSwift's own). */
export function lookupForHost(hostname: string, rootDomain: string | undefined): HostLookup | null {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  const root = (rootDomain ?? '').toLowerCase().replace(/^\./, '');
  if (!host || !root || host === root) return null;
  if (host.endsWith(`.${root}`)) {
    const sub = host.slice(0, -(root.length + 1));
    if (!sub || sub.includes('.') || RESERVED.has(sub)) return null;
    return { kind: 'subdomain', subdomain: sub };
  }
  if (host === 'localhost' || host.endsWith('.localhost') || /^[\d.:]+$/.test(host)) return null;
  return { kind: 'host', host };
}

export interface StudioIcon {
  iconUrl: string | null;
  name: string | null;
}

/** How the app names this site (its cache key in useTenant): the subdomain, or `host:<custom domain>`. */
export const siteKeyFor = (lookup: HostLookup): string =>
  lookup.kind === 'host' ? `host:${lookup.host}` : lookup.subdomain;

/** The public studio lookup as one plain address, for the page's own script (src/lib/pageStudio.ts). */
export function studioLookupUrl(lookup: HostLookup, env: IconEnv): string | null {
  const base = env.SUPABASE_URL?.replace(/\/+$/, '');
  const key = env.SUPABASE_PUBLISHABLE_KEY;
  if (!base || !key) return null;
  const [rpc, param, value] =
    lookup.kind === 'host'
      ? ['get_tenant_config_by_host', 'p_host', lookup.host]
      : ['get_tenant_config_by_subdomain', 'p_subdomain', lookup.subdomain];
  return `${base}/rest/v1/rpc/${rpc}?${param}=${encodeURIComponent(value)}&apikey=${encodeURIComponent(key)}`;
}

/** The studio's row from the public tenant-config lookup; null when there is no such studio. */
export async function fetchStudio(
  lookup: HostLookup,
  env: IconEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<StudioConfigRow | null> {
  const base = env.SUPABASE_URL?.replace(/\/+$/, '');
  const key = env.SUPABASE_PUBLISHABLE_KEY;
  if (!base || !key) return null;
  const rpc = lookup.kind === 'host' ? 'get_tenant_config_by_host' : 'get_tenant_config_by_subdomain';
  const body = lookup.kind === 'host' ? { p_host: lookup.host } : { p_subdomain: lookup.subdomain };
  const res = await fetchImpl(`${base}/rest/v1/rpc/${rpc}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(1500),
  });
  if (!res.ok) throw new Error(`tenant lookup ${res.status}`);
  const rows = (await res.json()) as StudioConfigRow[] | null;
  return Array.isArray(rows) ? (rows[0] ?? null) : null;
}

/** The icon and tab name from a studio's row; null when there is no studio. */
export function studioIconFrom(row: StudioConfigRow | null, supabaseUrl: string | undefined): StudioIcon | null {
  if (!row) return null;
  const url = studioFaviconUrl({
    logo_url: typeof row.logo_url === 'string' ? row.logo_url : null,
    logo_dark_url: typeof row.logo_dark_url === 'string' ? row.logo_dark_url : null,
    logo_tone: parseLogoTone(row.logo_tone),
    logo_dark_tone: parseLogoTone(row.logo_dark_tone),
  });
  return { iconUrl: tenantAssetUrl(url, supabaseUrl), name: typeof row.name === 'string' ? row.name : null };
}

/** The studio's icon for this host from the public tenant-config lookup; null when none. */
export async function fetchStudioIcon(
  lookup: HostLookup,
  env: IconEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<StudioIcon | null> {
  return studioIconFrom(await fetchStudio(lookup, env, fetchImpl), env.SUPABASE_URL);
}

/** Where studio logos live: the public tenant-assets bucket of our own project. */
export const TENANT_ASSET_PATH = '/storage/v1/object/public/tenant-assets/';

/**
 * Only a logo stored in our own tenant-assets bucket may be used as the studio icon, in the page and
 * for /favicon.ico. A logo address pointing anywhere else (an admin edit, a bad import) is ignored, so
 * the studio's own origin can never be made to serve someone else's content.
 */
export function tenantAssetUrl(value: string | null | undefined, supabaseUrl: string | undefined): string | null {
  if (!value || !supabaseUrl) return null;
  try {
    const u = new URL(value);
    const own = new URL(supabaseUrl);
    if (u.protocol !== 'https:' || own.protocol !== 'https:' || u.origin !== own.origin) return null;
    if (!u.pathname.startsWith(TENANT_ASSET_PATH) || u.pathname.includes('..')) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** Image types a browser tab or home screen can use. SVG is left out on purpose: it can carry script. */
const ICON_TYPES = /^image\/(png|jpeg|webp|gif|x-icon|vnd\.microsoft\.icon)\s*(;|$)/i;

export const isIconContentType = (value: string | null | undefined): boolean => ICON_TYPES.test((value ?? '').trim());

/**
 * The response for /favicon.ico and /apple-touch-icon.png: the logo's bytes, but only when the file
 * really is a plain image. Anything else returns null and the caller falls back to the default icons.
 * Locked down so even a wrong file could not run as a page: nosniff and an empty content policy.
 */
export function iconProxyResponse(image: Response, cacheSeconds: number): Response | null {
  const type = image.headers.get('Content-Type');
  if (!image.ok || !isIconContentType(type)) return null;
  return new Response(image.body, {
    headers: {
      'Content-Type': type as string,
      'Cache-Control': `public, max-age=${cacheSeconds}`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
    },
  });
}

const escapeAttr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const escapeText = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function attrValue(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return m ? (m[1] ?? m[2] ?? '') : null;
}

const dropAttr = (tag: string, name: string) =>
  tag.replace(new RegExp(`\\s${name}\\s*=\\s*(?:"[^"]*"|'[^']*')`, 'i'), '');

/**
 * Points the page's icon links (favicon and apple-touch-icon) at `iconUrl` and, when given, sets the
 * tab title to the studio's name. Other markup is left exactly as it was.
 */
export function rewriteIconLinks(html: string, iconUrl: string, studioName?: string | null): string {
  const out = html.replace(/<link\b[^>]*>/gi, (tag) => {
    const rel = (attrValue(tag, 'rel') ?? '').toLowerCase().split(/\s+/);
    if (!rel.includes('icon') && !rel.includes('apple-touch-icon')) return tag;
    let next = dropAttr(dropAttr(tag, 'type'), 'sizes');
    next = next.replace(/(\shref\s*=\s*)(?:"[^"]*"|'[^']*')/i, (_m, pre: string) => `${pre}"${escapeAttr(iconUrl)}"`);
    return next;
  });
  const title = studioTabTitle({ name: studioName });
  return studioName?.trim()
    ? out.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapeText(title)}</title>`)
    : out;
}
