import { createContext, Suspense, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { lazyPage as lazy } from '@/lib/lazyPage';
import { FEATURES } from '@shared/index';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useHasFeature } from '@/hooks/useHasFeature';
import { TourOverlay } from './TourOverlay';
import type { AskResult } from './askAssistant';
import { sessionStore } from '@/lib/browserStorage';
import type { PersonRef } from '@shared/studioLookups';

// Only a studio's admins have it, so nobody else's visit downloads it.
const AssistantPanel = lazy(() => import('./AssistantPanel').then((m) => ({ default: m.AssistantPanel })));

/** One question and what came back (a reply or an error code). */
export interface AssistantExchange {
  id: number;
  /** As typed: shown in the chat, and never sent when "Ask about your studio" is on. */
  question: string;
  /** What was sent: the question with recognised names swapped for "[person N]". */
  sent?: string;
  /** "Ask about your studio": who each "[person N]" can be. Stays in the browser. */
  refs?: PersonRef[];
  result: AskResult | null;
  /** The guides didn't answer it: looking further, in how OpalSwift works. */
  looking?: boolean;
}

export interface ActiveTour {
  guideId: string;
  index: number;
}

type AssistantValue = {
  /** Studio admins whose studio has the feature on and has guides. */
  canAsk: boolean;
  openAssistant: () => void;
  startTour: (guideId: string) => void;
};

const AssistantContext = createContext<AssistantValue>({
  canAsk: false,
  openAssistant: () => {},
  startTour: () => {},
});

const TOUR_KEY = 'opalswift.assistant.tour';

function readTour(): ActiveTour | null {
  try {
    const raw = sessionStore.getItem(TOUR_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<ActiveTour>;
    return typeof value.guideId === 'string' && typeof value.index === 'number'
      ? { guideId: value.guideId, index: value.index }
      : null;
  } catch {
    return null;
  }
}

function writeTour(tour: ActiveTour | null) {
  try {
    if (tour) sessionStore.setItem(TOUR_KEY, JSON.stringify(tour));
    else sessionStore.removeItem(TOUR_KEY);
  } catch {
    // Private mode: the tour still runs, it just won't survive a reload.
  }
}

/**
 * "Ask OpalSwift" (feature platform:assistant.help: on for every studio since 31 Dec 2026, unless
 * the platform owner switches it off for one studio).
 * Read-only: it answers from the help guides, can walk a guide as a tour and can fill
 * a form in, but the admin always presses Save or Create themself.
 */
export function AssistantProvider({ children }: { children: ReactNode }) {
  const { user } = useCurrentUser();
  // Same check as the menu: the signed-in gate or the studio's own feature list.
  const { hasFeature } = useHasFeature();
  const roles = user?.role ?? [];
  const isAdmin = roles.includes('tenant_admin') || roles.includes('super_admin');
  const canAsk =
    isAdmin &&
    !!user?.tenant_id &&
    hasFeature(FEATURES.platform.assistantHelp);

  const [isOpen, setIsOpen] = useState(false);
  const [exchanges, setExchanges] = useState<AssistantExchange[]>([]);
  const [tour, setTourState] = useState<ActiveTour | null>(readTour);

  const setTour = useCallback((next: ActiveTour | null) => {
    writeTour(next);
    setTourState(next);
  }, []);
  const openAssistant = useCallback(() => setIsOpen(true), []);
  const startTour = useCallback(
    (guideId: string) => {
      setIsOpen(false);
      setTour({ guideId, index: 0 });
    },
    [setTour],
  );

  const value = useMemo(() => ({ canAsk, openAssistant, startTour }), [canAsk, openAssistant, startTour]);

  return (
    <AssistantContext.Provider value={value}>
      {children}
      {canAsk && (
        <Suspense fallback={null}>
          <AssistantPanel
            isOpen={isOpen}
            onOpen={() => setIsOpen(true)}
            onClose={() => setIsOpen(false)}
            exchanges={exchanges}
            setExchanges={setExchanges}
            onShowMe={startTour}
          />
        </Suspense>
      )}
      {/* Tours also start from "What's new", so any studio admin can follow one. */}
      {isAdmin && !!user?.tenant_id && tour && <TourOverlay tour={tour} onChange={setTour} />}
    </AssistantContext.Provider>
  );
}

export function useAssistant(): AssistantValue {
  return useContext(AssistantContext);
}
