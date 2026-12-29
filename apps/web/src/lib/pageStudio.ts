/**
 * The studio's details, asked for by the page itself.
 *
 * On a studio's address the app needs to know which studio it is before it can show much, and it
 * used to ask only once its own files had loaded. The Worker (worker/index.ts) knows the address,
 * so it puts a one-line script at the top of the page that asks straight away, while the files are
 * still downloading. The app (useTenant, and the first language in i18n) takes that answer.
 *
 * It is the same public lookup, get_tenant_config_by_*, that any visitor may make. If the script is
 * missing (no Worker) or the lookup fails or takes too long, the app asks for itself, as before.
 *
 * Why the browser asks and not the Worker (29 Dec 2026): the Worker's own lookup took more than
 * twice as long, and the app cannot start before the end of a page that waits for something.
 *
 * No browser objects at import time and no imports: the Worker uses this file too.
 */

/** One row of get_tenant_config_by_subdomain / _by_host, as the database returns it. */
export type StudioConfigRow = Record<string, any>;

export interface PageStudio {
  /** Which site this is for: the subdomain, or `host:<custom domain>` (the app's own cache key). */
  site: string;
  /** The database's answer; null when it did not come. Never rejects. */
  asked: Promise<StudioConfigRow[] | null>;
  /** The same answer once it is in. */
  rows?: StudioConfigRow[] | null;
}

/** The answer is from this page's own opening; anything read later asks the database again. */
export const PAGE_STUDIO_FRESH_MS = 60_000;
/** After this long without an answer the app asks for itself. */
export const PAGE_STUDIO_WAIT_MS = 4_000;

/** For a value inside an inline script: no value can close the script or start a new line. */
const inScript = (value: string) =>
  JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/**
 * The script. A plain GET with the public key in the address, so the browser needs no permission
 * request first (that would be one more trip there and back). Old JavaScript on purpose.
 */
export function pageStudioScript(site: string, lookupUrl: string): string {
  return `<script>(function(s){if(!window.fetch)return;window.__studio=s;s.asked=fetch(${inScript(lookupUrl)},{cache:"no-store",credentials:"omit"}).then(function(r){return r.ok?r.json():null}).then(function(a){return s.rows=Array.isArray(a)?a:null},function(){return s.rows=null})})({site:${inScript(site)}})</script>`;
}

function fromPage(): PageStudio | null {
  if (typeof window === 'undefined') return null;
  const sent = (window as Window & { __studio?: Partial<PageStudio> }).__studio;
  return sent && typeof sent.site === 'string' && sent.asked ? (sent as PageStudio) : null;
}

const usable = (rows: StudioConfigRow[] | null | undefined): StudioConfigRow[] | null =>
  rows && (rows.length === 0 || typeof rows[0]?.id === 'string') ? rows : null;

const taken = new WeakSet<PageStudio>();

/** The page's question about `site`, while the page has only just opened. Its answer is used once. */
function takeQuestion(site: string | null): PageStudio | null {
  const sent = fromPage();
  if (!site || !sent || sent.site !== site || taken.has(sent)) return null;
  return performance.now() > PAGE_STUDIO_FRESH_MS ? null : sent;
}

/** The answer when it is already in: the studio's row, else null. */
export function studioFromPage(site: string | null): StudioConfigRow | null {
  const sent = takeQuestion(site);
  const row = usable(sent?.rows)?.[0] ?? null;
  if (sent && row) taken.add(sent);
  return row;
}

/**
 * The page's answer, waiting for it if it is still on its way. Empty: there is no studio here.
 * Null: the page did not ask, or got no answer, so ask the database.
 */
export async function studioRowsFromPage(site: string | null): Promise<StudioConfigRow[] | null> {
  const sent = takeQuestion(site);
  if (!sent) return null;
  taken.add(sent);
  return usable(await answerWithin(sent, PAGE_STUDIO_WAIT_MS));
}

function answerWithin(sent: PageStudio, ms: number): Promise<StudioConfigRow[] | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    void sent.asked.then((rows) => {
      clearTimeout(timer);
      resolve(rows);
    });
  });
}

/** The language the studio of this page works in (as stored), for a visitor who has not chosen one. */
export function studioLanguageFromPage(): string | null {
  const language: unknown = fromPage()?.rows?.[0]?.language_default;
  return typeof language === 'string' ? language : null;
}

/** Null when there is nothing to wait for; else resolves once the studio's language is known (or not to be had). */
export function studioLanguageOnItsWay(): Promise<unknown> | null {
  const sent = fromPage();
  return sent && sent.rows === undefined ? answerWithin(sent, PAGE_STUDIO_WAIT_MS) : null;
}
