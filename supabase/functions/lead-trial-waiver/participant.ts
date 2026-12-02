/** Who comes to a free trial class, as typed on the signing step. Pure, so it is unit-tested. */

export interface TrialParticipant {
  /** "child": the sender's child comes. "self": the sender comes. */
  who: "child" | "self";
  name: string;
  /** YYYY-MM-DD */
  dateOfBirth: string;
}

export type TrialParticipantField = "who" | "name" | "date_of_birth";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validBirthDate(value: string, today: Date): boolean {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) return false;
  const oldest = new Date(Date.UTC(today.getUTCFullYear() - 120, today.getUTCMonth(), today.getUTCDate()));
  return d <= today && d >= oldest;
}

export function parseTrialParticipant(
  raw: Record<string, unknown> | null,
  today: Date = new Date(),
): { ok: true; value: TrialParticipant } | { ok: false; invalid: TrialParticipantField[] } {
  const invalid: TrialParticipantField[] = [];
  const who = raw?.who;
  if (who !== "child" && who !== "self") invalid.push("who");
  const name = typeof raw?.name === "string" ? raw.name.replace(/\s+/g, " ").trim() : "";
  if (name.length < 2 || name.length > 120) invalid.push("name");
  const dob = typeof raw?.date_of_birth === "string" ? raw.date_of_birth.trim() : "";
  if (!validBirthDate(dob, today)) invalid.push("date_of_birth");
  if (invalid.length > 0) return { ok: false, invalid };
  return { ok: true, value: { who: who as "child" | "self", name, dateOfBirth: dob } };
}

/** Under 18 on `today`: a parent signs for them. */
export function isMinorOn(dateOfBirth: string, today: Date = new Date()): boolean {
  const [y, m, d] = dateOfBirth.split("-").map(Number);
  const eighteenth = Date.UTC(y + 18, m - 1, d);
  return today.getTime() < eighteenth;
}

/** The town in an address: its last comma-separated part ("Abarbanel 23, Rechavia, Jerusalem" -> "Jerusalem"). */
export function townOf(address: string | null | undefined): string | null {
  const parts = (address ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  const town = parts[parts.length - 1] ?? "";
  return town.length >= 2 ? town : null;
}
