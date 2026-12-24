import type { TFunction } from 'i18next';

/**
 * The words for values the database stores as codes (bug 24 Dec 2026: client pages showed
 * "account_holder" and "active" as stored). One place turns each code into words; a code with
 * no words yet shows nothing rather than the raw code.
 */

/** A family member's part: account holder, guardian, member. */
export function memberRoleLabel(t: TFunction, role: string | null | undefined): string {
  return role ? t(`records.member_role.${role}`, { defaultValue: '' }) : '';
}

/** A billing account's state: active, inactive, archived. */
export function billingStatusLabel(t: TFunction, status: string | null | undefined): string {
  return status ? t(`pages.billing.status_${status}`, { defaultValue: '' }) : '';
}

/** A person's state: active, inactive, withdrawn. */
export function personStatusLabel(t: TFunction, status: string | null | undefined): string {
  return status ? t(`pages.people.status_${status}`, { defaultValue: '' }) : '';
}
