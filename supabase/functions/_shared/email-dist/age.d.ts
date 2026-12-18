/** Age of majority. The database's is_minor(date_of_birth) uses the same 18 years. */
export declare const ADULT_AGE = 18;
/** A `YYYY-MM-DD` date as that calendar day (local midnight), so time zones never move it. */
export declare function parseLocalDate(isoDate: string): Date;
/** Age in whole years on a date (default today). NaN when the date of birth is not `YYYY-MM-DD`. */
export declare function ageAt(dateOfBirth: string, reference?: Date): number;
export declare function isAdultAge(age: number): boolean;
/** Under 18 on a date (default today). False when the date of birth is not `YYYY-MM-DD`. */
export declare function isMinor(dateOfBirth: string, reference?: Date): boolean;
/** A class's age band; a missing end is open. */
export interface AgeBand {
    min_age?: number | null;
    max_age?: number | null;
}
export declare function hasAgeBand(band: AgeBand): boolean;
/**
 * Whether a person's age on the season's first day fits a class's age band.
 * Null when there is no date of birth to check. True when the class has no band, or
 * the season start or the date of birth cannot be read: an unknown is never a refusal.
 */
export declare function fitsAgeBand(dateOfBirth: string | null | undefined, band: AgeBand, seasonStart: Date | null): boolean | null;
/** Age on the first day of the season, which class age bands are checked against. */
export declare function personAgeAtSeasonStart(dateOfBirth: string, seasonStartDate: string): number | null;
/** The dates of birth (YYYY-MM-DD) of everyone aged between min and max on a date (default today). */
export declare function ageRangeToDobBounds(minAge: number | null | undefined, maxAge: number | null | undefined, reference?: Date): {
    minDob?: string;
    maxDob?: string;
};
//# sourceMappingURL=age.d.ts.map