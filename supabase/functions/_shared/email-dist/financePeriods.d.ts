import type { FinancePeriodKey } from './schemas.js';
export type DateRange = {
    startDate: string;
    endDate: string;
};
/** Calendar month bounds in Asia/Jerusalem as YYYY-MM-DD (inclusive). */
export declare function getJerusalemMonthRange(reference?: Date): DateRange;
/** Prior calendar month in Asia/Jerusalem. */
export declare function getJerusalemPreviousMonthRange(reference?: Date): DateRange;
export declare function seasonToDateRange(startDate: string, endDate: string): DateRange;
export declare function parseFinancePeriodKey(value: string | null): FinancePeriodKey;
export declare function resolvePeriodDateRange(period: FinancePeriodKey, activeSeason?: {
    start_date: string;
    end_date: string;
} | null): DateRange;
/** How often the studio reports VAT (tenants.vat_report_period). */
export type VatReportPeriod = 'bi_monthly' | 'monthly';
export declare function parseVatReportPeriod(value: unknown): VatReportPeriod;
/** Accountant export period presets. */
export type AccountantPeriodKey = 'vat_previous' | 'vat_current' | 'month_previous' | 'month_current' | 'quarter_previous' | 'year_previous' | 'year_current';
export declare const ACCOUNTANT_PERIOD_KEYS: readonly AccountantPeriodKey[];
/**
 * Date range (Asia/Jerusalem calendar, inclusive) for an accountant export preset.
 * Bi-monthly VAT periods are Jan–Feb, Mar–Apr, May–Jun, Jul–Aug, Sep–Oct, Nov–Dec.
 */
export declare function accountantPeriodRange(key: AccountantPeriodKey, vatPeriod: VatReportPeriod, reference?: Date): DateRange;
//# sourceMappingURL=financePeriods.d.ts.map