import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { groupNavEntries, navHintKey, ownPageHintKey, resolveActiveTab } from './navigationConfig';
import { useVisibleNav } from './useVisibleNav';

/**
 * The tabs along the top of an area's pages (owner, 13 Nov 2026: no submenus; each area is one
 * menu line and its pages are tabs). Shows only when the area has two or more pages for this
 * studio. Each tab is a link to its own page, so it can be bookmarked and opened in a new tab.
 */
export function AreaTabs() {
  const { t } = useTranslation();
  const { pathname, search } = useLocation();
  const { sections, navLabel, entryLabel, vertical } = useVisibleNav();

  const entries = sections.flatMap((section) => groupNavEntries(section.items)).filter((e) => e.area);
  let found: { entry: (typeof entries)[number]; activePath: string } | null = null;
  for (const entry of entries) {
    const tab = resolveActiveTab(pathname, search, entry.items);
    if (tab && (!found || tab.path.length > found.activePath.length)) {
      found = { entry, activePath: tab.path };
    }
  }
  if (!found || found.entry.items.length < 2) return null;
  const { entry, activePath } = found;
  const activeItem = entry.items.find((item) => item.path === activePath);
  // One line saying what the open page is for (owner, 13 Nov 2026).
  // A page reached from inside an area but not one of its tabs (Finance › Discounts) gets its
  // own line, and no tab is shown as open.
  const ownHintKey = ownPageHintKey(pathname, activeItem ?? null);
  const hintKey = ownHintKey ?? (activeItem ? navHintKey(activeItem, vertical) : null);

  return (
    <>
    {/* The tabs stay in view under the header while the page scrolls (owner, 13 Dec 2026:
        "all the tabs must be made visible always"). A direct child of <main>, so it can stick
        for the whole page. */}
    <div className="area-tabs-sticky sticky top-14 z-20 -mt-2 -mx-4 px-4 md:-mx-8 md:px-8 lg:-mx-12 lg:px-12 xl:-mx-24 xl:px-24">
    <nav
      aria-label={t('nav.area_tabs', { area: entryLabel(entry) })}
      // Scrolls only sideways: overflow-x on its own makes the row scroll up and down too, and
      // Windows then draws a small up/down scrollbar (27 Dec 2026).
      className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-border"
    >
      {entry.items.map((item) => {
        const active = !ownHintKey && item.path === activePath;
        return (
          <Link
            key={item.path}
            to={item.path}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'shrink-0 whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium focus-visible:outline-2 outline-offset-2',
              active
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {navLabel(item)}
          </Link>
        );
      })}
    </nav>
    </div>
    {hintKey ? (
      <p className="mt-2 mb-6 text-sm text-muted-foreground">{t(hintKey)}</p>
    ) : (
      <div className="mb-6" aria-hidden />
    )}
    </>
  );
}
