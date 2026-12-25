/**
 * A client's phone, as OpalSwift stores it. There is no `people.phone` column:
 * the number lives in contact_preferences.whatsapp_number (saved when they book
 * or are imported), with people.emergency_contact_phone as the older place.
 * Select PERSON_PHONE_SELECT on a `people` row and read it with personPhoneFromRow.
 */
export const PERSON_PHONE_SELECT = 'emergency_contact_phone, contact_preferences(whatsapp_number)';

type PrefsEmbed = { whatsapp_number?: string | null } | { whatsapp_number?: string | null }[] | null | undefined;

export interface PersonPhoneRow {
  emergency_contact_phone?: string | null;
  contact_preferences?: PrefsEmbed;
}

/** Pure: contact preferences first, then the older emergency contact phone; null when neither is set. */
export function personPhoneFromRow(row: PersonPhoneRow | null | undefined): string | null {
  const prefs = Array.isArray(row?.contact_preferences) ? row?.contact_preferences[0] : row?.contact_preferences;
  return prefs?.whatsapp_number?.trim() || row?.emergency_contact_phone?.trim() || null;
}
