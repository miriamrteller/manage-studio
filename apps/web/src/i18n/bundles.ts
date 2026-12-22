import {
  BASE_NAMESPACE,
  DANCE_NAMESPACE,
  NO_FAMILIES_NAMESPACE,
  PHOTOGRAPHER_NAMESPACE,
  withoutFamiliesNamespace,
} from './verticalNamespace'

export type Bundle = Record<string, unknown>

const isBundle = (value: unknown): value is Bundle =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Deep merge: keys in `top` win over `under`. */
function layer(top: Bundle, under: Bundle): Bundle {
  const out: Bundle = { ...under }
  for (const [key, value] of Object.entries(top)) {
    const below = out[key]
    out[key] = isBundle(value) && isBundle(below) ? layer(value, below) : value
  }
  return out
}

/** Every namespace one language has, keyed by namespace name. */
export function bundlesFor(base: Bundle, photographer: Bundle, dance: Bundle, noFamilies: Bundle) {
  return {
    [BASE_NAMESPACE]: base,
    [PHOTOGRAPHER_NAMESPACE]: photographer,
    [DANCE_NAMESPACE]: dance,
    // Family accounts off: the no-families wording, under the vertical's own wording.
    [NO_FAMILIES_NAMESPACE]: noFamilies,
    [withoutFamiliesNamespace(PHOTOGRAPHER_NAMESPACE)]: layer(photographer, noFamilies),
    [withoutFamiliesNamespace(DANCE_NAMESPACE)]: layer(dance, noFamilies),
  }
}

/** The namespace names, known without loading any wording. */
export const NAMESPACES = Object.keys(bundlesFor({}, {}, {}, {}))
