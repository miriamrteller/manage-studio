/**
 * The `opalswift-app` Worker: serves the built app (static assets). Built files go straight to the
 * visitor without it; it runs for pages, the two icon addresses and files that don't exist.
 *
 * On a studio's own host it puts the studio's icon, name and public details into the page, without
 * holding the page back for them (worker/page.ts), and answers /favicon.ico and
 * /apple-touch-icon.png with the studio's logo (worker/studioIcon.ts).
 *
 * If anything about the studio lookup fails (missing settings, timeout, no logo) the visitor gets
 * the plain page with the OpalSwift icons, and the app looks the studio up itself.
 */
import { apexRedirectUrl } from './apexRedirect';
import { BUILT_FILES, missingFile, servePage, studioPage, type Assets, type PageStudioAnswer } from './page';
import {
  fetchStudio,
  iconProxyResponse,
  lookupForHost,
  siteKeyFor,
  studioIconFrom,
  type HostLookup,
  type IconEnv,
  type StudioIcon,
} from './studioIcon';

interface Env extends IconEnv {
  ASSETS: Assets;
}

interface Ctx {
  waitUntil(promise: Promise<unknown>): void;
}

/** A changed logo shows at the icon addresses within this many seconds (the app also swaps it by script). */
const CACHE_SECONDS = 300;

const iconCache = () => (caches as unknown as { default: Cache }).default;
const iconCacheKey = (hostname: string) => new Request(`https://studio-icon-cache.invalid/${encodeURIComponent(hostname)}`);

/** The remembered icon; null = known to have no studio; undefined = not remembered. */
async function rememberedIcon(hostname: string): Promise<StudioIcon | null | undefined> {
  const hit = await iconCache().match(iconCacheKey(hostname));
  return hit ? ((await hit.json()) as StudioIcon | null) : undefined;
}

function rememberIcon(hostname: string, icon: StudioIcon | null, ctx: Ctx): void {
  ctx.waitUntil(
    iconCache().put(
      iconCacheKey(hostname),
      new Response(JSON.stringify(icon), { headers: { 'Cache-Control': `max-age=${CACHE_SECONDS}` } }),
    ),
  );
}

/**
 * The studio for this visit, looked up now: the app starts from it as if it had asked itself, so it
 * is never a remembered copy (a just-saved setting would look undone). Only "no studio at this
 * address" is remembered. Never rejects.
 */
async function studioNow(lookup: HostLookup, hostname: string, env: Env, ctx: Ctx): Promise<PageStudioAnswer | null> {
  try {
    if ((await rememberedIcon(hostname)) === null) return null;
    const row = await fetchStudio(lookup, env);
    const icon = studioIconFrom(row, env.SUPABASE_URL);
    rememberIcon(hostname, icon, ctx);
    return { site: siteKeyFor(lookup), row, icon };
  } catch (err) {
    console.warn('studio lookup: sending the plain page:', err instanceof Error ? err.message : err);
    return null;
  }
}

async function studioIconResponse(lookup: HostLookup, hostname: string, env: Env, ctx: Ctx): Promise<Response | null> {
  try {
    let icon = await rememberedIcon(hostname);
    if (icon === undefined) {
      icon = studioIconFrom(await fetchStudio(lookup, env), env.SUPABASE_URL);
      rememberIcon(hostname, icon, ctx);
    }
    if (!icon?.iconUrl) return null;
    // No redirects: a logo that moves elsewhere is not served from the studio's address.
    return iconProxyResponse(await fetch(icon.iconUrl, { redirect: 'manual' }), CACHE_SECONDS);
  } catch (err) {
    console.warn('studio icon: falling back to the default icons:', err instanceof Error ? err.message : err);
    return null;
  }
}

/** The same request without "only if it changed": the studio's page is put together for each visit. */
function unconditional(request: Request): Request {
  const headers = new Headers(request.headers);
  headers.delete('If-None-Match');
  headers.delete('If-Modified-Since');
  return new Request(request, { headers });
}

export default {
  async fetch(request: Request, env: Env, ctx: Ctx): Promise<Response> {
    // www.opalswift.com and the other reserved names are not studios: send them to the website.
    const apex = apexRedirectUrl(request.url, env.APP_ROOT_DOMAIN);
    if (apex) return Response.redirect(apex, request.method === 'GET' || request.method === 'HEAD' ? 301 : 308);

    const url = new URL(request.url);
    // Built files that exist never get here (wrangler.jsonc), so this one doesn't.
    if (url.pathname.startsWith(BUILT_FILES)) return missingFile();
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
    }

    const lookup = lookupForHost(url.hostname, env.APP_ROOT_DOMAIN);
    if (url.pathname === '/favicon.ico' || url.pathname === '/apple-touch-icon.png') {
      return (lookup && (await studioIconResponse(lookup, url.hostname, env, ctx))) ?? servePage(request, env.ASSETS);
    }

    const wantsHtml = (request.headers.get('accept') ?? '').includes('text/html');
    if (!lookup || !wantsHtml || request.method === 'HEAD') return servePage(request, env.ASSETS);

    // Both at once; the page doesn't wait for the lookup.
    const studio = studioNow(lookup, url.hostname, env, ctx);
    ctx.waitUntil(studio);
    const page = await servePage(unconditional(request), env.ASSETS);
    if (page.status !== 200 || !(page.headers.get('Content-Type') ?? '').includes('text/html')) return page;
    return studioPage(await page.text(), page.headers, studio);
  },
};
