/**
 * The package an enquiry asked about, from what it said (workflow audit, owner 24 Dec 2026: "Yes,
 * all three as drawn"). Send quote used to start on the studio's first package, so an enquiry for
 * a family session opened on a ₪4,800 bar mitzvah. Now: the package the enquiry named, else the
 * one package whose name matches what the enquiry said, else none ("Choose a package"), never a
 * guess between several.
 */
export function suggestPackage(
  packages: ReadonlyArray<{ id: string; name: string }>,
  hints: { offeringId?: string | null; texts: ReadonlyArray<string | null | undefined> },
): string | null {
  if (hints.offeringId && packages.some((p) => p.id === hints.offeringId)) return hints.offeringId;
  if (packages.length === 1) return packages[0].id;
  const said = hints.texts.map((t) => norm(t ?? '')).filter((t) => t.length >= 3);
  if (said.length === 0) return null;
  const matches = packages.filter((p) => {
    const name = norm(p.name);
    return name.length >= 3 && said.some((t) => t.includes(name) || name.includes(t));
  });
  return matches.length === 1 ? matches[0].id : null;
}

/** Lower case, punctuation as spaces, single spaces: "Family Session!" and "family session" match. */
function norm(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
