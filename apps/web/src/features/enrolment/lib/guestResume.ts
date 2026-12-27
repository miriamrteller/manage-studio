import { localStore } from '@/lib/browserStorage';

/**
 * A guest who started a class sign-up in this browser and comes back (bug 24 Dec 2026: the
 * page was slow, they reloaded, tried again, and were told to sign in instead of paying).
 * This browser made the record, so it may carry on with it: straight on to payment, nothing
 * to fill in again, no sign-in. Nothing here comes from the studio's records, so a different
 * browser typing the same email learns nothing (it gets "we've emailed you a link" instead).
 */

/** Kept for a week, like a payment link. */
const KEEP_MS = 7 * 24 * 3600 * 1000;
const PREFIX = 'guestEnrolResume:';

export type GuestResume =
  | {
      kind: 'family';
      accountId: string;
      guardianPersonId: string;
      studentPersonId: string;
      studentName: string;
      studentDob: string;
      savedAt: number;
    }
  | { kind: 'adult'; personId: string; savedAt: number };

function key(tenantId: string, email: string): string {
  return `${PREFIX}${tenantId}:${email.trim().toLowerCase()}`;
}

function sameName(a: string, b: string): boolean {
  const norm = (v: string) => v.trim().replace(/\s+/g, ' ').toLowerCase();
  return norm(a) !== '' && norm(a) === norm(b);
}

export function saveGuestResume(tenantId: string, email: string, value: GuestResume): void {
  localStore.setItem(key(tenantId, email), JSON.stringify(value));
}

export function readGuestResume(tenantId: string, email: string, now = Date.now()): GuestResume | null {
  const raw = localStore.getItem(key(tenantId, email));
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as GuestResume;
    if (!value || typeof value.savedAt !== 'number' || now - value.savedAt > KEEP_MS) {
      localStore.removeItem(key(tenantId, email));
      return null;
    }
    return value;
  } catch {
    localStore.removeItem(key(tenantId, email));
    return null;
  }
}

/** The family this browser made for this email, when it is the same child again. */
export function resumeFamilyFor(
  tenantId: string,
  email: string,
  student: { name: string; dateOfBirth: string },
): Extract<GuestResume, { kind: 'family' }> | null {
  const saved = readGuestResume(tenantId, email);
  if (saved?.kind !== 'family') return null;
  if (!sameName(saved.studentName, student.name) || saved.studentDob !== student.dateOfBirth) return null;
  return saved;
}

/** The adult record this browser made for this email. */
export function resumeAdultFor(tenantId: string, email: string): Extract<GuestResume, { kind: 'adult' }> | null {
  const saved = readGuestResume(tenantId, email);
  return saved?.kind === 'adult' ? saved : null;
}
