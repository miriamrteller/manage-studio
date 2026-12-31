import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { basePath, groupNavEntries, queryMatches, navHintKey, ownPageHintKey, pageBelongsToTab, resolveActiveTab, SETTINGS_PATH, TIDY_MENUS_RELEASE } from './navigationConfig';
import { useVisibleNav } from './useVisibleNav';
import { TOP_TAB_LIST_CLASS, TOP_TAB_STICKY_CLASS, topTabClass } from '@/components/ui/tabs';

/** The open page's menu area and tab, when that area shows a row of tabs (two or more pages). */
function useOpenArea() {
  const { pathname, search } = useLocation();
  const { sections } = useVisibleNav();
  const entries = sections.flatMap((section) => groupNavEntries(section.items)).filter((e) => e.area);
  let found: { entry: (typeof entries)[number]; activePath: string } | null = null;
  for (const entry of entries) {
    const tab = resolveActiveTab(pathname, search, entry.items);
    if (!tab) continue;
    // A tie goes to the area whose page names this address's ?query (Import, from Clients or Finance).
    const better =
      !found ||
      basePath(tab.path).length > basePath(found.activePath).length ||
      (basePath(tab.path).length === basePath(found.activePath).length &&
        !queryMatches(found.activePath, search) &&
        queryMatches(tab.path, search));
    if (better) {
      found = { entry, activePath: tab.path };
    }
  }
  return found && found.entry.items.length >= 2 ? found : null;
}

/** True when the open page's menu area shows its row of tabs (AppLayout passes it to pages' Tabs). */
export function useAreaRowShown(): boolean {
  return useOpenArea() !== null;
}

/**
 * The tabs along the top of an area's pages (owner, 13 Nov 2026: no submenus; each area is one
 * menu line and its pages are tabs). Shows only when the area has two or more pages for this
 * studio. Each tab is a link to its own page, so it can be bookmarked and opened in a new tab.
 */
export function AreaTabs() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { navLabel, entryLabel, tabCount } = useVisibleNav();
  const tidyMenus = useIsReleased()(TIDY_MENUS_RELEASE);
  const found = useOpenArea();
  if (!found) return null;
  const { entry, activePath } = found;
  // Only the tab itself, or a page that tab is opened from, lights it. Any other page under the
  // area lights no tab and borrows no line (27 Dec 2026: Import showed under Look & logo).
  const activeItem = entry.items.find((item) => item.path === activePath && pageBelongsToTab(pathname, item));
  // One line saying what the open page is for (owner, 13 Nov 2026).
  // A page reached from inside an area but not one of its tabs (Finance › Discounts) gets its
  // own line, and no tab is shown as open.
  const ownHintKey = ownPageHintKey(pathname, activeItem ?? null);
  const hintKey = ownHintKey ?? (activeItem ? navHintKey(activeItem) : null);

  // Title first, then its line, then the tabs (owner, 26 Dec 2026), on the tab pages themselves.
  // A page reached from a tab (one client, one shoot) keeps its own title.
  const onTabPage = !!activeItem && !ownHintKey && basePath(activeItem.path) === pathname;
  const ownsTitle = tidyMenus && onTabPage;
  // The area's first tab is titled with the area's name (Finance, Settings); the others with their own.
  const title = activeItem && activeItem === entry.items[0] ? entryLabel(entry) : activeItem ? navLabel(activeItem) : '';
  // On a phone, All settings lists every tab in its groups, so the tab row would say it twice.
  const overview = tidyMenus && activeItem?.path === SETTINGS_PATH && activeItem.labelKey === 'settings.tabs.overview';

  const hintLine = hintKey ? <p className="mt-1 text-sm text-muted-foreground">{t(hintKey)}</p> : null;

  return (
    <>
    {ownsTitle && (
      // data-owns-title: the page's own <h1> steps aside (index.css), so the title shows once.
      <div className="area-head mb-4" data-owns-title="">
        <h1 className="text-2xl font-semibold text-[--text-primary]">{title}</h1>
        {hintLine}
      </div>
    )}
    {/* The tabs stay in view under the header while the page scrolls (owner, 13 Dec 2026:
        "all the tabs must be made visible always"). A direct child of <main>, so it can stick
        for the whole page. */}
    <div
      className={cn(
        TOP_TAB_STICKY_CLASS,
        '-mt-2 -mx-4 px-4 md:-mx-8 md:px-8 lg:-mx-12 lg:px-12 xl:-mx-24 xl:px-24',
        overview && 'hidden md:block',
      )}
    >
    <nav
      aria-label={t('nav.area_tabs', { area: entryLabel(entry) })}
      // On a phone the tabs wrap onto a second line, so every tab's whole name shows (owner,
      // 26 Dec 2026); a wide screen keeps one row, scrolling only sideways. overflow-x on its own
      // makes the row scroll up and down too, and Windows then draws a small up/down scrollbar.
      className={TOP_TAB_LIST_CLASS}
    >
      {entry.items.map((item) => {
        const active = !ownHintKey && item.path === activePath;
        return (
          <Link
            key={item.path}
            to={item.path}
            aria-current={active ? 'page' : undefined}
            className={topTabClass(active)}
          >
            {navLabel(item)}
            {tabCount(item) !== null && (
              <span className="ms-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-primary/10 px-1.5 text-xs font-semibold text-primary">
                <span aria-hidden>{tabCount(item)}</span>
                <span className="sr-only">{t('nav.tab.waiting_count', { count: tabCount(item) ?? 0 })}</span>
              </span>
            )}
          </Link>
        );
      })}
    </nav>
    </div>
    {ownsTitle ? (
      <div className="mb-6" aria-hidden />
    ) : hintKey ? (
      <p className="mt-2 mb-6 text-sm text-muted-foreground">{t(hintKey)}</p>
    ) : (
      <div className="mb-6" aria-hidden />
    )}
    </>
  );
}
