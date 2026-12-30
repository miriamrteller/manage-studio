import { PARENT_ROLE_NAMES } from '@/lib/parentRoles';
import type { PresetModules, FeatureKey, ProfileGate, StudioProfile } from '@shared/index';
import { EXISTING_STUDIO_PROFILE, FEATURES, profileHasGate } from '@shared/index';
import {
  tenantUsesSplitProviders,
  tenantUsesBundledPayments,
} from '@/lib/tenantProviderRouting';

export {
  tenantUsesGrow,
  tenantUsesIcount,
  tenantUsesSplitProviders,
  tenantUsesBundledPayments,
} from '@/lib/tenantProviderRouting';
import { CLIENT_PORTAL_PATH } from '@shared/appPaths';
import { YOUR_COLUMNS_PATH } from '@/features/own-columns/yourColumnsPath';
import { IMPORT_FROM_SETTINGS_PATH, importPath } from '@/lib/importPath';

/**
 * Navigation Configuration
 *
 * Defines routes shown in the nav drawer, filtered by user roles and tenant settings.
 *
 * Role values come from useCurrentUser().user.role (array of strings):
 * - 'tenant_admin': Full system access
 * - 'super_admin': Platform onboarding
 * - 'parent', 'guardian', or 'account_holder': Parent portal access
 * - 'student' or 'adult_student': Student dashboard access
 * - 'staff': a teacher (My classes)
 */

export type NavSectionKey =
  | 'browse'
  | 'main'
  | 'platform'
  | 'portal'
  | 'learning'
  | 'teaching';

export type NavTenantFilter = 'bundled' | 'split';

/** One line of the studio admin's menu; its pages are tabs along the top of the page. */
export type NavAreaKey =
  | 'home'
  | 'leads'
  | 'people'
  | 'classes'
  | 'projects'
  | 'bookings'
  | 'shop'
  | 'finance'
  | 'settings';

export interface NavItem {
  path: string;
  labelKey: string;
  requiredRoles: string[];
  sectionKey: NavSectionKey;
  /** The menu line this page belongs to; pages of one area are its tabs. Omit = its own line. */
  area?: NavAreaKey;
  /** Other pages that count as this tab (e.g. sub-pages reached from it). */
  alsoActiveOn?: string[];
  /** Only this exact address counts (Home at /admin is not the parent of /admin/setup/…). */
  exact?: boolean;
  /** Hide item when the named module is disabled for this tenant */
  moduleKey?: keyof PresetModules;
  /** Show only for bundled (grow/icount) vs split (stripe+…) payment setup */
  tenantFilter?: NavTenantFilter;
  /** Hide item unless the tenant has this feature flag enabled */
  featureKey?: FeatureKey;
  /** Hide item unless the tenant has at least one of these features. */
  anyFeatureKeys?: FeatureKey[];
  /**
   * Grey the item out (still visible, not clickable) while the tenant has
   * online booking turned off in Booking Settings. Only takes effect when the
   * viewer can read that setting (tenant admins) — see useBookingEnabled.
   */
  disableWhenBookingOff?: boolean;
  /**
   * Show only when the studio's business profile has this (payment flow or switch).
   * Omit = core page, always shown. Hiding never deletes data and never blocks a deep link.
   */
  needs?: ProfileGate;
  /** A new feature on the release list (features/whats-new/releases.ts): shown once it is out for the studio. */
  releaseId?: string;
  /** A page that a released feature replaces: hidden once that feature is out for the studio (its address still works). */
  retiredBy?: string;
  /** Show only to a studio that sees its OpalSwift plan (Settings > Your plan). */
  platformPlan?: boolean;
  /** Show only while the studio has these records to deal with (useVisibleNav): imported payments waiting for a receipt. */
  onlyWith?: 'imported_payments';
  /** Show only when there is no studio (app.opalswift.com): e.g. the platform home at "/". */
  withoutStudioOnly?: boolean;
  /** Signed-out item that also works with no studio (app.opalswift.com): log in, sign up. */
  worksWithoutStudio?: boolean;
}

export interface NavSection {
  sectionKey: NavSectionKey;
  labelKey: string;
  items: NavItem[];
}

export interface NavTenantContext {
  country?: string | null;
  payment_provider?: string | null;
}

export const SECTION_LABELS: Record<NavSectionKey, string> = {
  browse: 'nav.section.browse',
  main: 'nav.section.main',
  platform: 'nav.section.platform',
  portal: 'nav.section.portal',
  learning: 'nav.section.learning',
  teaching: 'nav.section.teaching',
};

/** The studio home with the setup checklist forced open. */
export const SETUP_GUIDE_PATH = '/admin?guide=open';

/** The Studio settings page's sections, each a tab of Settings (TenantSettingsPage reads ?tab=). */
export const SETTINGS_TAB_IDS = [
  'branding',
  'profile',
  'business',
  'features',
  'locale',
  'payment',
  'invoicing',
  'legal',
  'security',
] as const;

export const SETTINGS_PATH = '/admin/settings';

/**
 * Tidier menus (owner, 26 Dec 2026): Settings opens on "All settings" with its tabs in groups,
 * Your plan gets its own tab, and Notifications is called Messages.
 */
export const TIDY_MENUS_RELEASE = 'tidy_menus';

/**
 * "All settings" (owner, 26 Dec 2026): the tabs in groups, each group's tabs side by side.
 * The overview page (SettingsOverview) shows the same groups, so the two always match.
 * 'waivers' is Forms to sign, 'import' the Import page and 'your_columns' Your columns (their own
 * pages, SETTINGS_PAGE_PATHS);
 * 'plan' is Your plan.
 */
export const SETTINGS_GROUPS = [
  { id: 'business', tabs: ['profile', 'business', 'branding', 'locale', 'features'] },
  // What the studio brings in from its own sheets (owner, 28 Dec 2026: import belongs in Settings too).
  { id: 'data', tabs: ['import', 'your_columns'] },
  { id: 'paid', tabs: ['plan', 'payment', 'invoicing'] },
  { id: 'forms', tabs: ['waivers', 'legal'] },
  { id: 'signin', tabs: ['security'] },
] as const;

export const WAIVERS_PATH = '/admin/settings/waivers';

/** Settings tabs that are pages of their own; every other tab is /admin/settings?tab=<id>. */
export const SETTINGS_PAGE_PATHS: Readonly<Record<string, string>> = {
  waivers: WAIVERS_PATH,
  import: IMPORT_FROM_SETTINGS_PATH,
  your_columns: YOUR_COLUMNS_PATH,
};

/** Where a Settings tab lives. */
export const settingsTabPath = (id: string): string => SETTINGS_PAGE_PATHS[id] ?? `${SETTINGS_PATH}?tab=${id}`;

/**
 * Settings tabs that come with a feature of their own: shown once that feature is out, with or
 * without the grouped Settings (the studio's own columns, owner 24 Dec 2026).
 */
const SETTINGS_TAB_RELEASES: Readonly<Record<string, string>> = { your_columns: 'own_columns' };

/** Tabs named after the page they open, wherever else it is in the menu. */
const SETTINGS_TAB_LABELS: Readonly<Record<string, string>> = { waivers: 'nav.waivers', import: 'import_page.nav_title' };

const settingsTab = (id: string, path: string, extra: Partial<NavItem> = {}): NavItem => ({
  path,
  labelKey: SETTINGS_TAB_LABELS[id] ?? `settings.tabs.${id}`,
  requiredRoles: ['tenant_admin'],
  sectionKey: 'main' as const,
  area: 'settings' as const,
  ...extra,
});

/** Until "All settings" is out for the studio: the tabs as before, opening on Look & logo. */
const SETTINGS_TAB_ITEMS_BEFORE: NavItem[] = [
  ...SETTINGS_TAB_IDS.flatMap((id, index) => [
    // The first tab is the page's own address, so the menu line opens it without a ?tab=.
    settingsTab(id, index === 0 ? SETTINGS_PATH : `${SETTINGS_PATH}?tab=${id}`, { retiredBy: TIDY_MENUS_RELEASE }),
    // Import sheets after Extra features, where the row still shows without scrolling sideways.
    ...(id === 'features' ? [settingsTab('import', settingsTabPath('import'), { retiredBy: TIDY_MENUS_RELEASE })] : []),
  ]),
  settingsTab('waivers', WAIVERS_PATH, { retiredBy: TIDY_MENUS_RELEASE }),
];

/** Once it is out: All settings first, then every tab in its group's order. None is taken away. */
const SETTINGS_TAB_ITEMS_GROUPED: NavItem[] = [
  settingsTab('overview', SETTINGS_PATH, { releaseId: TIDY_MENUS_RELEASE }),
  ...SETTINGS_GROUPS.flatMap((group) =>
    group.tabs.map((id) =>
      settingsTab(id, settingsTabPath(id), {
        releaseId: SETTINGS_TAB_RELEASES[id] ?? TIDY_MENUS_RELEASE,
        // Your plan shows only to studios that have an OpalSwift plan to see (PlatformPlanSection).
        ...(id === 'plan' ? { platformPlan: true } : {}),
      }),
    ),
  ),
];

const SETTINGS_TAB_ITEMS: NavItem[] = [...SETTINGS_TAB_ITEMS_BEFORE, ...SETTINGS_TAB_ITEMS_GROUPED];

/** Authenticated navigation items (flattened; grouped in the drawer) */
export const navigationConfig: NavItem[] = [
  {
    // The studio's public homepage. Not shown in the studio admin's own menu (see buildNavSections).
    path: '/',
    labelKey: 'nav.home',
    requiredRoles: [],
    sectionKey: 'browse',
  },
  {
    path: '/classes',
    labelKey: 'nav.classes',
    requiredRoles: [],
    sectionKey: 'browse',
    needs: 'teaches_classes',
  },
  {
    path: '/book',
    labelKey: 'nav.book_appointment',
    requiredRoles: [],
    sectionKey: 'browse',
    featureKey: FEATURES.scheduling.clientBooking,
    disableWhenBookingOff: true,
  },
  {
    // The studio shop's public page (beta): what the studio sells.
    path: '/shop',
    labelKey: 'nav.shop',
    requiredRoles: [],
    sectionKey: 'browse',
    needs: 'teaches_classes',
    featureKey: FEATURES.billing.studioShop,
  },
  // The studio admin's working pages: one flat menu of areas (no group to open). Each `area` is
  // one menu line; the pages in it are the tabs along the top of that area (AreaTabs). The menu
  // line opens the area's first visible page. Order = the order the work flows.
  {
    // The studio home with the setup checklist.
    path: '/admin',
    labelKey: 'nav.home',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'home',
    exact: true,
  },
  {
    path: '/admin/leads',
    labelKey: 'nav.leads',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'leads',
  },
  {
    path: '/admin/leads/get',
    labelKey: 'pages.crm.tabs.get_leads',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'leads',
    // The forms, help and Edit form pages are reached from Get leads.
    alsoActiveOn: ['/admin/leads/forms', '/admin/leads/help', '/admin/leads/form'],
  },
  {
    // The enquiry form questions and the daily email (was Settings > Leads).
    path: '/admin/leads/settings',
    labelKey: 'nav.tab.lead_settings',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'leads',
  },
  {
    path: '/admin/people',
    labelKey: 'nav.students',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'people',
  },
  {
    path: '/admin/people/families',
    labelKey: 'nav.families',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'people',
    // Family accounts (parents pay for children) are a switch; other studios work from Clients.
    needs: 'family_accounts',
  },
  {
    // Notifications: emails to clients, parents or leads, their delivery history, and the
    // automatic class emails. A tab of People, for every studio (the record of messages is
    // an essential feature, so it is always on).
    path: '/admin/people/notifications',
    labelKey: 'nav.notifications',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'people',
    featureKey: FEATURES.comms.logging,
    retiredBy: TIDY_MENUS_RELEASE,
  },
  {
    // The same page, called Messages (owner, 26 Dec 2026): it is where emails are written and
    // their history kept, not alerts.
    path: '/admin/people/notifications',
    labelKey: 'nav.messages',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'people',
    featureKey: FEATURES.comms.logging,
    releaseId: TIDY_MENUS_RELEASE,
  },
  {
    // The Import page (owner, 27 and 28 Dec 2026): one page, a tab of Clients, Finance and Settings,
    // lit in the one the studio came from (?kind=, ?from=).
    path: importPath('clients'),
    labelKey: 'import_page.nav_title',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'people',
    releaseId: 'magic_import',
  },
  {
    path: '/admin/classes',
    labelKey: 'nav.classes',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'classes',
    needs: 'teaches_classes',
  },
  {
    path: '/admin/classes/levels',
    needs: 'teaches_classes',
    featureKey: FEATURES.offerings.structure,
    labelKey: 'nav.levels',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'classes',
    moduleKey: 'categories',
  },
  {
    path: '/admin/classes/seasons',
    needs: 'teaches_classes',
    featureKey: FEATURES.offerings.structure,
    labelKey: 'nav.terms',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'classes',
    moduleKey: 'scheduling',
  },
  {
    path: '/admin/classes/teachers',
    needs: 'teaches_classes',
    labelKey: 'nav.teachers',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'classes',
  },
  {
    // Class cards (was a Settings tab).
    path: '/admin/classes/cards',
    needs: 'teaches_classes',
    labelKey: 'settings.tabs.class_cards',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'classes',
  },
  {
    // Health fund apps (owner, 22 Dec 2026): only for studios that answered "Sports or fitness".
    path: '/admin/classes/health-funds',
    needs: 'teaches_classes',
    labelKey: 'health_fund.settings.title',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'classes',
    featureKey: FEATURES.offerings.healthFundApps,
    releaseId: 'health_fund_apps',
  },
  {
    path: '/admin/projects',
    labelKey: 'nav.jobs',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'projects',
    needs: 'project',
  },
  {
    path: '/admin/projects/quotes',
    labelKey: 'nav.quotes',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'projects',
    needs: 'project',
  },
  {
    // Bookings, for every studio (owner, 13 Nov 2026): Packages first, so a package can be added
    // straight away with no settings; Projects (quotes) and Appointments (time slots) sell them.
    path: '/admin/bookings/packages',
    labelKey: 'nav.booking_services',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'bookings',
    anyFeatureKeys: [FEATURES.billing.quotes, FEATURES.scheduling.adminBooking],
  },
  {
    // The Diary: booked shoots and appointments, requests to confirm, days off, Google Calendar,
    // and (Appointments only) the booking hours, folded. Replaces Calendar and Availability.
    path: '/admin/bookings/diary',
    labelKey: 'nav.tab.diary',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'bookings',
    anyFeatureKeys: [FEATURES.billing.quotes, FEATURES.scheduling.clientBooking],
  },
  {
    // The photo shop: each shoot's photos sold privately to that shoot's client (beta).
    path: '/admin/shop/photos',
    labelKey: 'nav.photo_shop',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'shop',
    needs: 'project',
    featureKey: FEATURES.billing.photoShop,
  },
  {
    // The studio shop: uniforms and items families buy, collected at the studio (beta).
    path: '/admin/shop/studio',
    labelKey: 'nav.tab.studio_shop',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'shop',
    needs: 'teaches_classes',
    featureKey: FEATURES.billing.studioShop,
  },
  {
    path: '/admin/finance',
    labelKey: 'nav.tab.overview',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'finance',
  },
  {
    // What clients owe, client by client (owner, 16 Dec 2026). Every studio.
    path: '/admin/finance/owed',
    labelKey: 'owed.title',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'finance',
    releaseId: 'owed_to_you',
  },
  {
    path: '/admin/finance/payments',
    labelKey: 'finance.payments.title',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'finance',
  },
  {
    // Receipts (owner, 29 Dec 2026, choice B): every receipt made, found, opened and downloaded.
    path: '/admin/finance/receipts',
    labelKey: 'finance.receipts_page.title',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'finance',
    releaseId: 'receipts_page',
  },
  // Daily pages first, set-once pages last (owner, 26 Dec 2026).
  {
    path: '/admin/finance/expenses',
    labelKey: 'finance.expenses.title',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'finance',
  },
  {
    // Discounts: per-client discounts and coupon codes for every sale; studios with classes
    // also get sibling, extra class and early bird. Own switch, on for every studio.
    path: '/admin/finance/discounts',
    featureKey: FEATURES.billing.discounts,
    labelKey: 'settings.tabs.discounts',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'finance',
  },
  {
    // Receipt settings (owner, 29 Dec 2026: "a receipt settings tab in finance"): when a receipt is
    // made, who gets it, and what its comment starts with. Every studio that makes receipts here.
    path: '/admin/finance/receipt-settings',
    labelKey: 'finance.receipt_settings.title',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'finance',
    releaseId: 'receipt_settings',
  },
  {
    // The same Import page as in Clients: Finance's only import tab (owner, 28 Dec 2026).
    path: importPath('money'),
    labelKey: 'import_page.nav_title',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'finance',
    releaseId: 'magic_import',
  },
  {
    // Old payments in their own tab, beside Import sheets (owner, 29 Dec 2026): receipts for the
    // payments from the studio's sheets, the same list as Payments › Receipts › Imported. Shown
    // while imported payments wait for a receipt, with that number on it; the address always works.
    path: '/admin/finance/old-payments',
    labelKey: 'nav.tab.old_payments',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'finance',
    releaseId: 'old_payments_tab',
    onlyWith: 'imported_payments',
  },
  {
    path: '/admin/finance/expenses/categories',
    labelKey: 'finance.categories.title',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'finance',
  },
  {
    path: '/admin/finance/accounts',
    labelKey: 'nav.billing',
    // Payers are shown on each family's page once "one_families_list" is out (audit C2).
    retiredBy: 'one_families_list',
    featureKey: FEATURES.people.families,
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'finance',
  },
  ...SETTINGS_TAB_ITEMS,
  {
    path: '/admin/settings/bundled-payments',
    labelKey: 'settings.bundled.nav_title',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'settings',
    tenantFilter: 'bundled',
    // Class-billing provider setup; still linked from the Settings hub.
    needs: 'teaches_classes',
  },
  {
    path: '/admin/settings/payments',
    labelKey: 'settings.payments.title',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'settings',
    tenantFilter: 'split',
    /** Stripe dormant — split payment settings only when feature re-enabled (or mock via override). */
    featureKey: FEATURES.billing.stripe,
  },
  {
    path: '/admin/settings/invoicing',
    labelKey: 'settings.invoicing.title',
    requiredRoles: ['tenant_admin'],
    sectionKey: 'main',
    area: 'settings',
    tenantFilter: 'split',
    featureKey: FEATURES.billing.stripe,
  },
  {
    // The platform home lists the studios; on a studio host "/" is the studio's own home.
    path: '/',
    labelKey: 'nav.platform_studios',
    requiredRoles: ['super_admin'],
    sectionKey: 'platform',
    withoutStudioOnly: true,
  },
  {
    path: '/platform/onboard',
    labelKey: 'nav.platform_onboard',
    requiredRoles: ['super_admin'],
    sectionKey: 'platform',
  },
  {
    path: '/platform/features',
    labelKey: 'nav.platform_features',
    requiredRoles: ['super_admin'],
    sectionKey: 'platform',
  },
  {
    path: '/platform/emails',
    labelKey: 'nav.platform_emails',
    requiredRoles: ['super_admin'],
    sectionKey: 'platform',
  },
  {
    path: '/platform/feedback',
    labelKey: 'nav.platform_feedback',
    requiredRoles: ['super_admin'],
    sectionKey: 'platform',
  },
  {
    path: '/platform/skins',
    labelKey: 'nav.platform_skins',
    requiredRoles: ['super_admin'],
    sectionKey: 'platform',
  },
  {
    path: CLIENT_PORTAL_PATH,
    labelKey: 'nav.my_account',
    requiredRoles: [...PARENT_ROLE_NAMES],
    sectionKey: 'portal',
  },
  {
    path: '/dashboard/student',
    labelKey: 'nav.student_dashboard',
    requiredRoles: ['student', 'adult_student'],
    sectionKey: 'learning',
  },
  {
    path: '/teach',
    labelKey: 'nav.my_classes',
    requiredRoles: ['staff'],
    sectionKey: 'teaching',
  },
];

/** Unauthenticated navigation items */
export const publicNavigationConfig: NavItem[] = [
  {
    // The studio's public homepage. Not shown in the studio admin's own menu (see buildNavSections).
    path: '/',
    labelKey: 'nav.home',
    requiredRoles: [],
    sectionKey: 'browse',
  },
  {
    path: '/classes',
    labelKey: 'nav.classes',
    requiredRoles: [],
    sectionKey: 'browse',
    needs: 'teaches_classes',
  },
  {
    path: '/book',
    labelKey: 'nav.book_appointment',
    requiredRoles: [],
    sectionKey: 'browse',
    featureKey: FEATURES.scheduling.clientBooking,
    disableWhenBookingOff: true,
  },
  {
    // The studio shop's public page (beta): what the studio sells.
    path: '/shop',
    labelKey: 'nav.shop',
    requiredRoles: [],
    sectionKey: 'browse',
    needs: 'teaches_classes',
    featureKey: FEATURES.billing.studioShop,
  },
  {
    path: '/login',
    labelKey: 'nav.login',
    requiredRoles: [],
    sectionKey: 'browse',
    worksWithoutStudio: true,
  },
  {
    path: '/signup',
    labelKey: 'nav.signup',
    requiredRoles: [],
    sectionKey: 'browse',
    worksWithoutStudio: true,
  },
];

const SECTION_ORDER: NavSectionKey[] = [
  'browse',
  'main',
  'platform',
  'teaching',
  'portal',
  'learning',
];

/** Profile visibility: an item with `needs` shows only when the studio's profile has it. */
export function matchesProfile(item: NavItem, profile: StudioProfile | null | undefined): boolean {
  if (!item.needs) return true;
  return profileHasGate(profile ?? EXISTING_STUDIO_PROFILE, item.needs);
}

export function matchesTenantFilter(
  item: NavItem,
  tenant: NavTenantContext | null | undefined,
): boolean {
  if (!item.tenantFilter) return true;
  switch (item.tenantFilter) {
    case 'bundled':
      return tenantUsesBundledPayments(tenant);
    case 'split':
      return tenantUsesSplitProviders(tenant);
    default:
      return true;
  }
}

/**
 * Check if a user (with given roles) can access a route.
 */
export function canAccessRoute(userRoles: string[], requiredRoles: string[]): boolean {
  if (requiredRoles.length === 0) {
    return true;
  }
  return userRoles.some((role) => requiredRoles.includes(role));
}

/**
 * Longest-prefix match so hub routes (e.g. /admin/finance) are not active on sub-pages.
 */
export function resolveActiveNavPath(pathname: string, items: NavItem[], search = ''): string | null {
  // Without a studio, "/" is the platform home (its own menu item).
  if (pathname === '/' && items.some((item) => item.path === '/')) {
    return '/';
  }
  if (pathname === '/') {
    // The studio homepage is its own menu item (Home).
    return items.some((item) => item.path === '/') ? '/' : null;
  }
  if (pathname === '/classes') {
    return '/classes';
  }

  let best: string | null = null;
  let bestLength = -1;
  for (const item of items) {
    const base = basePath(item.path);
    if (pathname === base || (!item.exact && pathname.startsWith(`${base}/`))) {
      // A tie goes to the page whose ?query names this address's (Import, from Clients, Finance or Settings).
      if (base.length > bestLength || (base.length === bestLength && best && !queryMatches(best, search) && queryMatches(item.path, search))) {
        best = item.path;
        bestLength = base.length;
      }
    }
  }
  return best;
}

/** The path without its ?query (settings tabs share one page). */
export function basePath(path: string): string {
  const q = path.indexOf('?');
  return q === -1 ? path : path.slice(0, q);
}

/**
 * True when a menu path's ?query names this address's query (Import is a tab of Clients, Finance
 * and Settings, `?kind=clients` / `?kind=money` / `?from=settings`): the menu shows the one the
 * studio came from.
 */
export function queryMatches(path: string, search: string): boolean {
  const q = path.indexOf('?');
  if (q === -1) return false;
  const want = new URLSearchParams(path.slice(q + 1));
  const have = new URLSearchParams(search);
  return [...want.entries()].every(([key, value]) => have.get(key) === value);
}

function matchesPath(pathname: string, path: string): number {
  const base = basePath(path);
  return pathname === base || pathname.startsWith(`${base}/`) ? base.length : -1;
}

/**
 * The tab (page) of an area that the current address belongs to: the longest matching page, its
 * `alsoActiveOn` pages, and for pages that differ only by ?tab= the one naming the current tab
 * (or the plain one when the address names none, or a tab not in the list).
 */
export function resolveActiveTab(
  pathname: string,
  search: string,
  items: NavItem[],
): NavItem | null {
  let best: NavItem[] = [];
  let bestLength = -1;
  for (const item of items) {
    const lengths = [item.path, ...(item.alsoActiveOn ?? [])].map((p) =>
      item.exact && p === item.path ? (pathname === basePath(p) ? p.length : -1) : matchesPath(pathname, p),
    );
    const length = Math.max(...lengths);
    if (length < 0) continue;
    if (length > bestLength) {
      best = [item];
      bestLength = length;
    } else if (length === bestLength) {
      best.push(item);
    }
  }
  if (best.length <= 1) return best[0] ?? null;
  const tab = new URLSearchParams(search).get('tab');
  const named = best.find((item) => (tab && item.path.endsWith(`?tab=${tab}`)) || queryMatches(item.path, search));
  return named ?? best.find((item) => !item.path.includes('?')) ?? best[0];
}

/** One line of the menu: an area (its pages become tabs) or a single page. */
export interface NavEntry {
  key: string;
  /** Where the line goes: the area's first visible page. */
  path: string;
  area?: NavAreaKey;
  items: NavItem[];
}

/** Turn a section's pages into menu lines, one per area, in the order the areas first appear. */
/**
 * One place for project work (owner, 13 Nov 2026): when the studio has a Projects line (e.g. a
 * photographer's Shoots), its Diary and Packages become tabs of that line, in the order
 * Shoots, Diary, Packages, Quotes, and there is no separate Bookings line. Appointment businesses
 * without Projects keep Bookings.
 */
const PAGE_HINTS: Record<string, string> = {
  '/admin/leads': 'leads',
  '/admin/leads/get': 'lead_forms',
  '/admin/leads/settings': 'lead_settings',
  '/admin/people': 'people',
  '/admin/people/families': 'families',
  '/admin/people/notifications': 'notifications',
  '/admin/classes': 'classes',
  '/admin/classes/levels': 'levels',
  '/admin/classes/seasons': 'seasons',
  '/admin/classes/teachers': 'teachers',
  '/admin/classes/cards': 'class_cards',
  '/admin/classes/health-funds': 'health_funds',
  '/admin/projects': 'projects',
  '/admin/bookings/diary': 'diary',
  '/admin/bookings/packages': 'packages',
  '/admin/projects/quotes': 'quotes',
  '/admin/shop/photos': 'photo_shop',
  '/admin/shop/studio': 'studio_shop',
  '/admin/finance': 'finance',
  '/admin/finance/owed': 'owed',
  '/admin/finance/payments': 'payments',
  '/admin/finance/receipts': 'receipts',
  '/admin/finance/old-payments': 'old_payments',
  '/admin/finance/discounts': 'discounts',
  '/admin/finance/receipt-settings': 'receipt_settings',
  '/admin/finance/expenses': 'expenses',
  '/admin/finance/expenses/categories': 'expense_categories',
  '/admin/finance/accounts': 'payers',
  '/admin/settings/waivers': 'forms',
  '/admin/settings/your-columns': 'your_columns',
  [importPath('clients')]: 'import_page',
  [importPath('money')]: 'import_page',
  [IMPORT_FROM_SETTINGS_PATH]: 'import_page',
  '/admin/settings/bundled-payments': 'payment_setup',
  '/admin/settings/payments': 'payment_setup',
  '/admin/settings/invoicing': 'payment_setup',
  '/admin/settings/setup-offer': 'setup_offer',
};

/**
 * Pages opened from a tab that keep that tab lit, and its line (one client from Students, one
 * shoot from Shoots). Every other page under an area that is not a tab and has no line of its
 * own lights no tab and shows no line, rather than borrowing the first tab's (27 Dec 2026: the
 * Import page showed under Settings › Look & logo). `:name` stands for any one part of the
 * address. A tab's `alsoActiveOn` pages count too. page-places.test.ts checks every page in the router is a tab, has its own line, is
 * listed here, or sits under no area.
 */
export const SUB_PAGES: Readonly<Record<string, string>> = {
  '/admin/people/:personId': '/admin/people',
  '/admin/people/families/:id': '/admin/people/families',
  '/admin/projects/:id': '/admin/projects',
  '/admin/projects/quotes/:id': '/admin/projects/quotes',
  '/admin/bookings/diary/settings': '/admin/bookings/diary',
};

/** Whether the page at this address is the tab itself, or a page that tab is lit for. */
export function pageBelongsToTab(pathname: string, item: NavItem): boolean {
  const base = basePath(item.path);
  return base === pathname || (item.alsoActiveOn ?? []).some((p) => basePath(p) === pathname) || subPageOwner(pathname) === base;
}

/** The tab a page is opened from, when SUB_PAGES lists it; else null. */
export function subPageOwner(pathname: string): string | null {
  const parts = pathname.split('/');
  for (const [pattern, owner] of Object.entries(SUB_PAGES)) {
    const want = pattern.split('/');
    if (want.length === parts.length && want.every((w, i) => w.startsWith(':') ? parts[i] !== '' : w === parts[i])) return owner;
  }
  return null;
}

/**
 * The one line under an area's tabs saying what the open page is for (owner, 13 Nov 2026:
 * "very clear as to what each thing is"). Returns the key under nav.hint, or null.
 */
export function navHintKey(item: NavItem): string | null {
  if (item.path.startsWith(`${SETTINGS_PATH}?tab=`)) return `nav.hint.settings_${item.path.split('=')[1]}`;
  if (item.path === SETTINGS_PATH) {
    return item.labelKey === 'settings.tabs.overview' ? 'nav.hint.settings_overview' : `nav.hint.settings_${SETTINGS_TAB_IDS[0]}`;
  }
  const id = PAGE_HINTS[item.path];
  return id ? `nav.hint.${id}` : null;
}

/**
 * The line for a page that has its own line but is not one of the area's tabs (Finance ›
 * Discounts, Settings › Online payments). Null when the page is a tab, or has no line of its
 * own (a detail page such as one shoot keeps its tab's line).
 */
export function ownPageHintKey(pathname: string, activeItem: NavItem | null): string | null {
  if (activeItem && basePath(activeItem.path) === pathname) return null;
  const id = PAGE_HINTS[pathname];
  return id ? `nav.hint.${id}` : null;
}

export function foldBookingsIntoProjects(items: NavItem[]): NavItem[] {
  const projects = items.filter((item) => item.area === 'projects');
  const bookings = items.filter((item) => item.area === 'bookings');
  if (projects.length === 0 || bookings.length === 0) return items;
  const [first, ...rest] = projects;
  const diaryFirst = [...bookings].sort(
    (a, b) => Number(b.path === '/admin/bookings/diary') - Number(a.path === '/admin/bookings/diary'),
  );
  const merged = [first, ...diaryFirst.map((item) => ({ ...item, area: 'projects' as const })), ...rest];
  const out: NavItem[] = [];
  for (const item of items) {
    if (item.area === 'bookings') continue;
    if (item.area === 'projects') {
      if (item === first) out.push(...merged);
      continue;
    }
    out.push(item);
  }
  return out;
}

export function groupNavEntries(items: NavItem[]): NavEntry[] {
  const entries: NavEntry[] = [];
  const byArea = new Map<NavAreaKey, NavEntry>();
  for (const item of items) {
    if (!item.area) {
      entries.push({ key: item.path, path: item.path, items: [item] });
      continue;
    }
    const existing = byArea.get(item.area);
    if (existing) {
      existing.items.push(item);
    } else {
      const entry: NavEntry = { key: `area:${item.area}`, path: item.path, area: item.area, items: [item] };
      byArea.set(item.area, entry);
      entries.push(entry);
    }
  }
  return entries;
}

/**
 * Build grouped nav sections for the drawer, hiding empty groups.
 */
export function buildNavSections(
  items: NavItem[],
  userRoles: string[] | null,
): NavSection[] {
  const roles = userRoles ?? [];
  // A studio admin works from their own pages; the public "Browse" pages (what a client sees)
  // are not in their menu. Every other role keeps them.
  const isStudioAdmin = roles.includes('tenant_admin');
  const visibleItems = items.filter(
    (item) =>
      canAccessRoute(roles, item.requiredRoles) && !(isStudioAdmin && item.sectionKey === 'browse'),
  );

  const grouped = new Map<NavSectionKey, NavItem[]>();
  for (const item of visibleItems) {
    const list = grouped.get(item.sectionKey) ?? [];
    list.push(item);
    grouped.set(item.sectionKey, list);
  }

  return SECTION_ORDER.filter((key) => grouped.has(key)).map((sectionKey) => ({
    sectionKey,
    labelKey: SECTION_LABELS[sectionKey],
    items: grouped.get(sectionKey)!,
  }));
}
