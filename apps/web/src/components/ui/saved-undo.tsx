import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** How long "Saved. Undo" stays on screen. */
export const SAVED_UNDO_MS = 8000;

/**
 * "Saved. Undo" (owner, 27 Dec 2026): every on/off switch in Settings saves the moment it is
 * tapped, so nothing is ever left waiting for a Save button the studio might miss. This small
 * line confirms the save and offers one tap to put it back. It never blocks anything and goes
 * by itself after a few seconds.
 *
 * `show(undo)` after a successful save; `undo` puts the previous value back (and saves it).
 */
export function useSavedUndo(): { show: (undo: () => Promise<unknown> | void) => void; node: ReactNode } {
  const { t } = useTranslation();
  const [undo, setUndo] = useState<null | (() => Promise<unknown> | void)>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  const hide = useCallback(() => {
    window.clearTimeout(timer.current);
    setUndo(null);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const show = useCallback((fn: () => Promise<unknown> | void) => {
    window.clearTimeout(timer.current);
    setFailed(false);
    setUndo(() => fn);
    timer.current = window.setTimeout(() => setUndo(null), SAVED_UNDO_MS);
  }, []);

  const onUndo = async () => {
    if (!undo) return;
    setBusy(true);
    try {
      await undo();
      hide();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const node = (
    <div aria-live="polite">
      {undo && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-md bg-green-800 px-3 py-2 text-sm text-white"
        >
          <span className="inline-flex items-center gap-1">
            <Check className="h-4 w-4" aria-hidden="true" />
            {failed ? t('common.saved_undo.undo_failed') : t('common.saved_undo.saved')}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-white underline hover:bg-green-900 hover:text-white"
            disabled={busy}
            onClick={() => void onUndo()}
          >
            {t('common.saved_undo.undo')}
          </Button>
        </div>
      )}
    </div>
  );
  return { show, node };
}

/**
 * "Not saved yet. Press Save to keep this change." next to a tick that is kept behind a Save
 * button on purpose (owner's coordinator, 27 Dec 2026: invoicing and Takbull receipt copies),
 * shown once the tick differs from what is saved and gone after saving. Informational only.
 */
export function NotSavedYet({ show, id }: { show: boolean; id?: string }) {
  const { t } = useTranslation();
  return (
    <p id={id} aria-live="polite" className="text-sm font-medium text-amber-800">
      {show ? t('common.saved_undo.not_saved') : ''}
    </p>
  );
}
