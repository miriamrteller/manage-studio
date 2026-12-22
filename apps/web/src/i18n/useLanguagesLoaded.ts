import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { i18n as I18n } from 'i18next'
import type { Language } from '@shared/i18n/languages'
import { BASE_NAMESPACE } from './verticalNamespace'

const isLoaded = (i18n: I18n | undefined, languages: readonly Language[]) =>
  !i18n?.hasResourceBundle || languages.every((language) => i18n.hasResourceBundle(language, BASE_NAMESPACE))

/**
 * True once every given language's wording has loaded (each language loads on its own, see
 * i18n.ts). For screens that show text in a language other than the screen's, e.g. a default
 * email in both English and Hebrew.
 */
export function useLanguagesLoaded(languages: readonly Language[]): boolean {
  const { i18n } = useTranslation()
  const key = languages.join(',')
  const [loaded, setLoaded] = useState(() => isLoaded(i18n, languages))
  useEffect(() => {
    if (isLoaded(i18n, languages)) {
      setLoaded(true)
      return
    }
    let current = true
    i18n.loadLanguages([...languages]).then(
      () => current && setLoaded(isLoaded(i18n, languages)),
      () => undefined,
    )
    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the languages' values
  }, [i18n, key])
  return loaded
}
