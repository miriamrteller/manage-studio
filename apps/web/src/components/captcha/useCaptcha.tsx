import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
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

/**
 * How long a pressed button waits for a check that neither passes, fails nor asks for a tick
 * (a filter can let the script in and hold back the rest). After this, that one press counts it as
 * unavailable; the next press gives the check its chance again.
 */
export const CHECK_WAIT_MS = 10_000;

/** What a request sends about the check; empty when the check is off here. */
export type CheckResult = { captchaToken?: string; checkUnavailable?: true };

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
  /** True while Cloudflare shows its box and waits for a tick. */
  needsTick: boolean;
  /**
   * For a button that can be pressed before the check is done: waits for the check and answers
   * what to send, its token or that it can't run on this network. While the box waits for a tick
   * it keeps waiting, so say so on the page when `needsTick`.
   */
  pass(): Promise<CheckResult>;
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
  const [needsTick, setNeedsTick] = useState(false);
  // The same facts for pass(), which outlives the render it was called in.
  const now = useRef({ token: null as string | null, unavailable: false, needsTick: false });
  const waiting = useRef<Array<() => void>>([]);
  const timer = useRef<number | undefined>(undefined);

  const answer = useCallback(() => {
    window.clearTimeout(timer.current);
    for (const go of waiting.current.splice(0)) go();
  }, []);

  const takeToken = useCallback((value: string | null) => {
    now.current.token = value;
    setToken(value);
    if (value) answer();
  }, [answer]);

  const markUnavailable = useCallback(() => {
    now.current.unavailable = true;
    setUnavailable(true);
    answer();
  }, [answer]);

  const startTimer = useCallback(() => {
    window.clearTimeout(timer.current);
    if (waiting.current.length > 0 && !now.current.needsTick) timer.current = window.setTimeout(answer, CHECK_WAIT_MS);
  }, [answer]);

  const markNeedsTick = useCallback((needed: boolean) => {
    now.current.needsTick = needed;
    setNeedsTick(needed);
    startTimer();
  }, [startTimer]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const pass = useCallback(async (): Promise<CheckResult> => {
    if (!siteKey) return {};
    if (!now.current.token && !now.current.unavailable) {
      await new Promise<void>((resolve) => {
        waiting.current.push(resolve);
        startTimer();
      });
    }
    return now.current.token ? { captchaToken: now.current.token } : { checkUnavailable: true };
  }, [siteKey, startTimer]);

  const reset = useCallback(() => {
    now.current.token = null;
    now.current.needsTick = false;
    setToken(null);
    setNeedsTick(false);
    setRound((r) => r + 1);
  }, []);

  const widget = siteKey ? (
    <TurnstileWidget
      key={round}
      siteKey={siteKey}
      language={languageOf(i18n.language)}
      onToken={takeToken}
      onUnavailable={markUnavailable}
      onNeedsTick={markNeedsTick}
      appearance={appearance}
    />
  ) : null;

  return {
    widget,
    ready: !siteKey || Boolean(token),
    unavailable: Boolean(siteKey) && unavailable && !token,
    needsTick: Boolean(siteKey) && needsTick && !token,
    pass,
    token,
    authOptions: () => (token ? { captchaToken: token } : {}),
    reset,
  };
}
