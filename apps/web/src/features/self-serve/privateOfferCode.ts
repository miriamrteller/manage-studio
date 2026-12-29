import { localStore } from '@/lib/browserStorage';
import { parsePrivateCode, PRIVATE_OFFER_METADATA_KEY, PRIVATE_OFFER_PARAM } from '@shared/platformPlan';

/**
 * A private offer code on the sign-up link (/create-studio?offer=CODE). Sign-up goes through an
 * email link that drops the page's query, so the code is remembered in this browser until the
 * studio is made (and on the new account, for an email link opened on another device).
 */
const KEY = 'opalswift.private_offer';

export function rememberPrivateCode(search: string): void {
  keep(parsePrivateCode(new URLSearchParams(search).get(PRIVATE_OFFER_PARAM)));
}

/** The code kept on a new account at sign-up, when this browser has none. */
export function rememberAccountPrivateCode(metadata: Record<string, unknown> | undefined): void {
  if (!rememberedPrivateCode()) keep(parsePrivateCode(metadata?.[PRIVATE_OFFER_METADATA_KEY]));
}

function keep(code: string | null): void {
  if (!code) return;
  try {
    localStore.setItem(KEY, code);
  } catch {
    // Storage blocked: the code can still be typed on the plan page.
  }
}

export function rememberedPrivateCode(): string | null {
  try {
    return parsePrivateCode(localStore.getItem(KEY));
  } catch {
    return null;
  }
}

export function forgetPrivateCode(): void {
  try {
    localStore.removeItem(KEY);
  } catch {
    // Storage blocked: nothing was kept.
  }
}
