import base from './en.json'
import photographer from './verticals/photographer.en.json'
import dance from './verticals/dance.en.json'
import noFamilies from './verticals/no-families.en.json'
import { bundlesFor } from './bundles'

/** All English wording. Loaded on its own, only when English is needed (see i18n.ts). */
export const bundles = bundlesFor(base, photographer, dance, noFamilies)
