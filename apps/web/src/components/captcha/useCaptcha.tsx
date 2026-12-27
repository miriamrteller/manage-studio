import { useCallback, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { TurnstileWidget, type TurnstileAppearance } from './TurnstileWidget';
import { languageOf } from '@shared/i18n/languages';

/**
 * Cloudflare Turnstile site key. When unset, no CAPTCHA is shown and auth calls
 * send no token (Supabase CAPTCHA must then stay off).
 */
export function turnstileSiteKey(): string | null {
  const key = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim();
  return key ? key : null;
}

export interface Captcha {
  /** The check to render near the submit button; null when CAPTCHA is off. */
  widget: ReactNode;
  /** False while a check is shown and not yet passed. */
  ready: boolean;
  /**
   * True when the check can't run on this network (an internet filter or network
   * blocks Cloudflare). The page must then say so and offer another way in, never
   * leave a button that can't be pressed (owner rule 24 Dec 2026: work behind filters).
   */
  unavailable: boolean;
  /** Fields to add to a Supabase auth call's `options`. */
  authOptions(): { captchaToken?: string };
  /** The raw token (for our own Edge Functions), or null. */
  token: string | null;
  /** A token works once: call after each auth request to get a fresh check. */
  reset(): void;
}

/**
 * CAPTCHA for Supabase auth calls (sign-in, sign-up, codes, password checks).
 * Supabase Attack Protection requires a token on those calls once it is on.
 */
export function useCaptcha({
  appearance = 'interaction-only',
}: { appearance?: TurnstileAppearance } = {}): Captcha {
  const { i18n } = useTranslation();
  const siteKey = turnstileSiteKey();
  const [token, setToken] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [unavailable, setUnavailable] = useState(false);
  const markUnavailable = useCallback(() => setUnavailable(true), []);

  const reset = useCallback(() => {
    setToken(null);
    setRound((r) => r + 1);
  }, []);

  const widget = siteKey ? (
    <TurnstileWidget
      key={round}
      siteKey={siteKey}
      language={languageOf(i18n.language)}
      onToken={setToken}
      onUnavailable={markUnavailable}
      appearance={appearance}
    />
  ) : null;

  return {
    widget,
    ready: !siteKey || Boolean(token),
    unavailable: Boolean(siteKey) && unavailable && !token,
    token,
    authOptions: () => (token ? { captchaToken: token } : {}),
    reset,
  };
}
