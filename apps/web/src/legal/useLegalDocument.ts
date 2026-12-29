import { useQuery } from '@tanstack/react-query';
import { useTenant } from '@/hooks/useTenant';
import type { LegalDocId } from './fields';
import { prepareLegalMarkdown, type LegalRenderContext, type PreparedLegalDoc } from './render';
import { loadLegalTemplate } from './templates';
import { useLegalLang } from './useLegalLang';
import { useTenantLegalProfile, type TenantLegalProfile } from './tenantLegalProfile';
import type { Language } from '@shared/i18n/languages';

import { queryKeys } from '@/lib/queryKeys';
/** Documents that belong to OpalSwift itself, not to a studio. */
export const PLATFORM_DOCS: LegalDocId[] = ['platform-terms', 'dpa', 'opalswift-privacy'];
/** Studio documents that must be reviewed and published before they go live. */
export const PUBLISHABLE_DOCS: LegalDocId[] = ['studio-privacy', 'enrolment-terms'];

export const ALL_LEGAL_DOCS: LegalDocId[] = [
  'studio-privacy',
  'enrolment-terms',
  'accessibility',
  'cookies',
  'platform-terms',
  'dpa',
  'opalswift-privacy',
];

export function isLegalDocId(value: string | undefined): value is LegalDocId {
  return !!value && (ALL_LEGAL_DOCS as string[]).includes(value);
}

export * from './tenantLegalProfile';
export { useLegalLang };

/**
 * A legal document as this visitor should see it: studio documents filled
 * with the studio's details, OpalSwift documents as written.
 */
/** The render context for a studio document (drafts and lawyer versions use the same details). */
export function studioRenderContext(legal: TenantLegalProfile, doc: LegalDocId, lang: Language): LegalRenderContext {
  return {
    doc,
    lang,
    vertical: legal.vertical,
    tenantName: legal.name,
    contactEmail: legal.contactEmail,
    profile: legal.profile,
    updatedAt: legal.updatedAt,
    teachesClasses: legal.teachesClasses !== false,
    healthDeclarations: legal.healthDeclarations,
  };
}

export function useLegalDocument(doc: LegalDocId | null, langOverride?: Language) {
  const tenant = useTenant();
  const { data: legal, isLoading: profileLoading } = useTenantLegalProfile();
  const uiLang = useLegalLang();
  const lang = langOverride ?? uiLang;
  const platformDoc = doc ? PLATFORM_DOCS.includes(doc) : false;
  const needsProfile = !!tenant && !platformDoc;

  const query = useQuery({
    queryKey: queryKeys.legalDoc(doc, lang, platformDoc ? 'platform' : legal?.tenantId, legal?.updatedAt, legal?.teachesClasses,
      legal?.healthDeclarations),
    enabled: !!doc && (!needsProfile || !!legal),
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<PreparedLegalDoc> => {
      const raw = await loadLegalTemplate(doc!, lang);
      return prepareLegalMarkdown(raw, {
        doc: doc!,
        lang,
        vertical: platformDoc || !legal ? 'generic' : legal.vertical,
        tenantName: platformDoc || !legal ? 'OpalSwift' : legal.name,
        contactEmail: platformDoc || !legal ? '' : legal.contactEmail,
        profile: platformDoc || !legal ? {} : legal.profile,
        updatedAt: platformDoc || !legal ? null : legal.updatedAt,
        teachesClasses: platformDoc || !legal ? true : legal.teachesClasses !== false,
        healthDeclarations: platformDoc || !legal ? undefined : legal.healthDeclarations,
      });
    },
  });

  return {
    doc: query.data ?? null,
    lang,
    legal,
    isLoading: (needsProfile && profileLoading) || query.isLoading,
    error: query.error as Error | null,
  };
}
