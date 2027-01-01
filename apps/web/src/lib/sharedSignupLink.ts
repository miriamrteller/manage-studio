import { appRootHostname } from '@/lib/tenantUrl';
import { parseLanguage } from '@shared/i18n/languages';
import { OPALSWIFT_SITE_URL } from '@shared/poweredBy';
import { normaliseSignupFrom, SELF_SERVE_PATH } from '@shared/selfServeSignup';

/**
 * Sign-up links already out in the world (a WhatsApp Status, a post) open the main page of
 * opalswift.com, where people can look around first (owner, 1 Jan 2027). Sign-up itself stays at
 * /create-studio, which every "Try it free" button opens.
 *
 * /signup always was the address to share, so it goes to the main page. /create-studio goes there
 * only with one of these tags, which were given out for sharing (docs/deployment/SELF-SERVE-SIGNUP.md).
 */
export const SHARED_LINK_TAGS: readonly string[] = ['status', 'swap'];

/** The website puts this on a link that carries a visitor's tag on to the form: never send it back. */
export const START_PARAM = 'start';

/**
 * Any of these means the link is for one person, or is a step of signing up: the form opens.
 * Written out because this runs before the app loads; a test holds them equal to
 * PRIVATE_OFFER_PARAM and NEWS_CONSENT_PARAM.
 */
export const FORM_PARAMS: readonly string[] = [START_PARAM, 'offer', 'private', 'news', 'token_hash', 'code', 'error'];
const FORM_HASH = ['email', 'access_token', 'error'];

interface Visit {
  pathname: string;
  search: string;
  /** Holds the email from the website's box, or from the reminder email. */
  hash: string;
  referrer: string;
}

/** The main page a shared sign-up link opens, or null when the form should open. */
export function sharedLinkHome({ pathname, search, hash, referrer }: Visit): string | null {
  const path = pathname.replace(/\/+$/, '');
  const params = new URLSearchParams(search);
  const from = normaliseSignupFrom(params.get('from')) ?? normaliseSignupFrom(params.get('field'));
  const shared = path === '/signup' || (path === SELF_SERVE_PATH && from !== null && SHARED_LINK_TAGS.includes(from));
  if (!shared) return null;
  if (FORM_PARAMS.some((key) => params.has(key))) return null;
  const fragment = new URLSearchParams(hash.replace(/^#/, ''));
  if (FORM_HASH.some((key) => fragment.has(key))) return null;
  if (isOurs(referrer, pathname)) return null;

  const home = new URL('/', OPALSWIFT_SITE_URL);
  const lang = parseLanguage(params.get('lang'));
  if (lang) home.searchParams.set('lang', lang);
  if (from) home.searchParams.set('from', from);
  return home.toString();
}

/**
 * They pressed a button on the website (an older copy of a page, say) or in the app. A page that
 * was loaded again (lib/staleBuildReload.ts) names itself, which is not a button.
 */
function isOurs(referrer: string, pathname: string): boolean {
  try {
    const { hostname: host, pathname: path } = new URL(referrer);
    const root = appRootHostname();
    if (host === `app.${root}` && path === pathname) return false;
    return host === root || host.endsWith(`.${root}`);
  } catch {
    return false;
  }
}
