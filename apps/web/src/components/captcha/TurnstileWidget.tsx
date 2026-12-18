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
 * Cloudflare Turnstile check (the CAPTCHA Supabase Attack Protection accepts).
 * Reports a token when solved, and null when it expires or fails.
 */
export function TurnstileWidget({
  siteKey,
  language,
  onToken,
  appearance = 'interaction-only',
}: {
  siteKey: string;
  language: Language;
  onToken: (token: string | null) => void;
  appearance?: TurnstileAppearance;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;

  useEffect(() => {
    let widgetId: string | null = null;
    let cancelled = false;
    loadTurnstile()
      .then(() => {
        if (cancelled || !ref.current || !window.turnstile) return;
        widgetId = window.turnstile.render(ref.current, {
          sitekey: siteKey,
          language,
          appearance,
          callback: (token: string) => onTokenRef.current(token),
          'expired-callback': () => onTokenRef.current(null),
          'error-callback': () => onTokenRef.current(null),
        });
      })
      .catch(() => onTokenRef.current(null));
    return () => {
      cancelled = true;
      if (widgetId && window.turnstile) window.turnstile.remove(widgetId);
    };
  }, [siteKey, language, appearance]);

  return <div ref={ref} className="flex justify-center" />;
}
