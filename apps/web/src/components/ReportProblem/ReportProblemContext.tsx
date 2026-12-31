import { createContext, Suspense, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { lazyPage as lazy } from '@/lib/lazyPage';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { canReportProblems } from '@/lib/monitoring';
import type { FeedbackKind } from '@shared/feedback';

// In every page's layout, but only ever needed once someone opens it, so it isn't part of the start.
const loadDialog = () => import('./ReportProblemDialog');
const ReportProblemDialog = lazy(() => loadDialog().then((m) => ({ default: m.ReportProblemDialog })));
/** Fetched this long after the page opened, so it opens at once, also in a tab from before a release. */
const FETCH_DIALOG_AFTER_MS = 3000;

type ReportProblemValue = {
  /** False for clients, students and anyone without a studio. */
  canReport: boolean;
  /** Opens "Send feedback". Pass a kind to start on it (the error screen starts on "bug"). */
  openReportProblem: (kind?: FeedbackKind) => void;
};

const ReportProblemContext = createContext<ReportProblemValue>({ canReport: false, openReportProblem: () => {} });

/**
 * "Send feedback" for studio admins. Lives at layout level (not inside the nav
 * drawer) so the dialog survives the drawer closing.
 */
export function ReportProblemProvider({ children }: { children: ReactNode }) {
  const { user } = useCurrentUser();
  const tenantId = user?.tenant_id ?? null;
  const canReport = canReportProblems(user?.role, tenantId);
  const [isOpen, setIsOpen] = useState(false);
  // Stays mounted once opened, so closing it doesn't drop what was typed.
  const [wasOpened, setWasOpened] = useState(false);
  const [initialKind, setInitialKind] = useState<FeedbackKind | null>(null);
  const openReportProblem = useCallback((kind?: FeedbackKind) => {
    setInitialKind(kind ?? null);
    setIsOpen(true);
    setWasOpened(true);
  }, []);
  const value = useMemo(() => ({ canReport, openReportProblem }), [canReport, openReportProblem]);
  useEffect(() => {
    if (!canReport) return;
    const id = window.setTimeout(() => void loadDialog().catch(() => undefined), FETCH_DIALOG_AFTER_MS);
    return () => window.clearTimeout(id);
  }, [canReport]);

  return (
    <ReportProblemContext.Provider value={value}>
      {children}
      {canReport && tenantId && wasOpened && (
        <Suspense fallback={null}>
          <ReportProblemDialog
            isOpen={isOpen}
            onClose={() => setIsOpen(false)}
            tenantId={tenantId}
            initialKind={initialKind}
          />
        </Suspense>
      )}
    </ReportProblemContext.Provider>
  );
}

export function useReportProblem(): ReportProblemValue {
  return useContext(ReportProblemContext);
}
