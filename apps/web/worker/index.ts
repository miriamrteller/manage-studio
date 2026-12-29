/**
 * The `opalswift-app` Worker: serves the built app (static assets). Built files go straight to the
 * visitor without it; it runs for pages, the two icon addresses and files that don't exist.
 *
 * On a studio's own host the page carries the studio's icon and name, and asks for the studio's
 * details itself (worker/page.ts, src/lib/pageStudio.ts). It also answers /favicon.ico and
 * /apple-touch-icon.png with the studio's logo (worker/studioIcon.ts).
 *
 * If anything about the studio lookup fails (missing settings, timeout, no logo) the visitor gets
 * the plain page with the OpalSwift icons, and the app looks the studio up itself.
 */
import { pageStudioScript } from '../src/lib/pageStudio';
import { apexRedirectUrl } from './apexRedirect';
import { BUILT_FILES, missingFile, servePage, studioPage, type Assets } from './page';
import {
  fetchStudioIcon,
  iconProxyResponse,
  lookupForHost,
  siteKeyFor,
  studioLookupUrl,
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

/** A remembered icon is looked up again after this many seconds. */
const FRESH_SECONDS = 300;
/** An older one is still sent with the page (nobody waits) while it is looked up again behind it. */
const KEEP_SECONDS = 7 * 24 * 60 * 60;

interface Remembered {
  /** Null: there is no studio at this address. */
  icon: StudioIcon | null;
  at: number;
}

const iconCache = () => (caches as unknown as { default: Cache }).default;
const iconCacheKey = (hostname: string) => new Request(`https://studio-icon-cache.invalid/2/${encodeURIComponent(hostname)}`);

async function remembered(hostname: string): Promise<(Remembered & { fresh: boolean }) | null> {
  try {
    const hit = await iconCache().match(iconCacheKey(hostname));
    if (!hit) return null;
    const known = (await hit.json()) as Remembered;
    return { ...known, fresh: Date.now() - known.at < FRESH_SECONDS * 1000 };
  } catch {
    return null;
  }
}

/** Looks the studio's icon up now and remembers it. */
async function lookUpIcon(lookup: HostLookup, hostname: string, env: Env, ctx: Ctx): Promise<StudioIcon | null> {
  const icon = await fetchStudioIcon(lookup, env);
  const known: Remembered = { icon, at: Date.now() };
  ctx.waitUntil(
    iconCache().put(
      iconCacheKey(hostname),
      new Response(JSON.stringify(known), { headers: { 'Cache-Control': `max-age=${KEEP_SECONDS}` } }),
    ),
  );
  return icon;
}

/** The studio's icon for the page: at once when remembered, else the lookup under way. Never rejects. */
async function pageIcon(
  lookup: HostLookup,
  hostname: string,
  env: Env,
  ctx: Ctx,
): Promise<{ icon: StudioIcon | null | Promise<StudioIcon | null> }> {
  const known = await remembered(hostname);
  if (known?.fresh) return { icon: known.icon };
  const asked = lookUpIcon(lookup, hostname, env, ctx).catch((err: unknown) => {
    console.warn('studio lookup: sending the plain page:', err instanceof Error ? err.message : err);
    return null;
  });
  ctx.waitUntil(asked);
  return { icon: known ? known.icon : asked };
}

async function studioIconResponse(lookup: HostLookup, hostname: string, env: Env, ctx: Ctx): Promise<Response | null> {
  try {
    const known = await remembered(hostname);
    const icon = known?.fresh ? known.icon : await lookUpIcon(lookup, hostname, env, ctx);
    if (!icon?.iconUrl) return null;
    // No redirects: a logo that moves elsewhere is not served from the studio's address.
    return iconProxyResponse(await fetch(icon.iconUrl, { redirect: 'manual' }), FRESH_SECONDS);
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

    const lookupUrl = studioLookupUrl(lookup, env);
    if (!lookupUrl) return servePage(request, env.ASSETS);

    const [page, { icon }] = await Promise.all([
      servePage(unconditional(request), env.ASSETS),
      pageIcon(lookup, url.hostname, env, ctx),
    ]);
    if (page.status !== 200 || !(page.headers.get('Content-Type') ?? '').includes('text/html')) return page;
    return studioPage(await page.text(), page.headers, pageStudioScript(siteKeyFor(lookup), lookupUrl), icon);
  },
};
