import type { OwedItem } from './owed.js';
/**
 * The limit of each year, copied from the Tax Authority's page below on the day it was read. The
 * page has no data feed. When a new year's number is published, add its line here, only from that
 * page; until then the last one is used, and the screen says so.
 */
export declare const OSEK_PATUR_LIMITS: ReadonlyArray<{
    year: number;
    limitMinor: number;
    checkedOn: string;
}>;
export declare const OSEK_PATUR_SOURCES: {
    /** Tax Authority: amounts and rates in VAT, the yearly limit. */
    readonly limit: "https://www.gov.il/he/pages/vat-rate-amount-new";
    /** Tax Authority: the VAT guide for new businesses. */
    readonly guide: "https://www.gov.il/he/pages/vat-to-the-new-dealer";
    /** VAT Law, sections 1 and 59: the National Insurance Institute's copy, with its updates. */
    readonly law: "https://www.btl.gov.il/Laws1/00_0022_000000.pdf";
};
/** The email goes, and the first warning shows, at this share of the limit; "very close" at the next. */
export declare const OSEK_PATUR_CLOSE_PERCENT = 70;
export declare const OSEK_PATUR_SOON_PERCENT = 90;
/** From quiet to loud. Hiding one hides the quieter ones too; a louder one shows again. */
export declare const OSEK_PATUR_STEPS: readonly ["calm", "close", "soon", "over"];
export type OsekPaturStep = (typeof OSEK_PATUR_STEPS)[number];
export interface OsekPaturYear {
    /** The studio's calendar date (YYYY-MM-DD). */
    today: string;
    /** Received in each month of the year so far, January first, after refunds. */
    months: readonly number[];
    /** What the studio says it was paid this year outside OpalSwift. */
    elsewhereMinor: number;
    /** What clients owe now. 0 when it isn't known. */
    owedMinor?: number;
}
export interface OsekPaturMonth {
    /** 1 to 12. */
    month: number;
    /** The year's total by the end of the month (or by today); null for a month still to come. */
    receivedMinor: number | null;
    /** The same at this pace, from this month on; null when there is no pace, or the month is over. */
    paceMinor: number | null;
}
export interface OsekPaturState {
    year: number;
    limitMinor: number;
    /** The year the limit is of: an earlier one until the new number is added. */
    limitYear: number;
    limitCheckedOn: string;
    totalMinor: number;
    /** Still free under the limit, never below 0. */
    leftMinor: number;
    /** Whole percent of the limit, rounded down. */
    percent: number;
    step: OsekPaturStep;
    /**
     * The average, null in the first months or with nothing received. `fromMonth` is where it starts:
     * the first month with money here, or January.
     */
    pace: {
        fromMonth: number;
        passesInMonth: number | null;
        yearEndMinor: number;
    } | null;
    months: OsekPaturMonth[];
    /** The month the running total passes the limit, received or at this pace. */
    passesInMonth: number | null;
}
export declare function osekPaturLimit(year: number): (typeof OSEK_PATUR_LIMITS)[number];
export declare function osekPaturState(input: OsekPaturYear): OsekPaturState;
/**
 * What clients owe that can still be paid this year: in shekels, and not due only next year. An item
 * with no due date can be paid any day.
 */
export declare function osekPaturOwed(items: ReadonlyArray<Pick<OwedItem, 'amountMinor' | 'currency' | 'dueDate'>>, year: number): number;
/** The studio pressed "Hide for now" on this warning, or on a louder one. */
export declare function osekPaturHidden(step: OsekPaturStep, hiddenStep: string | null | undefined): boolean;
/** The warning's own heading, as a key under osek_patur.title (Finance, Home and the email). */
export declare function osekPaturTitle(state: Pick<OsekPaturState, 'step' | 'passesInMonth'>): 'calm' | 'pace' | 'close' | 'soon' | 'over';
/** The email at 70% is due. */
export declare function osekPaturEmailDue(state: Pick<OsekPaturState, 'totalMinor' | 'limitMinor'>): boolean;
/** What the email is written down as (platform_studio_email_sends.tip): once a year for each studio. */
export declare const osekPaturEmailKey: (year: number) => string;
/** A studio this is for: an osek patur that works in shekels. */
export declare function isOsekPaturStudio(status: string | null | undefined, currency: string | null | undefined): boolean;
/** "August", in the reader's language. */
export declare function osekPaturMonthName(month: number, locale: string, style?: 'long' | 'short'): string;
//# sourceMappingURL=osekPatur.d.ts.map