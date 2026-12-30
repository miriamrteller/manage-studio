import { realLoginEmail } from '@shared/studioLogin';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { HelpCircle, LogOut, MessageSquare, PanelLeftClose, PanelLeftOpen, Sparkles, Wallet, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { useReportProblem } from '@/components/ReportProblem';
import { useWhatsNew } from '@/features/whats-new/WhatsNewContext';
import { useNavDrawer } from './NavDrawerContext';
import { useLanguage } from '@/hooks/useLanguage';
import { otherLanguage } from '@shared/i18n/languages';
import { useVisibleNav } from './useVisibleNav';
import { NavDrawerMenu } from './NavDrawerMenu';
import { groupNavEntries, resolveActiveNavPath } from './navigationConfig';
import { navEntryIcon } from './navIcons';

const FOCUSABLE =
  'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

function trapFocus(container: HTMLElement, event: KeyboardEvent) {
  if (event.key !== 'Tab') return;

  const focusable = Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE)
  ).filter((el) => !el.hasAttribute('disabled'));

  if (focusable.length === 0) return;

  const first = focusable[0];
  const last = focusable[focusable.length - 1];

  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

export function NavDrawer() {
  const { t } = useTranslation();
  const { language, setLanguage } = useLanguage();
  const { canReport, openReportProblem } = useReportProblem();
  const { canSeeWhatsNew, openWhatsNew } = useWhatsNew();
  const navigate = useNavigate();
  const location = useLocation();
  const { sections, isAuthenticated, entryLabel, isItemDisabled, vertical, user, tenant } =
    useVisibleNav();
  const {
    isOpen,
    isPinned,
    isOverlay,
    isIconsOnly,
    close,
    toggleIconsOnly,
    closeOnNavigate,
    menuButtonRef,
  } = useNavDrawer();

  const panelRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const navItems = sections.flatMap((section) => section.items);
  const activePath = resolveActiveNavPath(location.pathname, navItems, location.search);

  // Settings sits at the bottom with Help (owner, 7 Dec 2026), not in the main list. Same pages,
  // so it shows for exactly who saw it before (studio admins); its tabs still come from `sections`.
  const menuSections = sections
    .map((section) => ({ ...section, items: section.items.filter((item) => item.area !== 'settings') }))
    .filter((section) => section.items.length > 0);
  const settingsEntry = groupNavEntries(navItems.filter((item) => item.area === 'settings'))[0];
  const settingsLabel = settingsEntry ? entryLabel(settingsEntry) : '';
  const SettingsIcon = settingsEntry ? navEntryIcon(settingsEntry, vertical) : null;
  // Your plan, under Settings (owner, 26 Dec 2026: it was hard to find inside Online payments).
  // The same tab of Settings, so it shows exactly when that tab does.
  const planItem = navItems.find((item) => item.area === 'settings' && item.platformPlan);
  const planActive = !!planItem && new URLSearchParams(location.search).get('tab') === 'plan';
  const settingsActive = !planActive && (settingsEntry?.items.some((item) => item.path === activePath) ?? false);

  const handleNavigate = (path: string) => {
    navigate(path);
    closeOnNavigate();
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    close();
    navigate('/login', { replace: true });
  };

  // Overlay: focus trap + Escape + initial focus
  useEffect(() => {
    if (!isOverlay || !panelRef.current) return;

    const panel = panelRef.current;
    closeButtonRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        menuButtonRef.current?.focus();
        return;
      }
      trapFocus(panel, event);
    };

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOverlay, close, menuButtonRef]);

  if (!isOpen && !isPinned) {
    return null;
  }

  const panel = (
    <div
      ref={panelRef}
      id="nav-drawer"
      role={isOverlay ? 'dialog' : undefined}
      aria-modal={isOverlay ? true : undefined}
      aria-label={isOverlay ? t('nav.menu') : undefined}
      className={cn(
        tenant?.chrome_style === 'solid' ? 'nav-drawer-solid' : 'nav-drawer-soft',
        'nav-drawer-panel flex flex-col text-[var(--nav-text)] border-e border-[var(--nav-border)]',
        isIconsOnly ? 'w-16' : 'w-[var(--nav-drawer-width)]',
        isPinned
          ? 'h-dvh max-h-dvh shrink-0 sticky top-0 overflow-hidden'
          : cn(
              'fixed inset-y-0 start-0 z-50 h-full shadow-xl transition-transform duration-200 ease-in-out',
              isOpen ? 'translate-x-0' : 'ltr:-translate-x-full rtl:translate-x-full'
            )
      )}
    >
      {/* Header: the full size / icons only switch (wide screens), or Close (phone menu). */}
      <div
        className={cn(
          'flex items-center gap-2 py-3 border-b border-[var(--nav-border)] shrink-0',
          isIconsOnly ? 'justify-center px-2' : 'justify-between px-4',
        )}
      >
        {!isIconsOnly && <h2 className="font-semibold text-base">{t('nav.menu')}</h2>}
        <div className="flex items-center gap-1">
          {isPinned && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={toggleIconsOnly}
              aria-label={isIconsOnly ? t('nav.full_menu') : t('nav.icons_only_menu')}
              title={isIconsOnly ? t('nav.full_menu') : t('nav.icons_only_menu')}
              aria-pressed={isIconsOnly}
              className="text-[var(--nav-text)] hover:bg-[var(--nav-hover)] hover:text-[var(--nav-text)]"
            >
              {/* Mirrored in Hebrew, where the menu sits on the right. */}
              {isIconsOnly ? (
                <PanelLeftOpen size={18} aria-hidden className="rtl:-scale-x-100" />
              ) : (
                <PanelLeftClose size={18} aria-hidden className="rtl:-scale-x-100" />
              )}
            </Button>
          )}
          {isOverlay && (
            <Button
              ref={closeButtonRef}
              type="button"
              variant="ghost"
              size="sm"
              onClick={close}
              aria-label={t('nav.close_menu')}
              className="text-[var(--nav-text)] hover:bg-[var(--nav-hover)] hover:text-[var(--nav-text)]"
            >
              <X size={18} aria-hidden />
            </Button>
          )}
        </div>
      </div>

      <NavDrawerMenu
        sections={menuSections}
        activePath={activePath}
        onNavigate={handleNavigate}
        entryLabel={entryLabel}
        isItemDisabled={isItemDisabled}
        iconsOnly={isIconsOnly}
        vertical={vertical}
      />

      {/* Account footer (authenticated) */}
      {isAuthenticated && user && (
        <div className={cn('shrink-0 border-t border-[var(--nav-border)] py-3 space-y-2', isIconsOnly ? 'px-2' : 'px-4')}>
          {!isIconsOnly && (
            <p className="text-sm opacity-90 truncate" title={realLoginEmail(user)}>
              {realLoginEmail(user)}
            </p>
          )}
          {settingsEntry && SettingsIcon && (
            <button
              type="button"
              onClick={() => handleNavigate(settingsEntry.path)}
              aria-label={isIconsOnly ? settingsLabel : undefined}
              title={isIconsOnly ? settingsLabel : undefined}
              aria-current={settingsActive ? 'page' : undefined}
              className={cn(
                'flex w-full items-center gap-3 rounded-md py-2 text-start text-sm font-medium text-[var(--nav-text)] transition-colors hover:bg-[var(--nav-hover)]',
                'focus-visible:outline-2 focus-visible:outline-[var(--nav-text)] focus-visible:outline-offset-[-2px]',
                isIconsOnly ? 'justify-center px-0' : 'px-2',
                settingsActive && 'bg-[var(--nav-active)]',
              )}
            >
              <SettingsIcon size={18} aria-hidden className="shrink-0" />
              {!isIconsOnly && <span className="truncate">{settingsLabel}</span>}
            </button>
          )}
          {planItem && (
            <button
              type="button"
              onClick={() => handleNavigate(planItem.path)}
              aria-label={isIconsOnly ? t(planItem.labelKey) : undefined}
              title={isIconsOnly ? t(planItem.labelKey) : undefined}
              aria-current={planActive ? 'page' : undefined}
              className={cn(
                'flex w-full items-center gap-3 rounded-md py-2 text-start text-sm font-medium text-[var(--nav-text)] transition-colors hover:bg-[var(--nav-hover)]',
                'focus-visible:outline-2 focus-visible:outline-[var(--nav-text)] focus-visible:outline-offset-[-2px]',
                isIconsOnly ? 'justify-center px-0' : 'px-2',
                planActive && 'bg-[var(--nav-active)]',
              )}
            >
              <Wallet size={18} aria-hidden className="shrink-0" />
              {!isIconsOnly && <span className="truncate">{t(planItem.labelKey)}</span>}
            </button>
          )}
          {canReport && (
            <button
              type="button"
              onClick={() => {
                close();
                navigate('/admin/help');
              }}
              aria-label={isIconsOnly ? t('help.title') : undefined}
              title={isIconsOnly ? t('help.title') : undefined}
              className={cn(
                'flex w-full items-center gap-3 rounded-md py-2 text-start text-sm font-medium text-[var(--nav-text)] transition-colors hover:bg-[var(--nav-hover)]',
                'focus-visible:outline-2 focus-visible:outline-[var(--nav-text)] focus-visible:outline-offset-[-2px]',
                isIconsOnly ? 'justify-center px-0' : 'px-2',
              )}
            >
              <HelpCircle size={18} aria-hidden className="shrink-0" />
              {!isIconsOnly && <span className="truncate">{t('help.title')}</span>}
            </button>
          )}
          {canSeeWhatsNew && (
            <button
              type="button"
              onClick={() => {
                close();
                openWhatsNew();
              }}
              aria-label={isIconsOnly ? t('whats_new.title') : undefined}
              title={isIconsOnly ? t('whats_new.title') : undefined}
              className={cn(
                'flex w-full items-center gap-3 rounded-md py-2 text-start text-sm font-medium text-[var(--nav-text)] transition-colors hover:bg-[var(--nav-hover)]',
                'focus-visible:outline-2 focus-visible:outline-[var(--nav-text)] focus-visible:outline-offset-[-2px]',
                isIconsOnly ? 'justify-center px-0' : 'px-2',
              )}
            >
              <Sparkles size={18} aria-hidden className="shrink-0" />
              {!isIconsOnly && <span className="truncate">{t('whats_new.title')}</span>}
            </button>
          )}
          {canReport && (
            // Styled like a menu line (icon and name on one row), not a Button: Button is not a
            // flex box, so its icon and label used to stack (owner, 13 Nov 2026).
            <button
              type="button"
              onClick={() => {
                close();
                openReportProblem();
              }}
              aria-label={isIconsOnly ? t('report_problem.menu_item') : undefined}
              title={isIconsOnly ? t('report_problem.menu_item') : undefined}
              className={cn(
                'flex w-full items-center gap-3 rounded-md py-2 text-start text-sm font-medium text-[var(--nav-text)] transition-colors hover:bg-[var(--nav-hover)]',
                'focus-visible:outline-2 focus-visible:outline-[var(--nav-text)] focus-visible:outline-offset-[-2px]',
                isIconsOnly ? 'justify-center px-0' : 'px-2',
              )}
            >
              <MessageSquare size={18} aria-hidden className="shrink-0" />
              {!isIconsOnly && <span className="truncate">{t('report_problem.menu_item')}</span>}
            </button>
          )}
          {/* Phones: language and log out live here, so the header has room for the studio's name (audit C24). */}
          {!isPinned && (
            // The menu is dark, so this button takes the menu's own text colour, like every other
            // line here (an outline Button's dark text could not be read on it).
            <button
              type="button"
              onClick={() => void setLanguage(otherLanguage(language))}
              className={cn(
                'w-full rounded-[var(--radius-button)] border border-[var(--nav-border)] px-3 py-1 text-sm text-[var(--nav-text)] transition-colors hover:bg-[var(--nav-hover)]',
                'focus-visible:outline-2 focus-visible:outline-[var(--nav-text)] focus-visible:outline-offset-2',
              )}
            >
              {language === 'he' ? '🇬🇧 English' : '🇮🇱 עברית'}
            </button>
          )}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleLogout}
            aria-label={t('nav.logout')}
            title={isIconsOnly ? t('nav.logout') : undefined}
            className={cn('w-full', isIconsOnly && 'px-0')}
          >
            {isIconsOnly ? <LogOut size={16} aria-hidden className="rtl:-scale-x-100" /> : t('nav.logout')}
          </Button>
        </div>
      )}
    </div>
  );

  if (isPinned) {
    return panel;
  }

  return (
    <>
      {isOverlay && (
        <button
          type="button"
          aria-label={t('nav.close_menu')}
          className="fixed inset-0 z-40 bg-[var(--color-surface-overlay)] cursor-default"
          onClick={close}
          tabIndex={-1}
        />
      )}
      {panel}
    </>
  );
}
