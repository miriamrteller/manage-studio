import { sessionStore } from '@/lib/browserStorage';
import { parseLanguage, type Language } from '@shared/i18n/languages';

/**
 * The email someone left beside "Try it free" on opalswift.com (apps/marketing/public/start-box.js
 * opens /signup#email=…&news=en). It travels in the fragment, which is never sent to a server,
 * and leaves the address bar at once. Kept for this visit, so a reload still has it filled in.
 */
export interface WebsiteStart {
  email: string;
  /** They ticked news and offers there, in this language's words. Null: they didn't. */
  news: Language | null;
}

const KEY = 'website-start';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parsed(params: { email?: unknown; news?: unknown }): WebsiteStart | null {
  const email = typeof params.email === 'string' ? params.email.trim() : '';
  if (!EMAIL_RE.test(email) || email.length > 254) return null;
  return { email, news: parseLanguage(params.news) };
}

/** Takes the email out of the address, or the one this visit already brought. Null: none. */
export function takeWebsiteStart(): WebsiteStart | null {
  try {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    // A sign-in link's fragment (access_token=…) is not ours to touch.
    if (hash.has('email') && !hash.has('access_token')) {
      const start = parsed({ email: hash.get('email'), news: hash.get('news') });
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
      if (start) sessionStore.setItem(KEY, JSON.stringify(start));
      return start;
    }
    const kept = sessionStore.getItem(KEY);
    return kept ? parsed(JSON.parse(kept) as { email?: unknown; news?: unknown }) : null;
  } catch {
    return null;
  }
}

/** The sign-up link was sent: the next person on this device starts with an empty box. */
export function forgetWebsiteStart(): void {
  sessionStore.removeItem(KEY);
}
