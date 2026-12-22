import { formDocumentForStudio, type SignedAddon } from '@shared/legal/signed-template';

/**
 * Plain names for what a studio's clients sign, and the "your documents are still drafts"
 * sentence shown until the legal pack is confirmed. Both follow the studio's own settings
 * (audit N7, owner rule 22 Dec 2026), never a skin check.
 */
export type SignedDocNoun = 'health' | 'contract' | 'agreement';

/** The studio's legal profile, or as much of it as is known. */
export interface SignedFormsOwner {
  vertical: string | null | undefined;
  /** Clients sign a health declaration: the studio's setting, or its field's default. */
  healthDeclarations?: boolean | null;
  legalAddon?: SignedAddon | null;
}

const NOUN: Record<ReturnType<typeof formDocumentForStudio>, SignedDocNoun> = {
  health_declaration: 'health',
  contract: 'contract',
  form: 'agreement',
};

export function signedDocNoun(owner: SignedFormsOwner | null | undefined): SignedDocNoun {
  return NOUN[
    formDocumentForStudio(owner?.vertical, {
      healthDeclarations: owner?.healthDeclarations,
      legalAddon: owner?.legalAddon,
    })
  ];
}

/** i18n key of the "still drafts, clients can still book, sign and pay" sentence: parents when families are on. */
export function legalBlockedKey(families: boolean): string {
  return families ? 'legal.pack.blocked_parents' : 'legal.pack.blocked_clients';
}
