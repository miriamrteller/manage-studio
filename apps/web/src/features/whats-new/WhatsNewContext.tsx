import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { isFirstRunStepActive, useFirstRunStepActive } from '@/lib/firstRunSteps';
import { useAssistant } from '@/features/assistant/AssistantContext';
import { RELEASES, type Release } from './releases';
import { historyByMonth, popupItems } from './availability';
import { useEarlyFeatures } from './useEarlyFeatures';
import { markSeen, readSeen } from './seen';
import { WhatsNewDialog } from './WhatsNewDialog';
import { studioDate } from '@shared/studioTime';

type WhatsNewValue = {
  /** Studio admins only. */
  canSeeWhatsNew: boolean;
  /** Opens every month's notes (the menu's "What's new", and the bar's link). */
  openWhatsNew: () => void;
  /** New items this person hasn't closed yet: the small bar at the top shows them. */
  newItems: Release[];
  /** The bar's ×: keeps it closed until something newer arrives. */
  dismissNew: () => void;
};

const WhatsNewContext = createContext<WhatsNewValue>({
  canSeeWhatsNew: false,
  openWhatsNew: () => {},
  newItems: [],
  dismissNew: () => {},
});

/**
 * "What's new" for studio admins. No popup (owner, 24 Dec 2026: it got in the way): new
 * features show as a small bar at the top of admin pages that can be closed, with a link to
 * the full list. Closing it, or opening the list, keeps it closed until something newer
 * arrives. The menu's "What's new" opens the list any time.
 */
export function WhatsNewProvider({ children }: { children: ReactNode }) {
  const { user } = useCurrentUser();
  const { startTour } = useAssistant();
  const { early, isLoading } = useEarlyFeatures();
  const location = useLocation();
  const tenantId = user?.tenant_id ?? null;
  const userId = user?.id ?? null;
  const canSeeWhatsNew = Boolean(tenantId && userId && (user?.role ?? []).includes('tenant_admin'));

  const [open, setOpen] = useState(false);
  const [newItems, setNewItems] = useState<Release[]>([]);

  const onAdminPage = location.pathname.startsWith('/admin');
  // Waits for first-run steps (sign-in check, terms, password): never covers them.
  const firstRunActive = useFirstRunStepActive();
  useEffect(() => {
    if (!canSeeWhatsNew || isLoading || !onAdminPage) return;
    if (firstRunActive || isFirstRunStepActive()) return;
    setNewItems(popupItems(RELEASES, studioDate(), early, readSeen(userId!)));
    // Only checks again when the person, studio setting or area changes, not on every page.
  }, [canSeeWhatsNew, isLoading, onAdminPage, early, userId, firstRunActive]); // eslint-disable-line react-hooks/exhaustive-deps

  const dismissNew = useCallback(() => {
    if (userId && newItems.length > 0) markSeen(userId, newItems.map((r) => r.id));
    setNewItems([]);
  }, [newItems, userId]);

  const openWhatsNew = useCallback(() => {
    dismissNew();
    setOpen(true);
  }, [dismissNew]);
  const value = useMemo(
    () => ({ canSeeWhatsNew, openWhatsNew, newItems: canSeeWhatsNew ? newItems : [], dismissNew }),
    [canSeeWhatsNew, openWhatsNew, newItems, dismissNew],
  );

  return (
    <WhatsNewContext.Provider value={value}>
      {children}
      {canSeeWhatsNew && open && (
        <WhatsNewDialog
          open
          onClose={() => setOpen(false)}
          months={historyByMonth(RELEASES, studioDate(), early)}
          mode="history"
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
