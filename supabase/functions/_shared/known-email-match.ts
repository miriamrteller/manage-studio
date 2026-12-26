/** Pure helpers for known-email-enrolment.ts (no imports, so the web tests can run them). */

export interface PersonRow {
  id: string;
  name: string | null;
  date_of_birth: string | null;
  account_id: string | null;
}

function sameName(a: string | null | undefined, b: string | null | undefined): boolean {
  const norm = (v: string | null | undefined) => (v ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  return norm(a) !== "" && norm(a) === norm(b);
}

/**
 * Pure: the child already in the family who is the one being signed up (same name and date
 * of birth), so a second try never makes the same child twice.
 */
export function matchExistingChild(
  children: PersonRow[],
  student: { name: string; dateOfBirth: string },
): PersonRow | null {
  return (
    children.find((c) => sameName(c.name, student.name) && (c.date_of_birth ?? "") === student.dateOfBirth) ??
    null
  );
}
