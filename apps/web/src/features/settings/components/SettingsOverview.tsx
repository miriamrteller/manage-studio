import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useVisibleNav } from '@/components/Navigation/useVisibleNav';
import { IMPORT_PAGE_PATH } from '@/lib/importPath';
import { navHintKey, SETTINGS_GROUPS, SETTINGS_PATH, settingsTabPath } from '@/components/Navigation/navigationConfig';

/**
 * "All settings" (owner, 26 Dec 2026): where Settings opens. Every Settings tab in four groups,
 * each with its one line, so a studio finds a setting by what it is for. Built from the same menu
 * config as the tabs, so the two always match: a tab this studio doesn't have isn't listed.
 */
export function SettingsOverview() {
  const { t, i18n } = useTranslation();
  const { sections, navLabel, vertical } = useVisibleNav();
  const tabs = sections.flatMap((section) => section.items).filter((item) => item.area === 'settings');
  const pathFor = settingsTabPath;
  const Arrow = i18n.dir() === 'rtl' ? ChevronLeft : ChevronRight;
  // Any other Settings page (the payment provider set-up pages) goes under Getting paid, so
  // nothing in Settings is left off this page.
  const grouped = new Set<string>([SETTINGS_PATH, ...SETTINGS_GROUPS.flatMap((g) => g.tabs.map(pathFor))]);
  const others = tabs.filter((item) => !grouped.has(item.path));

  return (
    <div className="grid gap-6 md:grid-cols-2">
      {SETTINGS_GROUPS.map((group) => {
        const items = group.tabs
          .map((id) => tabs.find((item) => item.path === pathFor(id)))
          .filter((item): item is NonNullable<typeof item> => !!item)
          .concat(group.id === 'paid' ? others : []);
        if (items.length === 0) return null;
        return (
          <section key={group.id} aria-labelledby={`settings-group-${group.id}`}>
            <h2 id={`settings-group-${group.id}`} className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              {t(`settings.groups.${group.id}`)}
            </h2>
            <ul className="overflow-hidden rounded-lg border border-border bg-white">
              {items.map((item) => {
                const hint = navHintKey(item, vertical);
                return (
                  <li key={item.path} className="border-t border-border first:border-t-0">
                    <Link
                      to={item.path}
                      className="flex items-center gap-3 px-4 py-3 hover:bg-muted focus-visible:outline-2 outline-offset-[-2px]"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium text-foreground">{navLabel(item)}</span>
                        {hint && <span className="block text-sm text-muted-foreground">{t(hint)}</span>}
                      </span>
                      <Arrow size={18} aria-hidden className="shrink-0 text-muted-foreground" />
                    </Link>
                  </li>
                );
              })}
              {group.id === 'business' && (
                // One more way in to the Import page; its home is Clients and Finance (owner, 27 Dec 2026).
                <li className="border-t border-border first:border-t-0">
                  <Link
                    to={IMPORT_PAGE_PATH}
                    className="flex items-center gap-3 px-4 py-3 hover:bg-muted focus-visible:outline-2 outline-offset-[-2px]"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-foreground">{t('import_page.nav_title')}</span>
                      <span className="block text-sm text-muted-foreground">{t('nav.hint.import_page')}</span>
                    </span>
                    <Arrow size={18} aria-hidden className="shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              )}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
