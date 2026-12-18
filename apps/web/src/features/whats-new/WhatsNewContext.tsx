import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { isFirstRunStepActive, useFirstRunStepActive } from '@/lib/firstRunSteps';
import { useAssistant } from '@/features/assistant/AssistantContext';
import { RELEASES } from './releases';
import { historyByMonth, popupItems } from './availability';
import { useEarlyFeatures } from './useEarlyFeatures';
import { markSeen, readSeen } from './seen';
import { WhatsNewDialog } from './WhatsNewDialog';
import { studioDate } from '@shared/studioTime';

type WhatsNewValue = {
  /** Studio admins only. */
  canSeeWhatsNew: boolean;
  /** Opens every month's notes (the menu's "What's new"). */
  openWhatsNew: () => void;
};

const WhatsNewContext = createContext<WhatsNewValue>({ canSeeWhatsNew: false, openWhatsNew: () => {} });

/**
 * "What's new" for studio admins. Pops up once, on the first admin page after new features
 * arrive (for most studios: the 1st of the month), and from the menu any time after.
 */
export function WhatsNewProvider({ children }: { children: ReactNode }) {
  const { user } = useCurrentUser();
  const { startTour } = useAssistant();
  const { early, isLoading } = useEarlyFeatures();
  const location = useLocation();
  const tenantId = user?.tenant_id ?? null;
  const userId = user?.id ?? null;
  const canSeeWhatsNew = Boolean(tenantId && userId && (user?.role ?? []).includes('tenant_admin'));

  const [mode, setMode] = useState<'popup' | 'history' | null>(null);
  const [popup, setPopup] = useState<ReturnType<typeof popupItems>>([]);

  const onAdminPage = location.pathname.startsWith('/admin');
  // Waits for first-run steps (sign-in check, terms, password): never covers them.
  const firstRunActive = useFirstRunStepActive();
  useEffect(() => {
    if (!canSeeWhatsNew || isLoading || !onAdminPage || mode) return;
    if (firstRunActive || isFirstRunStepActive()) return;
    const items = popupItems(RELEASES, studioDate(), early, readSeen(userId!));
    if (items.length > 0) {
      setPopup(items);
      setMode('popup');
    }
    // Only checks again when the person, studio setting or area changes, not on every page.
  }, [canSeeWhatsNew, isLoading, onAdminPage, early, userId, firstRunActive]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = useCallback(() => {
    if (mode === 'popup' && userId) markSeen(userId, popup.map((r) => r.id));
    setMode(null);
  }, [mode, popup, userId]);

  const openWhatsNew = useCallback(() => setMode('history'), []);
  const value = useMemo(() => ({ canSeeWhatsNew, openWhatsNew }), [canSeeWhatsNew, openWhatsNew]);

  const today = studioDate();
  const months: [string, typeof popup][] =
    mode === 'popup'
      ? [[today.slice(0, 7), popup]]
      : historyByMonth(RELEASES, today, early);

  return (
    <WhatsNewContext.Provider value={value}>
      {children}
      {canSeeWhatsNew && mode && (
        <WhatsNewDialog
          open
          onClose={close}
          months={months}
          mode={mode}
          tenantId={tenantId!}
          onShowMe={startTour}
        />
      )}
    </WhatsNewContext.Provider>
  );
}

export function useWhatsNew(): WhatsNewValue {
  return useContext(WhatsNewContext);
}
