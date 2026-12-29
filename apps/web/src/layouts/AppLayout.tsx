import { ReactNode, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { useCurrentUser } from '../hooks/useCurrentUser';
import { useTenant } from '../hooks/useTenant';
import {
  AppHeader,
  AreaTabs,
  useAreaRowShown,
  NavDrawer,
  NavDrawerProvider,
  useNavDrawer,
} from '../components/Navigation';
import { cn } from '../lib/utils';
import { AreaRowShownContext } from '@/components/ui/tabs';
import { MAIN_ID, SkipLink } from '../components/SkipLink';
import { PageName } from '../components/PageName';
import { FocusKeeper } from '../components/FocusKeeper';
import { LegalFooterLinks } from '../components/LegalFooterLinks';
import { PoweredByOpalSwift } from '../components/PoweredByOpalSwift';
import { AssistantProvider } from '@/features/assistant/AssistantContext';
import { WhatsNewProvider } from '@/features/whats-new/WhatsNewContext';
import { WhatsNewBar } from '@/features/whats-new/WhatsNewBar';
import { JustRecordedReceipt } from '@/features/receipts/JustRecordedReceipt';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { CALMER_LOOK_RELEASE } from '@/lib/calmerLook';
import { ReportProblemProvider } from '../components/ReportProblem';
import { currentStudioDisplayName } from '../lib/studioDisplayName';

const PUBLIC_PATHS = new Set(['/', '/classes', '/shop', '/login', '/signup', '/enrol']);

function isPublicRoute(pathname: string): boolean {
  return (
    PUBLIC_PATHS.has(pathname) ||
    pathname.startsWith('/auth/') ||
    pathname.startsWith('/enrol/pay/') ||
    pathname.startsWith('/enrol/return/') ||
    pathname.startsWith('/legal/') ||
    pathname.startsWith('/unsubscribe/')
  );
}

/** The studio's own working pages (admin, teacher), where "Powered by OpalSwift" isn't shown. */
export function isStudioWorkspace(pathname: string): boolean {
  return /^\/(admin|teach)(\/|$)/.test(pathname);
}

/**
 * Google Calendar and SmugMug always return to app.<root>, where the studio admin is not
 * signed in. Their callback pages carry on to the studio's own address (and guard
 * themselves there), so they must not be sent to login first.
 */
export function isIntegrationCallbackPath(pathname: string): boolean {
  return /^\/admin\/setup\/integrations\/[a-z-]+\/callback\/?$/.test(pathname);
}

function AppLayoutContent({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const { isPinned } = useNavDrawer();
  const studioName = currentStudioDisplayName(tenant);
  const { pathname, hash } = useLocation();
  const scrollColumnRef = useRef<HTMLDivElement>(null);
  // A page's own tabs become the second level when its menu area already shows a row (components/ui/tabs).
  const areaRowShown = useAreaRowShown();

  // A new page opens at the top, with its tabs in view (owner, 13 Dec 2026). The page column
  // scrolls on its own, so the browser does not reset it when the address changes. A link to a
  // place on the page (#…) and a change of ?tab= or filters keep where they are.
  useEffect(() => {
    if (hash) return;
    if (scrollColumnRef.current) scrollColumnRef.current.scrollTop = 0;
    if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
  }, [pathname, hash]);

  // The calmer look (owner, 26 Dec 2026) on the studio's own work pages: e.g. a serif-throughout
  // font pair reads in its clean body font there (index.css, html[data-studio-workspace]).
  const calmerLook = useIsReleased()(CALMER_LOOK_RELEASE);
  const workspace = calmerLook && isStudioWorkspace(pathname);
  useEffect(() => {
    const root = document.documentElement;
    if (workspace) root.setAttribute('data-studio-workspace', '');
    else root.removeAttribute('data-studio-workspace');
    return () => root.removeAttribute('data-studio-workspace');
  }, [workspace]);

  return (
    <div
      className={cn(
        'flex',
        isPinned ? 'h-dvh max-h-dvh flex-row overflow-hidden' : 'min-h-screen flex-col',
      )}
    >
      <SkipLink />
      <PageName />
      <FocusKeeper />
      <NavDrawer />

      {/* `relative` keeps absolutely placed bits of a page (e.g. the hidden file inputs on
          Settings > Legal) inside this scrolling column. Without it they hang below the
          screen, the whole window scrolls and the pinned menu slides up with blank space
          under it (owner, 1 Dec 2026). */}
      {/* Only the pinned layout scrolls this column on its own. On a phone the window scrolls:
          a column that only claims to scroll would stop the header and the page tabs from
          staying at the top (owner, 13 Dec 2026). */}
      <div
        ref={scrollColumnRef}
        className={cn('relative flex min-h-0 flex-1 flex-col min-w-0', isPinned ? 'overflow-y-auto' : 'overflow-x-clip')}
      >
        <AppHeader />

        <main
          id={MAIN_ID}
          className="flex-1 px-4 md:px-8 lg:px-12 xl:px-24 pt-6 md:pt-8 pb-6 md:pb-8"
          role="main"
        >
          {/* In the page, not over it: never covers the menu or a button (owner, 24 Dec 2026). */}
          <WhatsNewBar />
          {/* A payment just recorded with "Make it later": its receipt box (owner, 29 Dec 2026). */}
          <JustRecordedReceipt />
          <AreaTabs />
          <AreaRowShownContext.Provider value={areaRowShown}>{children}</AreaRowShownContext.Provider>
        </main>

        <footer className={`${tenant?.chrome_style === 'solid' ? 'border-t border-secondary-active bg-secondary text-on-secondary' : 'app-footer-soft'} mt-16`}>
          <div className="max-w-7xl mx-auto px-4 py-8">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <div>
                {studioName && <h2 dir="auto" className="font-bold mb-2">{studioName}</h2>}
              </div>
              <div className="space-y-3 text-sm opacity-80">
                <LegalFooterLinks />
                <p>
                  &copy; {new Date().getFullYear()}{' '}
                  {studioName && <><bdi>{studioName}</bdi>. </>}
                  {t('footer.all_rights')}
                </p>
                {/* Quotes, forms, pay and enrol pages are the studio's documents on the web:
                    each carries "Powered by OpalSwift" under the studio's own footer (owner,
                    23 Dec 2026). The studio's own admin pages don't. */}
                {!isStudioWorkspace(pathname) && <PoweredByOpalSwift />}
              </div>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}

/**
 * AppLayout: Unified layout for all pages
 * - Compact header + hamburger nav drawer (overlay or pinned)
 * - Handles loading and redirect logic
 * - Always provides <main> for accessibility
 */
export function AppLayout({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const location = useLocation();
  const { user, isLoading } = useCurrentUser();
  const navigate = useNavigate();
  const publicRoute = isPublicRoute(location.pathname);

  useEffect(() => {
    const path = window.location.pathname;
    if (!isLoading && !user && path.startsWith('/admin') && !isIntegrationCallbackPath(path)) {
      navigate('/login', { replace: true });
    }
  }, [user, isLoading, navigate]);

  if (isLoading && !publicRoute) {
    return <div className="p-4">{t('common.loading')}</div>;
  }

  return (
    <ReportProblemProvider>
      <NavDrawerProvider>
        <AssistantProvider>
          <WhatsNewProvider>
            <AppLayoutContent>{children}</AppLayoutContent>
          </WhatsNewProvider>
        </AssistantProvider>
      </NavDrawerProvider>
    </ReportProblemProvider>
  );
}
