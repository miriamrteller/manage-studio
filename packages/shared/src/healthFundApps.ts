/**
 * Health fund apps (owner, 21-22 Dec 2026): members of the Israeli health funds book a sports or
 * fitness studio's classes in their fund's app and pay there. OpalSwift has no connection to these
 * apps: the studio notes each booking on the class register and sees what each app owes it.
 *
 * Facts below come from each fund's own page (checked 22 Dec 2026). The database checks the same
 * app ids (migration 20261222084000_health_fund_apps).
 */

export const HEALTH_FUND_APPS = ['upapp', 'wow', 'fit_plus', 'active_plus'] as const;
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

export const HEALTH_FUND_APP_INFO: Record<HealthFundApp, HealthFundAppInfo> = {
  upapp: {
    id: 'upapp',
    appName: 'upapp',
    fund: 'maccabi',
    infoUrl: 'https://www.maccabi4u.co.il/new/eligibilites/44235/',
  },
  wow: {
    id: 'wow',
    appName: 'WOW',
    fund: 'meuhedet',
    infoUrl:
      'https://www.meuhedet.co.il/wow-%D7%9E%D7%90%D7%95%D7%97%D7%93%D7%AA/wow-%D7%A9%D7%90%D7%9C%D7%95%D7%AA-%D7%AA%D7%A9%D7%95%D7%91%D7%95%D7%AA/',
  },
  fit_plus: {
    id: 'fit_plus',
    appName: 'FIT+',
    fund: 'leumit',
    infoUrl: 'https://leumit.co.il/en/fitness-and-exercise/leumit-fit/',
  },
  active_plus: {
    id: 'active_plus',
    appName: 'active+',
    fund: 'clalit',
    infoUrl: 'https://clalitfreefit.movement4life.co.il/clalit',
  },
};

/** Every fund's programme is for members aged 14 and over (each fund's page). */
export const HEALTH_FUND_MIN_AGE = 14;

export function isHealthFundApp(value: unknown): value is HealthFundApp {
  return typeof value === 'string' && (HEALTH_FUND_APPS as readonly string[]).includes(value);
}

/** The studio's per-visit rate for each app, in minor units (only positive whole numbers kept). */
export function healthFundRates(raw: unknown): Partial<Record<HealthFundApp, number>> {
  const rates: Partial<Record<HealthFundApp, number>> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return rates;
  for (const [app, value] of Object.entries(raw as Record<string, unknown>)) {
    if (isHealthFundApp(app) && typeof value === 'number' && Number.isInteger(value) && value > 0) {
      rates[app] = value;
    }
  }
  return rates;
}

export interface HealthFundOwedLine {
  app: HealthFundApp;
  visits: number;
  /** Visits x the studio's rate, or null when the studio has not set a rate. */
  amountMinor: number | null;
}

/** "Owed to you": unpaid visits per app, in the apps' order, with the amount when a rate is set. */
export function healthFundOwed(
  unpaid: readonly { app: string }[],
  rates: Partial<Record<HealthFundApp, number>>,
): HealthFundOwedLine[] {
  const counts = new Map<HealthFundApp, number>();
  for (const v of unpaid) {
    if (isHealthFundApp(v.app)) counts.set(v.app, (counts.get(v.app) ?? 0) + 1);
  }
  return HEALTH_FUND_APPS.filter((app) => counts.has(app)).map((app) => {
    const visits = counts.get(app)!;
    const rate = rates[app];
    return { app, visits, amountMinor: rate ? rate * visits : null };
  });
}
