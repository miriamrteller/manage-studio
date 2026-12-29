import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useEntityLabels } from '@/hooks/useEntityLabels';
import { useHasFeature } from '@/hooks/useHasFeature';
import { useTenantQuery } from '@/hooks/useTenant';
import { useBookingEnabled } from '@/features/scheduling/useBookingEnabled';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { useShowsPlatformPlan } from '@/features/settings/lib/platformPlanShown';
import { useOldPaymentsSummary } from '@/features/finance-admin/todo/useOldPayments';
import { useNavItems } from './useNavItems';
import { foldBookingsIntoProjects, type NavEntry, type NavItem } from './navigationConfig';
import { CLIENT_PORTAL_PATH } from '@shared/appPaths';

/**
 * The menu the signed-in person sees, with the studio's own words. Shared by the sidebar and
 * the tabs along the top of each area, so both always show the same pages.
 */
export function useVisibleNav() {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  const { labels, classLabels, modules, vertical, profile } = useEntityLabels();
  const { tenant, isLoading: tenantLoading } = useTenantQuery();
  // The same check the pages use (useHasFeature), so a tab never opens on a dead end.
  const { hasFeature: hasFeatureResolved } = useHasFeature();
  // New features show once they are out for this studio (CLAUDE.md, "New features").
  const isReleased = useIsReleased();
  const showsPlan = useShowsPlatformPlan(user?.role?.includes('tenant_admin') ?? false);
  // Pages shown only while they have something to do (owner, 29 Dec 2026: Old payment receipts
  // shows while imported payments wait for a receipt; its address works at any time).
  const oldPayments = useOldPaymentsSummary();
  const oldPaymentsWaiting = oldPayments.waiting > 0;
  const hasRecords = useCallback(
    (what: NonNullable<NavItem['onlyWith']>) => what !== 'imported_payments' || oldPaymentsWaiting,
    [oldPaymentsWaiting],
  );

  const { sections: rawSections, isAuthenticated } = useNavItems({
    userRoles: user?.role ?? null,
    isAuthenticated: Boolean(user),
    modules,
    tenant,
    hasFeature: hasFeatureResolved,
    profile,
    // No studio once the lookup is done (app.opalswift.com, or a user without one).
    hasStudio: Boolean(tenant) || tenantLoading,
    isReleased,
    showsPlan,
    hasRecords,
  });
  const sections = useMemo(
    () => rawSections.map((section) => ({ ...section, items: foldBookingsIntoProjects(section.items) })),
    [rawSections],
  );

  /** The number on a tab: what still waits there (Old payment receipts), else none. */
  const tabCount = useCallback(
    (item: NavItem): number | null =>
      item.onlyWith === 'imported_payments' && oldPayments.waiting > 0 ? oldPayments.waiting : null,
    [oldPayments.waiting],
  );

  // Grey out booking-dependent items (e.g. /book) only when we positively know
  // the tenant has booking turned off; undefined (guest/loading) leaves them on.
  const bookingEnabled = useBookingEnabled();
  const isItemDisabled = useCallback(
    (item: NavItem) => item.disableWhenBookingOff === true && bookingEnabled === false,
    [bookingEnabled],
  );

  const contactsWord =
    !profile.teachesClasses || vertical === 'photographer' || vertical === 'beautician';

  /** A page's name (menu line or tab). */
  const navLabel = useCallback(
    (item: NavItem): string => {
      switch (item.path) {
        case '/classes':
          return classLabels.plural;
        case '/admin/projects':
          return t('nav.area.projects');
        case '/admin/people':
          // A studio that does not teach classes has Clients, not Students.
          return contactsWord ? labels.contact.plural : t(item.labelKey);
        case '/admin/bookings/packages':
          return !profile.teachesClasses || vertical === 'photographer'
            ? labels.offering.plural
            : t(item.labelKey);
        case '/admin/settings/waivers':
          return vertical === 'photographer' ? t('nav.contracts') : t(item.labelKey);
        case CLIENT_PORTAL_PATH:
          // A client without classes opens their bookings page: the menu uses its title (audit C21).
          return profile.teachesClasses ? t(item.labelKey) : t('pages.client_portal.title');
        case '/admin/people/families':
          return labels.account.plural;
        case '/admin/classes/levels':
          return labels.category.plural;
        case '/admin/classes/seasons':
          return labels.season.plural;
        case '/admin/classes':
          // Always class wording (Hebrew: "שיעורים"), never a skin's word such as "Packages".
          return classLabels.plural;
        default:
          return t(item.labelKey);
      }
    },
    [t, labels, classLabels, profile.teachesClasses, vertical, contactsWord],
  );

  /** A menu line's name: the area's name, or the page's own name for a line of its own. */
  const entryLabel = useCallback(
    (entry: NavEntry): string => {
      const first = entry.items[0];
      switch (entry.area) {
        case undefined:
          return navLabel(first);
        case 'home':
          return t('nav.home');
        case 'leads':
          return t('nav.leads');
        case 'people':
          return contactsWord ? labels.contact.plural : t('nav.students');
        case 'classes':
          return classLabels.plural;
        case 'projects':
          return t('nav.area.projects');
        case 'bookings':
          return t('nav.area.bookings');
        case 'shop':
          return entry.items.length === 1 && first.path === '/admin/shop/photos'
            ? navLabel(first)
            : t('nav.shop');
        case 'finance':
          return t('nav.finance');
        case 'settings':
          return t('nav.area.settings');
        default:
          return navLabel(first);
      }
    },
    [t, navLabel, labels, classLabels, contactsWord],
  );

  return { sections, isAuthenticated, navLabel, entryLabel, tabCount, isItemDisabled, vertical, user, tenant };
}
