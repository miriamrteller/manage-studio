import { useEffect, useRef } from 'react';
import type { Language } from '@shared/i18n/languages';

interface TurnstileApi {
  render(el: HTMLElement, options: Record<string, unknown>): string;
  remove(id: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let scriptPromise: Promise<void> | null = null;

function loadTurnstile(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error('Turnstile failed to load'));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

/**
 * How the check shows (Cloudflare's `appearance` render option):
 * - `interaction-only` (our default, every form): nothing shows unless Cloudflare
 *   needs the visitor to tick the box, so most people never see it. The check
 *   still runs and still gives a token.
 * - `always`: the box is on screen from page load (Cloudflare's default).
 * https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/widget-configurations/
 */
export type TurnstileAppearance = 'always' | 'interaction-only';

/**
 * How long to wait for Cloudflare's script before saying the check can't load here.
 * A filter or network that blocks challenges.cloudflare.com may never answer at all.
 */
export const TURNSTILE_LOAD_TIMEOUT_MS = 8000;

/**
 * Cloudflare Turnstile check (the CAPTCHA Supabase Attack Protection accepts).
 * Reports a token when solved, and null when it expires or fails. Calls
 * `onUnavailable` when the check can't run on this network (its script is blocked or
 * never arrives, or Cloudflare reports an error), so the page can offer another way in
 * instead of a button that never switches on.
 */
export function TurnstileWidget({
  siteKey,
  language,
  onToken,
  onUnavailable,
  onNeedsTick,
  appearance = 'interaction-only',
}: {
  siteKey: string;
  language: Language;
  onToken: (token: string | null) => void;
  onUnavailable?: () => void;
  /** True while Cloudflare shows its box and waits for a tick. */
  onNeedsTick?: (needed: boolean) => void;
  appearance?: TurnstileAppearance;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;
  const onUnavailableRef = useRef(onUnavailable);
  onUnavailableRef.current = onUnavailable;
  const onNeedsTickRef = useRef(onNeedsTick);
  onNeedsTickRef.current = onNeedsTick;

  useEffect(() => {
    let widgetId: string | null = null;
    let cancelled = false;
    const unavailable = () => {
      if (!cancelled) onUnavailableRef.current?.();
    };
    const timer = window.setTimeout(() => {
      if (!window.turnstile) unavailable();
    }, TURNSTILE_LOAD_TIMEOUT_MS);
    loadTurnstile()
      .then(() => {
        window.clearTimeout(timer);
        if (cancelled || !ref.current || !window.turnstile) return;
        widgetId = window.turnstile.render(ref.current, {
          sitekey: siteKey,
          language,
          appearance,
          callback: (token: string) => onTokenRef.current(token),
          'expired-callback': () => onTokenRef.current(null),
          'before-interactive-callback': () => onNeedsTickRef.current?.(true),
          'after-interactive-callback': () => onNeedsTickRef.current?.(false),
          'error-callback': () => {
            onTokenRef.current(null);
            unavailable();
          },
        });
      })
      .catch(() => {
        window.clearTimeout(timer);
        onTokenRef.current(null);
        unavailable();
      });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (widgetId && window.turnstile) window.turnstile.remove(widgetId);
      // The box went with it: nobody is asked to tick what isn't there.
      onNeedsTickRef.current?.(false);
    };
  }, [siteKey, language, appearance]);

  return <div ref={ref} className="flex justify-center" />;
}
