import { useContext, useLayoutEffect, useMemo, type ReactNode } from 'react';
import { I18nContext, I18nextProvider, getI18n } from 'react-i18next';
import type { i18n } from 'i18next';
import type { VerticalId } from '@shared/index';
import { GENERAL_WORDS, resolveStudioWords, type StudioWords } from '@shared/config/studio-words';
import { overlayNamespaceFor } from './verticalNamespace';
import { readTextsWith, setStudioWords } from './studioWords';

/**
 * Points every useTranslation() / <Trans> below it at the tenant's wording
 * overlay namespace (e.g. 'photographer'). Keys the overlay doesn't define fall
 * back to the base 'translation' namespace (fallbackNS in i18n.ts), so
 * existing t('...') calls pick up overrides with no component changes.
 *
 * Verticals without an overlay (generic, unknown) keep the parent's
 * defaultNS, i.e. exactly the base wording, unless family accounts are off.
 *
 * It also sets what the studio calls its work (projects, shoots, jobs, ...), which every text
 * reads through %project% and %appointment% (packages/shared/src/config/studio-words.ts).
 */
export function VerticalI18nProvider({
  vertical,
  familyAccounts,
  studioWords,
  children,
}: {
  vertical: VerticalId | null | undefined;
  /** false = the studio has family accounts switched off: no family wording. */
  familyAccounts?: boolean;
  /** The studio's own words for its work; missing = its field's word. */
  studioWords?: StudioWords;
  children: ReactNode;
}) {
  // I18nContext also carries the defaultNS of an enclosing I18nextProvider at
  // runtime; its published type only declares i18n.
  const parent = useContext(I18nContext) as { i18n?: i18n; defaultNS?: string | string[] } | undefined;
  const instance = parent?.i18n ?? getI18n();
  const words = useMemo(() => studioWords ?? resolveStudioWords({}, vertical), [studioWords, vertical]);
  readTextsWith(words);
  useLayoutEffect(() => setStudioWords(words), [words]);
  useLayoutEffect(() => () => setStudioWords(GENERAL_WORDS), []);
  // No i18next instance (isolated unit renders): nothing to switch.
  if (!instance) return <>{children}</>;

  const overlay = overlayNamespaceFor(vertical, { familyAccounts });
  return (
    <I18nextProvider i18n={instance} defaultNS={overlay ?? parent?.defaultNS}>
      {children}
    </I18nextProvider>
  );
}
