/**
 * Slow opening (29 Dec 2026): the Worker held a studio's page back until the studio lookup had
 * answered (0.3 to 1.2 seconds), and then the app looked the same studio up again. The first fix sent
 * the start of the page at once but still held its end back, and the app only runs once the whole
 * page is in, so a studio's page on a computer got slower.
 *
 * The page must go out whole at once and ask for the studio's details itself, and a built file that
 * is gone must never be answered with the page (browsers keep whatever /assets/ answers for a year).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../../worker/index';
import { splitPage } from '../../worker/page';

const INDEX = `<!doctype html>
<html lang="en" dir="ltr">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" href="/favicon.ico" sizes="48x48 32x32 16x16" />
    <link rel="icon" type="image/png" sizes="64x64" href="/favicon-64.png" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <title>OpalSwift</title>
    <script type="module" crossorigin src="/assets/index-a1.js"></script>
    <link rel="stylesheet" crossorigin href="/assets/index-b2.css">
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;

const SB = 'https://p.supabase.co';
const LOGO = `${SB}/storage/v1/object/public/tenant-assets/t1/logo.png`;
const ROW = { id: 't-1', name: 'Studio </title><b>', tenant_subdomain: 'mystudio', language_default: 'he', logo_url: LOGO };

/** Like Cloudflare's: a file, or 404, each with the headers public/_headers gives that address. */
const assets = {
  fetch: vi.fn(async (request: Request) => {
    const { pathname } = new URL(request.url);
    const headers = new Headers({ 'X-Content-Type-Options': 'nosniff' });
    if (pathname.startsWith('/embed/')) headers.set('Content-Security-Policy', 'frame-ancestors https:');
    else headers.set('X-Frame-Options', 'DENY');
    if (pathname === '/favicon.ico') return new Response('ico', { headers: { 'Content-Type': 'image/x-icon' } });
    if (pathname !== '/') return new Response(null, { status: 404, headers });
    headers.set('Content-Type', 'text/html; charset=utf-8');
    headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
    headers.set('ETag', '"v1"');
    if (request.headers.get('If-None-Match') === '"v1"') return new Response(null, { status: 304, headers });
    return new Response(INDEX, { headers });
  }),
};

const env = { ASSETS: assets, SUPABASE_URL: SB, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x', APP_ROOT_DOMAIN: 'opalswift.com' };
const ctx = { waitUntil: (p: Promise<unknown>) => void p.catch(() => undefined) };
const open = (url: string, headers: Record<string, string> = { accept: 'text/html' }, method = 'GET') =>
  worker.fetch(new Request(url, { headers, method }), env, ctx);

let remembered: Map<string, string>;
let lookup: ReturnType<typeof vi.fn>;

beforeEach(() => {
  remembered = new Map();
  vi.stubGlobal('caches', {
    default: {
      match: async (key: Request) => (remembered.has(key.url) ? new Response(remembered.get(key.url)) : undefined),
      put: async (key: Request, value: Response) => void remembered.set(key.url, await value.text()),
    },
  });
  lookup = vi.fn(async () => new Response(JSON.stringify([ROW]), { headers: { 'Content-Type': 'application/json' } }));
  vi.stubGlobal('fetch', lookup);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const visit = async (url: string) => (await open(url)).text();
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const icons = (page: Document) =>
  [...page.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"]')].map((l) => l.getAttribute('href'));

/** Runs the page's own question and says what it asked the database. */
function question(html: string): { site: string; url: URL; init: RequestInit } {
  const code = /<script>(\(function\(s\)\{if\(!window\.fetch\)[\s\S]*?)<\/script>/.exec(html)![1];
  const asked = vi.fn(async () => new Response('[]'));
  const page = { fetch: asked } as unknown as Window & { __studio: { site: string } };
  new Function('window', 'fetch', code)(page, asked);
  const [url, init] = asked.mock.calls[0] as unknown as [string, RequestInit];
  return { site: page.__studio.site, url: new URL(url), init };
}

describe("a studio's page", () => {
  it('goes out whole without waiting for any lookup, once the icon is known', async () => {
    await visit('https://mystudio.opalswift.com/');
    lookup.mockReturnValue(new Promise<Response>(() => undefined)); // never answers
    vi.useFakeTimers({ now: Date.now() + 3_600_000, toFake: ['Date'] }); // an hour later: time to look again
    const page = parse(await visit('https://mystudio.opalswift.com/login'));
    vi.useRealTimers();
    expect(lookup).toHaveBeenCalledTimes(2); // looked up again, behind the page
    expect(page.querySelector('#root')).not.toBeNull();
    expect(icons(page)).toEqual([LOGO, LOGO, LOGO]);
  });

  it('on the very first visit sends what starts the download before the lookup has answered', async () => {
    let answer: (r: Response) => void = () => undefined;
    lookup.mockReturnValue(new Promise<Response>((resolve) => { answer = resolve; }));
    const res = await open('https://mystudio.opalswift.com/login');
    const reader = res.body!.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    expect(first).toContain('src="/assets/index-a1.js"');
    expect(first).toContain('href="/assets/index-b2.css"');
    expect(first).toContain('window.__studio');
    expect(first).not.toContain('</head>');

    answer(new Response(JSON.stringify([ROW])));
    let rest = '';
    for (let part = await reader.read(); !part.done; part = await reader.read()) rest += new TextDecoder().decode(part.value);
    expect(rest).toContain(LOGO);
    expect(rest).toContain('<div id="root"></div>');
  });

  it('asks for the studio before anything else in the page, with the public lookup and nothing more', async () => {
    const html = await visit('https://mystudio.opalswift.com/admin');
    expect(html.indexOf('window.__studio')).toBeLessThan(html.indexOf('/assets/'));
    const { site, url, init } = question(html);
    expect(site).toBe('mystudio');
    expect(url.origin + url.pathname).toBe(`${SB}/rest/v1/rpc/get_tenant_config_by_subdomain`);
    expect(Object.fromEntries(url.searchParams)).toEqual({ p_subdomain: 'mystudio', apikey: 'sb_publishable_x' });
    // No headers and no POST: the browser would have to ask permission first, one more trip.
    expect(init).toEqual({ cache: 'no-store', credentials: 'omit' });
  });

  it("uses the app's own name for a custom domain", async () => {
    const { site, url } = question(await visit('https://app.mystudio.com/'));
    expect(site).toBe('host:app.mystudio.com');
    expect(url.pathname).toMatch(/get_tenant_config_by_host$/);
    expect(url.searchParams.get('p_host')).toBe('app.mystudio.com');
  });

  it("shows the studio's icon and name in the tab, which no name can break out of", async () => {
    for (const time of ['first', 'later']) {
      const page = parse(await visit('https://mystudio.opalswift.com/'));
      expect(page.title, time).toContain('Studio');
      expect(page.querySelector('b'), time).toBeNull();
      expect(icons(page), time).toEqual([LOGO, LOGO, LOGO]);
    }
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it('shows a changed name from the visit after it was looked up again', async () => {
    await visit('https://mystudio.opalswift.com/');
    lookup.mockResolvedValue(new Response(JSON.stringify([{ ...ROW, name: 'New name' }])));
    vi.useFakeTimers({ now: Date.now() + 301_000, toFake: ['Date'] });
    await visit('https://mystudio.opalswift.com/');
    await vi.waitFor(() => expect([...remembered.values()].join()).toContain('New name'));
    expect(parse(await visit('https://mystudio.opalswift.com/')).title).toContain('New name');
    vi.useRealTimers();
  });

  it('is never kept by the browser, and never answered "not changed"', async () => {
    const res = await open('https://mystudio.opalswift.com/', { accept: 'text/html', 'If-None-Match': '"v1"' });
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('private, no-cache');
    expect(res.headers.get('ETag')).toBeNull();
  });

  it.each([
    ['fails', () => Promise.reject(new Error('timeout'))],
    ['is refused', async () => new Response('no', { status: 500 })],
    ['finds no studio', async () => new Response('[]')],
  ])('is the plain page when the lookup %s', async (_name, reply) => {
    lookup.mockImplementation(reply);
    const html = await visit('https://mystudio.opalswift.com/login');
    expect(html).toContain('window.__studio'); // the app still finds out as soon as it can
    expect(html).toContain('<title>OpalSwift</title>');
    expect(html).toContain('href="/favicon.ico"');
    expect(html).toContain('<div id="root"></div>');
  });

  it('remembers that an address has no studio, without telling the app so', async () => {
    lookup.mockResolvedValue(new Response('[]'));
    await (await open('https://nobody.opalswift.com/')).text();
    await vi.waitFor(() => expect(remembered.size).toBe(1));
    expect(question(await visit('https://nobody.opalswift.com/')).site).toBe('nobody');
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it('keeps the framing rules of its address', async () => {
    const login = await open('https://mystudio.opalswift.com/login');
    expect(login.headers.get('X-Frame-Options')).toBe('DENY');
    const embed = await open('https://mystudio.opalswift.com/embed/inquire');
    expect(embed.headers.get('X-Frame-Options')).toBeNull();
    expect(embed.headers.get('Content-Security-Policy')).toContain('frame-ancestors');
    expect(embed.headers.get('Content-Type')).toContain('text/html');
  });
});

describe('everything else', () => {
  it("answers a built file that is gone with a plain 404 that nobody keeps, not the app's page", async () => {
    for (const host of ['app.opalswift.com', 'mystudio.opalswift.com']) {
      const res = await open(`https://${host}/assets/index-old.js`, { accept: '*/*' });
      expect(res.status).toBe(404);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(await res.text()).not.toContain('<html');
    }
  });

  it("sends OpalSwift's own page as it is, with no lookup, and lets the browser check it", async () => {
    const res = await open('https://app.opalswift.com/login');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(INDEX);
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
    expect(res.headers.get('ETag')).toBe('"v1"');
    expect((await open('https://app.opalswift.com/', { accept: 'text/html', 'If-None-Match': '"v1"' })).status).toBe(304);
    expect(lookup).not.toHaveBeenCalled();
  });

  it('sends www and the other reserved names to the website', async () => {
    const res = await open('https://www.opalswift.com/pricing');
    expect(res.status).toBe(301);
    expect(res.headers.get('Location')).toBe('https://opalswift.com/pricing');
  });

  it("answers the icon addresses with the studio's logo, or OpalSwift's own", async () => {
    lookup.mockImplementation(async (url: string) =>
      String(url).includes('/rpc/') ? new Response(JSON.stringify([ROW])) : new Response('png', { headers: { 'Content-Type': 'image/png' } }));
    expect((await open('https://mystudio.opalswift.com/favicon.ico', { accept: 'image/*' })).headers.get('Content-Type')).toBe('image/png');
    expect((await open('https://app.opalswift.com/favicon.ico', { accept: 'image/*' })).headers.get('Content-Type')).toBe('image/x-icon');
  });
});

describe('splitPage', () => {
  it('moves only the icon links and the title, and loses nothing', () => {
    const parts = splitPage(INDEX)!;
    expect(parts.start).not.toMatch(/rel="(icon|apple-touch-icon)"|<title>/);
    expect(parts.start).toContain('<link rel="stylesheet"');
    expect(parts.icons.match(/<link/g)).toHaveLength(3);
    expect(parts.icons).toContain('<title>OpalSwift</title>');
    expect(parts.rest.startsWith('</head>')).toBe(true);
    expect(splitPage('<p>no head</p>')).toBeNull();
  });
});

describe('without its settings', () => {
  it('the Worker sends the plain page and asks nothing', async () => {
    const res = await worker.fetch(new Request('https://mystudio.opalswift.com/', { headers: { accept: 'text/html' } }), { ...env, SUPABASE_URL: undefined }, ctx);
    expect(await res.text()).toBe(INDEX);
    expect(lookup).not.toHaveBeenCalled();
  });
});
