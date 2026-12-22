/**
 * Health fund apps (owner, 21-22 Dec 2026): members of the Israeli health funds book a sports or
 * fitness studio's classes in their fund's app and pay there. OpalSwift has no connection to these
 * apps: the studio notes each booking on the class register and sees what each app owes it.
 *
 * Facts below come from each fund's own page (checked 22 Dec 2026). The database checks the same
 * app ids (migration 20261222084000_health_fund_apps).
 */
export declare const HEALTH_FUND_APPS: readonly ["upapp", "wow", "fit_plus", "active_plus"];
export type HealthFundApp = (typeof HEALTH_FUND_APPS)[number];
export interface HealthFundAppInfo {
    id: HealthFundApp;
    /** The app's own name (a product name: the same in every language). */
    appName: string;
    /** i18n key part for the health fund's name: health_fund.funds.<fund>. */
    fund: 'maccabi' | 'meuhedet' | 'leumit' | 'clalit';
    /** The fund's official page about the programme. */
    infoUrl: string;
}
export declare const HEALTH_FUND_APP_INFO: Record<HealthFundApp, HealthFundAppInfo>;
/** Every fund's programme is for members aged 14 and over (each fund's page). */
export declare const HEALTH_FUND_MIN_AGE = 14;
export declare function isHealthFundApp(value: unknown): value is HealthFundApp;
/** The studio's per-visit rate for each app, in minor units (only positive whole numbers kept). */
export declare function healthFundRates(raw: unknown): Partial<Record<HealthFundApp, number>>;
export interface HealthFundOwedLine {
    app: HealthFundApp;
    visits: number;
    /** Visits x the studio's rate, or null when the studio has not set a rate. */
    amountMinor: number | null;
}
/** "Owed to you": unpaid visits per app, in the apps' order, with the amount when a rate is set. */
export declare function healthFundOwed(unpaid: readonly {
    app: string;
}[], rates: Partial<Record<HealthFundApp, number>>): HealthFundOwedLine[];
//# sourceMappingURL=healthFundApps.d.ts.map