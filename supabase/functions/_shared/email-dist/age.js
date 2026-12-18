/* @ts-self-types="./age.d.ts" */
/** Age of majority. The database's is_minor(date_of_birth) uses the same 18 years. */
export const ADULT_AGE = 18;
/** A `YYYY-MM-DD` date as that calendar day (local midnight), so time zones never move it. */
export function parseLocalDate(isoDate) {
    const [year, month, day] = isoDate.split('-').map(Number);
    if (!year || !month || !day)
        return new Date(NaN);
    return new Date(year, month - 1, day);
}
/** Age in whole years on a date (default today). NaN when the date of birth is not `YYYY-MM-DD`. */
export function ageAt(dateOfBirth, reference = new Date()) {
    const birth = parseLocalDate(dateOfBirth);
    if (Number.isNaN(birth.getTime()))
        return NaN;
    const hadBirthdayThisYear = reference.getMonth() > birth.getMonth() ||
        (reference.getMonth() === birth.getMonth() && reference.getDate() >= birth.getDate());
    return reference.getFullYear() - birth.getFullYear() - (hadBirthdayThisYear ? 0 : 1);
}
export function isAdultAge(age) {
    return age >= ADULT_AGE;
}
/** Under 18 on a date (default today). False when the date of birth is not `YYYY-MM-DD`. */
export function isMinor(dateOfBirth, reference = new Date()) {
    return ageAt(dateOfBirth, reference) < ADULT_AGE;
}
export function hasAgeBand(band) {
    return band.min_age != null || band.max_age != null;
}
/**
 * Whether a person's age on the season's first day fits a class's age band.
 * Null when there is no date of birth to check. True when the class has no band, or
 * the season start or the date of birth cannot be read: an unknown is never a refusal.
 */
export function fitsAgeBand(dateOfBirth, band, seasonStart) {
    if (!dateOfBirth)
        return null;
    if (!hasAgeBand(band) || !seasonStart || Number.isNaN(seasonStart.getTime()))
        return true;
    const age = ageAt(dateOfBirth, seasonStart);
    if (Number.isNaN(age))
        return true;
    if (band.min_age != null && age < band.min_age)
        return false;
    if (band.max_age != null && age > band.max_age)
        return false;
    return true;
}
/** Age on the first day of the season, which class age bands are checked against. */
export function personAgeAtSeasonStart(dateOfBirth, seasonStartDate) {
    const age = ageAt(dateOfBirth, parseLocalDate(seasonStartDate));
    return Number.isNaN(age) ? null : age;
}
function localIsoDate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}
/** The dates of birth (YYYY-MM-DD) of everyone aged between min and max on a date (default today). */
export function ageRangeToDobBounds(minAge, maxAge, reference = new Date()) {
    const bounds = {};
    if (minAge != null && !Number.isNaN(minAge)) {
        const d = new Date(reference);
        d.setFullYear(d.getFullYear() - minAge);
        bounds.maxDob = localIsoDate(d);
    }
    if (maxAge != null && !Number.isNaN(maxAge)) {
        const d = new Date(reference);
        d.setFullYear(d.getFullYear() - maxAge - 1);
        d.setDate(d.getDate() + 1);
        bounds.minDob = localIsoDate(d);
    }
    return bounds;
}
