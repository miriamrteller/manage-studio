/**
 * Slow opening (29 Dec 2026): the Worker held a studio's page back until the studio lookup had
 * answered (0.3 to 1.2 seconds), and then the app looked the same studio up again.
 *
 * The page must go out at once, bring the studio's details with it, and a built file that is gone
 * must never be answered with the page (browsers keep whatever /assets/ answers for a year).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../../worker/index';
import { splitPage } from '../../worker/page';
import { PAGE_STUDIO_ID } from '../lib/pageStudio';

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
const ROW = { id: 't-1', name: 'Studio </script><b>', tenant_subdomain: 'mystudio', language_default: 'he', logo_url: LOGO };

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
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a studio's page", () => {
  it('sends the part that starts the download before the lookup has answered', async () => {
    let answer: (r: Response) => void = () => undefined;
    lookup.mockReturnValue(new Promise<Response>((resolve) => { answer = resolve; }));
    const res = await open('https://mystudio.opalswift.com/login');
    const reader = res.body!.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    expect(first).toContain('src="/assets/index-a1.js"');
    expect(first).toContain('href="/assets/index-b2.css"');
    expect(first).not.toContain('</head>');

    answer(new Response(JSON.stringify([ROW])));
    let rest = '';
    for (let part = await reader.read(); !part.done; part = await reader.read()) rest += new TextDecoder().decode(part.value);
    expect(rest).toContain(LOGO);
    expect(rest).toContain('<div id="root"></div>');
    expect(rest).toContain(`id="${PAGE_STUDIO_ID}"`);
  });

  it('brings exactly the public details of this studio, which no name can break out of', async () => {
    const html = await (await open('https://mystudio.opalswift.com/admin')).text();
    const page = new DOMParser().parseFromString(html, 'text/html');
    expect(JSON.parse(page.getElementById(PAGE_STUDIO_ID)!.textContent!)).toEqual({ site: 'mystudio', row: ROW });
    expect(page.head.querySelector(`#${PAGE_STUDIO_ID}`)).not.toBeNull();
    expect(page.querySelector('b')).toBeNull();
    expect(page.title).toContain('Studio');
    expect([...page.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"]')].map((l) => l.getAttribute('href'))).toEqual([LOGO, LOGO, LOGO]);
    expect(page.querySelector('#root')).not.toBeNull();
  });

  it("uses the app's own name for a custom domain", async () => {
    const html = await (await open('https://app.mystudio.com/')).text();
    expect(html).toContain('"site":"host:app.mystudio.com"');
  });

  it('is looked up again for every visit, so a setting saved a minute ago is never undone', async () => {
    await (await open('https://mystudio.opalswift.com/')).text();
    lookup.mockResolvedValue(new Response(JSON.stringify([{ ...ROW, name: 'New name' }])));
    const html = await (await open('https://mystudio.opalswift.com/')).text();
    expect(html).toContain('"name":"New name"');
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
    const html = await (await open('https://mystudio.opalswift.com/login')).text();
    expect(html).not.toContain(PAGE_STUDIO_ID);
    expect(html).toContain('<title>OpalSwift</title>');
    expect(html).toContain('href="/favicon.ico"');
    expect(html).toContain('<div id="root"></div>');
  });

  it('remembers that an address has no studio', async () => {
    lookup.mockResolvedValue(new Response('[]'));
    await (await open('https://nobody.opalswift.com/')).text();
    await vi.waitFor(() => expect(remembered.size).toBe(1));
    await (await open('https://nobody.opalswift.com/')).text();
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
