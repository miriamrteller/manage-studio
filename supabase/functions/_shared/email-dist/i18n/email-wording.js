/* @ts-self-types="./email-wording.d.ts" */
/**
 * Each language's email wording files, and how a key falls back to another language.
 * Kept apart from email.ts (and free of zod) so small Edge helpers such as the
 * "Powered by OpalSwift" line (poweredBy.ts) can read wording without extra imports.
 */
import enTemplates from './email-templates-en.json' with { type: 'json' };
import heTemplates from './email-templates-he.json' with { type: 'json' };
import enFormDocuments from './email-form-documents-en.json' with { type: 'json' };
import heFormDocuments from './email-form-documents-he.json' with { type: 'json' };
import enPhotographer from './email-templates-photographer-en.json' with { type: 'json' };
import hePhotographer from './email-templates-photographer-he.json' with { type: 'json' };
import { fallbackChain } from './languages.js';
/**
 * Each language's email wording. A new language adds its three files here (the type makes
 * every language in the language list have them). A key it lacks shows in its fallback language.
 */
export const EMAIL_WORDING = {
    en: { templates: enTemplates, formDocuments: enFormDocuments, photographer: enPhotographer },
    he: { templates: heTemplates, formDocuments: heFormDocuments, photographer: hePhotographer },
};
/** One email's strings in a language: its fallback languages' strings first, then its own on top. */
export function wordingFor(language, pick) {
    const layers = fallbackChain(language)
        .reverse()
        .map((code) => pick(EMAIL_WORDING[code]))
        .filter((layer) => Boolean(layer));
    return layers.length === 0 ? undefined : Object.assign({}, ...layers);
}
