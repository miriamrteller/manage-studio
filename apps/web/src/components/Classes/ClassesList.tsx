import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { FEATURES } from '@shared/index';
import { useClasses } from '@/features/classes/hooks';
import { useTenant } from '@/hooks/useTenant';
import { useEntityLabels } from '@/hooks/useEntityLabels';
import { ClassCard, EmptyState } from '@/components/shared';
import { PublicScheduleCalendar } from '@/features/scheduling/components/PublicScheduleCalendar';
import { cn } from '@/lib/utils';
import type { PublicOffering } from '@/schemas';
import { currencyOf } from '@shared/currency';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { formatClassAgeRange } from '@/features/classes/lib/formatClassAgeRange';
import { queryKeys } from '@/lib/queryKeys';

/** Classes by age, youngest first; classes with no age last (audit C19). */
function groupByAge(offerings: PublicOffering[], label: (o: PublicOffering) => string | null) {
  const groups = new Map<string, { label: string | null; min: number; items: PublicOffering[] }>();
  for (const o of offerings) {
    const key = `${o.min_age ?? ''}-${o.max_age ?? ''}`;
    const group = groups.get(key) ?? { label: label(o), min: o.min_age ?? o.max_age ?? Number.MAX_SAFE_INTEGER, items: [] };
    group.items.push(o);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => a.min - b.min);
}

type ClassesView = 'calendar' | 'list';

/**
 * ClassesList: Smart component for public classes listing
 * - Fetches tenant config to apply branding (currency, etc.)
 * - Fetches classes using useClasses hook
 * - Manages loading/error/empty states
 * - Delegates card rendering to ClassCard (presentational)
 *
 * When the tenant has the scheduling calendar feature enabled, a calendar view
 * is shown by default (the primary way clients browse the timetable), with a
 * toggle to the card/list view. Without the feature, only the list is shown.
 *
 * WCAG:
 * - Semantic list structure (role="list")
 * - Loading state with role="status"
 * - Error state with role="alert"
 * - Empty state messaging
 */

export function ClassesList() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const navigate = useNavigate();
  const { classLabels } = useEntityLabels();
  const { classes, isLoading, error } = useClasses();

  const calendarEnabled = tenant?.enabled_features?.includes(FEATURES.scheduling.calendarView) ?? false;
  const [view, setView] = useState<ClassesView>('calendar');

  const allOfferings = useMemo(() => (classes as PublicOffering[]) ?? [], [classes]);
  // A class link the studio emailed (?class=<id>,<id>): just the classes it chose, as cards,
  // with a way to see every class.
  const [searchParams, setSearchParams] = useSearchParams();
  const chosenIds = useMemo(
    () => (searchParams.get('class') ?? '').split(',').map((id) => id.trim()).filter(Boolean),
    [searchParams],
  );
  const chosen = useMemo(
    () => allOfferings.filter((o) => chosenIds.includes(o.id)),
    [allOfferings, chosenIds],
  );
  const showingChosen = chosen.length > 0;
  const offerings = showingChosen ? chosen : allOfferings;
  const seeAll = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('class');
    setSearchParams(next);
  };
  const activeView: ClassesView = calendarEnabled && !showingChosen ? view : 'list';

  // Grouped by age, places left on each class, the address once (audit C19).
  const placesShown = useIsReleased()('class_places_left');
  const subdomain = tenant?.subdomain ?? '';
  const placesQuery = useQuery({
    queryKey: queryKeys.publicClassPlaces(subdomain),
    enabled: placesShown && !!subdomain,
    queryFn: async () => {
      const { data, error: placesError } = await supabase.rpc('get_public_class_places', { p_subdomain: subdomain });
      if (placesError) throw placesError;
      const rows = (data ?? []) as Array<{ offering_id: string; places_left: number }>;
      return new Map<string, number>(rows.map((row) => [row.offering_id, row.places_left]));
    },
  });
  const locations = new Set(offerings.map((o) => o.location?.trim()).filter(Boolean));
  const sharedLocation = placesShown && locations.size === 1 && offerings.every((o) => o.location?.trim()) ? [...locations][0] : null;
  const ageGroups = placesShown ? groupByAge(offerings, (o) => formatClassAgeRange(t, o.min_age, o.max_age)) : null;
  const card = (classItem: PublicOffering) => (
    <ClassCard
      class={classItem}
      currency={currencyOf(tenant?.currency)}
      placesLeft={placesQuery.data?.get(classItem.id)}
      hideLocation={!!sharedLocation}
    />
  );

  return (
    <section>
      <div className="flex items-center justify-between gap-4 mb-6 flex-wrap">
        {/* Always render a single <h1> for page hierarchy, even in empty state */}
        <h1 className="text-2xl font-bold">{classLabels.plural}</h1>

        {showingChosen && (
          <button type="button" className="underline text-sm" onClick={seeAll}>
            {t('pages.classes.see_all_classes')}
          </button>
        )}

        {calendarEnabled && !showingChosen && (
          <div
            role="group"
            aria-label={t('pages.classes.view_toggle_label')}
            className="inline-flex rounded-lg border border-gray-300 overflow-hidden"
          >
            <ViewToggleButton
              active={activeView === 'calendar'}
              onClick={() => setView('calendar')}
            >
              {t('pages.classes.view_calendar')}
            </ViewToggleButton>
            <ViewToggleButton active={activeView === 'list'} onClick={() => setView('list')}>
              {t('pages.classes.view_list')}
            </ViewToggleButton>
          </div>
        )}
      </div>

      {/* Loading state */}
      {isLoading && (
        <div role="status" aria-live="polite" className="p-4">
          {t('common.loading')}
        </div>
      )}

      {/* Error state */}
      {error && (
        <div role="alert" className="p-4 text-red-500">
          {t('errors.failed_to_load_classes')}
        </div>
      )}

      {/* Calendar view: client-facing timetable with details popover */}
      {!error && !isLoading && activeView === 'calendar' && (
        <PublicScheduleCalendar offerings={offerings} />
      )}

      {/* Empty state: accessible, positive message with action */}
      {!error && !isLoading && activeView === 'list' && !offerings.length && (
        <EmptyState
          title={t('pages.classes.no_classes_title', { entity: classLabels.plural })}
          message={t('pages.classes.no_classes_message', { entity: classLabels.plural.toLowerCase() })}
          actionLabel={t('pages.home.cta_enquiry')}
          onAction={() => navigate('/inquire')}
        />
      )}

      {/* List view: render classes as cards */}
      {!error && !isLoading && activeView === 'list' && offerings.length > 0 && sharedLocation && (
        <p className="mb-4 text-sm text-gray-700">
          <span className="font-semibold">{t('pages.classes.location')}:</span> {sharedLocation}
        </p>
      )}
      {!error && !isLoading && activeView === 'list' && offerings.length > 0 && !ageGroups && (
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {offerings.map((classItem) => (
            <li key={classItem.id}>{card(classItem)}</li>
          ))}
        </ul>
      )}
      {!error && !isLoading && activeView === 'list' && offerings.length > 0 && ageGroups && (
        <div className="space-y-8">
          {ageGroups.map((group) => (
            <section key={group.label ?? 'any'} aria-label={group.label ? t('pages.classes.ages_group', { ages: group.label }) : t('pages.classes.any_age')}>
              {ageGroups.length > 1 && (
                <h2 className="mb-3 text-lg font-semibold">
                  {group.label ? (
                    <>
                      {t('pages.classes.ages')}: <bdi dir="ltr">{group.label}</bdi>
                    </>
                  ) : (
                    t('pages.classes.any_age')
                  )}
                </h2>
              )}
              <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {group.items.map((classItem) => (
                  <li key={classItem.id}>{card(classItem)}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}

function ViewToggleButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'px-4 py-2 text-sm font-medium transition-colors',
        active ? 'bg-primary text-white' : 'bg-white text-gray-700 hover:bg-gray-50',
      )}
    >
      {children}
    </button>
  );
}
