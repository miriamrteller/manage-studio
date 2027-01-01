/* @ts-self-types="./last-changed.d.ts" */
import LAST_CHANGED from './last-changed.json' with { type: 'json' };
/**
 * The day (yyyy-mm-dd) a docs/legal document's text last really changed, by file prefix
 * ("01-platform-terms"). Stamped by scripts/legal-last-changed.mjs; null when unknown.
 */
export function legalTemplateLastChanged(file) {
    return LAST_CHANGED[file]?.date ?? null;
}
