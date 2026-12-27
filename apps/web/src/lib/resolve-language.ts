import { localStore } from '@/lib/browserStorage';
import { directionOf, isLanguage, parseLiveLanguage, type Language } from '@shared/i18n/languages';

export function resolveLanguage(
  profileLanguage: Language | null | undefined,
  tenantDefault: Language | null | undefined,
): Language {
  if (isLanguage(profileLanguage)) {
    return profileLanguage;
  }
  if (isLanguage(tenantDefault)) {
    return tenantDefault;
  }
  return 'en';
}

function readStoredLanguage(): Language | null {
  const stored = localStore.getItem('language');
  return parseLiveLanguage(stored);
}

/**
 * Resolve UI language without flicker while auth profile is still loading.
 * Precedence: profile → this browser's choice (localStorage) → tenant default → 'en'.
 */
export function resolveEffectiveLanguage(options: {
  profileLanguage: Language | null | undefined;
  tenantDefault: Language | null | undefined;
  isAuthenticated: boolean;
  isProfileChecked: boolean;
}): Language {
  const { profileLanguage, tenantDefault, isAuthenticated, isProfileChecked } = options;

  if (isLanguage(profileLanguage)) {
    return profileLanguage;
  }

  if (isAuthenticated && !isProfileChecked) {
    return readStoredLanguage() ?? 'en';
  }

  // No saved profile language: the language this browser was already using stays, signed in
  // or not, so signing in from an emailed link never switches the screen to another language
  // (bug 25 Dec 2026). The studio's default only applies when nothing was chosen yet.
  return readStoredLanguage() ?? resolveLanguage(null, tenantDefault);
}

/** Which way a language's text runs, from the language list. */
export function languageToDir(language: Language): 'rtl' | 'ltr' {
  return directionOf(language);
}

/**
 * A `?lang=<code>` link (a live language in the language list) (e.g. from a studio's own website) picks the visitor's
 * language. Returns the language when the param is valid, plus the same address
 * without the param (so it can be dropped from the address bar). An invalid
 * value is ignored but still dropped. Null `cleaned` means no `lang` param.
 */
export function readLangParam(href: string): { lang: Language | null; cleaned: string | null } {
  const url = new URL(href, 'http://localhost');
  if (!url.searchParams.has('lang')) return { lang: null, cleaned: null };
  const value = url.searchParams.get('lang')?.trim().toLowerCase();
  url.searchParams.delete('lang');
  return {
    lang: parseLiveLanguage(value),
    cleaned: `${url.pathname}${url.search}${url.hash}`,
  };
}

/**
 * Honour `?lang=<code>` once on load: store it as the visitor's choice (same as the
 * language toggle) and drop it from the address. A signed-in user's saved profile
 * language still wins after sign-in, because hydration prefers the profile.
 */
export function consumeLangParam(
  win: { location: { href: string }; history: Pick<History, 'state' | 'replaceState'> } = window,
): Language | null {
  try {
    const { lang, cleaned } = readLangParam(win.location.href);
    if (cleaned === null) return null;
    if (lang) localStore.setItem('language', lang);
    win.history.replaceState(win.history.state, '', cleaned);
    return lang;
  } catch {
    return null;
  }
}
