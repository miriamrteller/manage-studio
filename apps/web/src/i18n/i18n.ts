import i18n, { type BackendModule } from 'i18next'
import { initReactI18next } from 'react-i18next'
import { SUPPORTED_LANGUAGES, fallbackChain, isLanguage, parseLiveLanguage, type Language } from '@shared/i18n/languages'
import { readLangParam } from '@/lib/resolve-language'
import { BASE_NAMESPACE } from './verticalNamespace'
import { NAMESPACES, type Bundle } from './bundles'
import { STUDIO_WORDS_CHANGED, studioWordsProcessor } from './studioWords'
import { localStore } from '@/lib/browserStorage'
import { loadOrReload } from '@/lib/staleBuildReload'
import { studioLanguageFromPage, studioLanguageOnItsWay } from '@/lib/pageStudio'

// Note: FullCalendar locales are registered in plugins/calendar configuration

/**
 * Each language's wording is its own file, downloaded only when that language is needed:
 * a visitor reading Hebrew never downloads the English wording, and the other way round.
 * Hebrew and English hold the same keys (i18n-parity test), so neither falls back to another.
 * A new language falls back to the language its entry in the language list names (English),
 * key by key, while its translation is being checked.
 */
const loaders: Record<Language, () => Promise<{ bundles: Record<string, Bundle> }>> = {
  en: () => import('./bundles.en'),
  he: () => import('./bundles.he'),
}

const loading = new Map<Language, Promise<Record<string, Bundle>>>()

function bundlesOf(language: Language): Promise<Record<string, Bundle>> {
  let pending = loading.get(language)
  if (!pending) {
    pending = loadOrReload(() => loaders[language]().then((module) => module.bundles))
    // A failed download (e.g. offline) is tried again next time, not remembered.
    pending.catch(() => loading.delete(language))
    loading.set(language, pending)
  }
  return pending
}

const lazyWording: BackendModule = {
  type: 'backend',
  init() {},
  read(language, namespace, callback) {
    if (!isLanguage(language)) {
      callback(null, {})
      return
    }
    bundlesOf(language).then(
      (bundles) => callback(null, bundles[namespace] ?? {}),
      (error: unknown) => callback(error instanceof Error ? error : new Error(String(error)), false),
    )
  },
}

/**
 * The language the first screen is drawn in: a ?lang= link, else this browser's last choice, else
 * the studio's own language when the page asked for it (so a new visitor to a Hebrew studio doesn't
 * get the English wording first). The build's preload follows the same order (startupPreload.ts).
 */
const chosenLanguage = (): Language | null =>
  readLangParam(window.location.href).lang ?? parseLiveLanguage(localStore.getItem('language'))

function firstLanguage(): Language {
  if (typeof window === 'undefined') return 'en'
  return chosenLanguage() ?? parseLiveLanguage(studioLanguageFromPage()) ?? 'en'
}

/** Only a new visitor to a studio waits, and only when its language is still on its way. */
const languageToWaitFor = typeof window !== 'undefined' && !chosenLanguage() ? studioLanguageOnItsWay() : null

/** Resolves once the first language's wording is in; main.tsx waits for it before drawing. */
export const i18nReady = languageToWaitFor ? languageToWaitFor.then(start) : start()

function start() {
  return i18n.use(lazyWording).use(studioWordsProcessor).use(initReactI18next).init({
    lng: firstLanguage(),
    supportedLngs: [...SUPPORTED_LANGUAGES],
    load: 'currentOnly',
    // Each language's fallbacks from the language list (none for English and Hebrew).
    fallbackLng: (code: string) => (isLanguage(code) ? fallbackChain(code).slice(1) : []),
    // Wording already in (the test set-up pre-fills English) is kept; the rest is loaded.
    partialBundledLanguages: true,
    ns: NAMESPACES,
    defaultNS: BASE_NAMESPACE,
    // Vertical overlays (e.g. 'photographer') hold only the keys whose wording
    // differs; anything they don't define resolves from the base namespace.
    // Only VerticalI18nProvider switches a subtree to an overlay namespace.
    fallbackNS: BASE_NAMESPACE,
    interpolation: {
      escapeValue: false,
    },
    // A language switch keeps the current wording on screen until the new one has loaded.
    react: { useSuspense: false, bindI18n: `languageChanged ${STUDIO_WORDS_CHANGED}` },
    postProcess: [studioWordsProcessor.name],
    saveMissing: import.meta.env.DEV,
    missingKeyHandler: import.meta.env.DEV
      ? (_lngs, _ns, key) => {
          console.warn(`[i18n] missing key: ${key}`);
        }
      : undefined,
  })
}

/** Loads a language's wording if it is not in yet (for text in a language other than the screen's). */
export function loadLanguages(languages: Language | readonly Language[]): Promise<void> {
  return i18n.loadLanguages(typeof languages === 'string' ? languages : [...languages])
}

export default i18n
