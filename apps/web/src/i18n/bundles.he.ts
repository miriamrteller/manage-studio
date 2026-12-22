import base from './he.json'
import photographer from './verticals/photographer.he.json'
import dance from './verticals/dance.he.json'
import noFamilies from './verticals/no-families.he.json'
import { bundlesFor } from './bundles'

/** All Hebrew wording. Loaded on its own, only when English is needed (see i18n.ts). */
export const bundles = bundlesFor(base, photographer, dance, noFamilies)
