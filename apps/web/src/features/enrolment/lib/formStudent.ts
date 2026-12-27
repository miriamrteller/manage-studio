import { isMinor } from '@shared/age';

export interface FormStudent {
  name: string | null;
  dateOfBirth: string | null;
  /** Under 18: the parent signs, with the child's details and the parent's tick. */
  isMinor: boolean;
}

/**
 * The person the form is for. A child (under 18) gets the child fields and the parent's tick,
 * exactly as in the booking flow. Bug: without this the reminder-email page never showed them,
 * and the server refused the parent's signature.
 */
export function readFormStudent(raw: unknown): FormStudent | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim() : null;
  const dob = typeof r.dateOfBirth === 'string' && /^\d{4}-\d{2}-\d{2}/.test(r.dateOfBirth)
    ? r.dateOfBirth.slice(0, 10)
    : null;
  const minor = (dob ? isMinor(dob) : false) || r.childRequired === true;
  return { name, dateOfBirth: dob, isMinor: minor };
}
