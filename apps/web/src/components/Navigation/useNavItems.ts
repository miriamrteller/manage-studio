import { useMemo } from 'react';
import {
  buildNavSections,
  matchesTenantFilter,
  matchesProfile,
  navigationConfig,
  publicNavigationConfig,
  type NavItem,
  type NavSection,
  type NavTenantContext,
} from './navigationConfig';
import type { PresetModules, FeatureKey, StudioProfile } from '@shared/index';

export interface UseNavItemsOptions {
  userRoles: string[] | null;
  isAuthenticated: boolean;
  modules?: PresetModules;
  tenant?: NavTenantContext | null;
  /** When provided, items with a featureKey are hidden unless the feature is enabled. */
  hasFeature?: (key: FeatureKey) => boolean;
  /** The studio's payment flow and switches; hides pages the studio does not use. */
  profile?: StudioProfile | null;
  /**
   * False when there is no studio (app.opalswift.com): signed-in users then see only
   * platform items, since studio pages have nothing to show. Defaults to true.
   */
  hasStudio?: boolean;
  /** When provided, items with a releaseId are hidden until the feature is out for the studio. */
  isReleased?: (id: string) => boolean;
  /** Whether the studio sees its OpalSwift plan; items marked platformPlan show only then. */
  showsPlan?: boolean;
  /** Whether the studio has the records a page lists (onlyWith); omitted = it has. */
  hasRecords?: (what: NonNullable<NavItem['onlyWith']>) => boolean;
}

interface UseNavItemsResult {
  sections: NavSection[];
  isAuthenticated: boolean;
}

export function useNavItems({
  userRoles,
  isAuthenticated,
  modules,
  tenant,
  hasFeature,
  profile,
  hasStudio = true,
  isReleased,
  showsPlan = false,
  hasRecords,
}: UseNavItemsOptions): UseNavItemsResult {
  const sections = useMemo(() => {
    const allItems = isAuthenticated ? navigationConfig : publicNavigationConfig;
    const items = allItems.filter(
      (item) =>
        (item.moduleKey === undefined || modules?.[item.moduleKey] !== false) &&
        (item.featureKey === undefined || hasFeature === undefined || hasFeature(item.featureKey)) &&
        (item.anyFeatureKeys === undefined ||
          hasFeature === undefined ||
          item.anyFeatureKeys.some((key) => hasFeature(key))) &&
        (item.releaseId === undefined || isReleased === undefined || isReleased(item.releaseId)) &&
        (item.retiredBy === undefined || isReleased === undefined || !isReleased(item.retiredBy)) &&
        (!item.platformPlan || showsPlan) &&
        (item.onlyWith === undefined || hasRecords === undefined || hasRecords(item.onlyWith)) &&
        matchesTenantFilter(item, tenant) &&
        matchesProfile(item, profile) &&
        // Platform pages are for the OpalSwift HQ address only, never a studio's menu,
        // even when the platform owner also has a studio role there (as on the dev website).
        (hasStudio
          ? !item.withoutStudioOnly && item.sectionKey !== 'platform'
          : isAuthenticated
            ? item.sectionKey === 'platform'
            : !!item.worksWithoutStudio),
    );
    return buildNavSections(items, isAuthenticated ? userRoles : []);
  }, [userRoles, isAuthenticated, modules, tenant, hasFeature, profile, hasStudio, isReleased, showsPlan, hasRecords]);

  return { sections, isAuthenticated };
}
