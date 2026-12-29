/**
 * The app's one page (dist/index.html), sent for every address that is not a file.
 *
 * On a studio's address the page goes out in two parts, so nothing waits for the studio lookup:
 *   1. straight away: everything the browser needs to start downloading the app;
 *   2. when the lookup answers: the studio's icon and name for the tab, and the studio's details
 *      for the app to start from (src/lib/pageStudio.ts).
 * The app's own script only runs once the whole page is in, so it always finds the details.
 *
 * Plain web APIs, no Cloudflare ones: src/__tests__/app-page-worker.test.ts.
 */
import { pageStudioTag, type StudioConfigRow } from '../src/lib/pageStudio';
import { rewriteIconLinks, type StudioIcon } from './studioIcon';

export interface Assets {
  fetch(request: Request): Promise<Response>;
}

/** Where the build puts its files; every name there carries its content's hash. */
export const BUILT_FILES = '/assets/';

/**
 * A built file that doesn't exist (an older release's, asked for by a page left open). It used to
 * get the app's page with "200 OK". Files under /assets/ are now kept for a year (public/_headers),
 * so a wrong answer there must be a plain "not found" that nobody keeps.
 */
export function missingFile(): Response {
  return new Response('Not found', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

/**
 * The file at this address, else the app's page. The page keeps the headers public/_headers gives
 * this address (e.g. /embed/* may be framed, everything else may not).
 */
export async function servePage(request: Request, assets: Assets): Promise<Response> {
  const own = await assets.fetch(request);
  if (own.status !== 404) return own;
  const page = await assets.fetch(new Request(new URL('/', request.url), request));
  const headers = new Headers(own.headers);
  headers.delete('Content-Length');
  headers.delete('Content-Type');
  for (const name of ['Content-Type', 'ETag', 'Cache-Control']) {
    const value = page.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(page.body, { status: page.status, headers });
}

const ICON_OR_TITLE = /[ \t]*(?:<link\b[^>]*\brel\s*=\s*["'][^"']*\bicon\b[^"']*["'][^>]*>|<title>[\s\S]*?<\/title>)[ \t]*\n?/gi;

/** The page in three parts: what can go at once, the icon links and title, and the rest. */
export function splitPage(html: string): { start: string; icons: string; rest: string } | null {
  const headEnd = html.search(/<\/head>/i);
  if (headEnd < 0) return null;
  const icons: string[] = [];
  const start = html.slice(0, headEnd).replace(ICON_OR_TITLE, (tag) => {
    icons.push(tag.trim());
    return '';
  });
  return { start, icons: icons.join('\n    '), rest: html.slice(headEnd) };
}

export interface PageStudioAnswer {
  site: string;
  row: StudioConfigRow | null;
  icon: StudioIcon | null;
}

/** The studio's page. `answer` must not reject: null means "no answer", and the app looks it up itself. */
export function studioPage(html: string, headers: Headers, answer: Promise<PageStudioAnswer | null>): Response {
  const out = new Headers(headers);
  out.delete('Content-Length');
  out.delete('ETag');
  // Always fetched again: it holds this visit's own studio details.
  out.set('Cache-Control', 'private, no-cache');

  const parts = splitPage(html);
  if (!parts) return new Response(html, { headers: out });

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(encoder.encode(parts.start));
      const found = await answer;
      const icons = found?.icon?.iconUrl ? rewriteIconLinks(parts.icons, found.icon.iconUrl, found.icon.name) : parts.icons;
      const studio = found?.row ? pageStudioTag(found.site, found.row) : '';
      controller.enqueue(encoder.encode(`${icons}\n    ${studio}\n  ${parts.rest}`));
      controller.close();
    },
  });
  return new Response(body, { headers: out });
}
