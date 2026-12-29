/**
 * The studio's details, sent inside the page itself.
 *
 * Opening a studio's page used to look the studio up twice, one after the other: the Worker did it
 * for the tab icon while holding the page back, then the app did it again once its files had loaded,
 * with nothing on screen until the second answer. Now the Worker's one lookup, made for this very
 * visit, travels with the page (worker/index.ts) and the app starts from it (useTenant).
 *
 * It holds exactly what the public lookup get_tenant_config_by_* gives any visitor, nothing more.
 * If it is missing (no Worker, a slow or failed lookup) the app asks the database, as before.
 *
 * No browser objects at import time and no imports: the Worker uses this file too.
 */
export const PAGE_STUDIO_ID = 'opalswift-studio';

/** One row of get_tenant_config_by_subdomain / _by_host, as the database returns it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type StudioConfigRow = Record<string, any>;

interface PageStudio {
  /** Which site this is for: the subdomain, or `host:<custom domain>` (the app's own cache key). */
  site: string;
  row: StudioConfigRow;
}

/** The details are from this page's own opening; anything read later asks the database again. */
export const PAGE_STUDIO_FRESH_MS = 60_000;

/** The tag the Worker puts in the page. `<` is escaped, so no value can close the tag early. */
export function pageStudioTag(site: string, row: StudioConfigRow): string {
  const json = JSON.stringify({ site, row } satisfies PageStudio)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  return `<script type="application/json" id="${PAGE_STUDIO_ID}">${json}</script>`;
}

/**
 * Back, forward and "reopen closed tab" may show the browser's saved copy of the page, with the
 * details as they were then, so those visits don't use them.
 */
function pageMayBeOld(): boolean {
  const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
  return nav?.type === 'back_forward';
}

function readTag(): PageStudio | null {
  if (typeof document === 'undefined') return null;
  const text = document.getElementById(PAGE_STUDIO_ID)?.textContent;
  if (!text) return null;
  try {
    const value = JSON.parse(text) as Partial<PageStudio> | null;
    if (typeof value?.site !== 'string' || typeof value.row?.id !== 'string') return null;
    if (pageMayBeOld()) return null;
    return value as PageStudio;
  } catch {
    return null;
  }
}

/** The studio sent with this page, when it is for `site` and the page has only just opened. */
export function studioFromPage(site: string | null): StudioConfigRow | null {
  if (!site || performance.now() > PAGE_STUDIO_FRESH_MS) return null;
  const sent = readTag();
  return sent && sent.site === site ? sent.row : null;
}

/** The language the studio of this page works in (as stored), for a visitor who has not chosen one. */
export function studioLanguageFromPage(): string | null {
  const language: unknown = readTag()?.row.language_default;
  return typeof language === 'string' ? language : null;
}
