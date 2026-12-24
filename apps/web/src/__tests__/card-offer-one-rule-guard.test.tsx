// @vitest-environment jsdom
/**
 * Prevention for the card-off bug (PR #832, 24 Dec 2026): a photo shop with card off still
 * offered "Pay by card instead", because "can this studio take cards here?" was answered in
 * several places, each from its own facts (the provider here, the photo shop switch there).
 * It wasn't caught because every test checked one screen against one fact, never that every
 * place asked the same rule.
 *
 * The rule is written once: cardPaymentOffered (packages/shared/src/providerPairing.ts). This
 * guard keeps it the only answer:
 *  - Server: every Edge Function code path that opens a card payment with the studio's
 *    provider (getPaymentProviderForTenant) asks cardPaymentOffered, directly or through
 *    _shared/payments/card-offered.ts. The few that don't offer card are listed, with why.
 *  - Web: no screen decides by comparing the provider to 'offline'. The few files that do are
 *    listed, with why (settings, wording, or reacting to the server's own answer).
 * Looking for the same mistake found two more: "Pay now" in the studio's own enrolment step and
 * "Send card link" ignored the studio's Card (online) switch. Both now ask the rule (tests below).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const state = vi.hoisted(() => ({ tenant: { payment_provider: 'grow', takes_cards: true } as Record<string, unknown> }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => state.tenant }));
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: vi.fn() } } }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }) }));

import { createCardLinkCharge } from '../../../../supabase/functions/_shared/payments/card-link.ts';
import { CardLinkButton } from '../features/finance/components/CardLinkButton';
import { makeGrowFakeService } from './helpers/growFakeService';

const REPO = resolve(__dirname, '../../../..');
const WEB = resolve(REPO, 'apps/web/src');
const FUNCTIONS = resolve(REPO, 'supabase/functions');

function files(dir: string, skip: Set<string>): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return skip.has(name) ? [] : files(full, skip);
    if (!/\.(ts|tsx)$/.test(name) || /\.test\.(ts|tsx)$/.test(name) || name.endsWith('.d.ts')) return [];
    return [full];
  });
}
const withoutComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const rel = (base: string, f: string) => relative(base, f).split('\\').join('/');

/** Server code that uses the studio's provider but never offers a card payment to a client. */
const SERVER_NOT_OFFERING_CARD: Record<string, string> = {
  'handle-payment-event/index.ts': 'records a payment the provider reports; offers nothing',
  'send-card-link/index.ts': 'asks the rule in _shared/payments/card-link.ts (createCardLinkCharge)',
  '_shared/payments/renewal-billing.ts': 'charges a card the client already saved, on their plan',
};

/** Web files that compare the provider to 'offline' without offering card themselves. */
const WEB_PROVIDER_CHECKS: Record<string, string> = {
  'legal/autofill.ts': 'legal wording',
  'features/platform/components/OperatorOnboardingWizard.tsx': 'sets up a new studio',
  'features/settings/components/PaymentSettingsForm.tsx': 'shows the provider name',
  'features/settings/components/OfflinePaymentsSettingsForm.tsx': 'the setting itself',
  'features/setup-guide/hooks/useSetupGuide.ts': 'set-up step: is a card account connected',
  'features/enrolment/lib/monthlyHint.ts': 'wording',
  'features/enrolment/components/EnrolmentPaymentForm.tsx': "the server's answer (checkout charge)",
  'features/enrolment/components/CheckoutPaymentShell.tsx': "the server's answer (checkout charge)",
  'features/enrolment/components/StepCheckout.tsx': "the server's answer (checkout charge)",
  'features/enrolment/components/EnrolmentCheckoutShells.tsx': "the server's answer (checkout charge)",
};

const PROVIDER_VS_OFFLINE = /(payment_?provider|paymentProvider)\b[^;\n]{0,40}(===|!==)\s*['"]offline['"]/i;

describe('"Can this studio take cards here?" has one answer: cardPaymentOffered', () => {
  it('server: every path that opens a card payment asks the rule', () => {
    const offenders = files(FUNCTIONS, new Set(['email-dist', 'node_modules']))
      .map((f) => rel(FUNCTIONS, f))
      .filter((r) => r !== '_shared/payments/index.ts' && !r.startsWith('_shared/payments/providers/'))
      .filter((r) => {
        const code = withoutComments(readFileSync(join(FUNCTIONS, r), 'utf8'));
        return code.includes('getPaymentProviderForTenant(') && !/cardPaymentOffered|card-offered\.ts/.test(code);
      })
      .filter((r) => !(r in SERVER_NOT_OFFERING_CARD));
    expect(offenders, 'Ask cardPaymentOffered (or _shared/payments/card-offered.ts) before offering card').toEqual([]);
    // The one the list leans on really asks.
    expect(readFileSync(join(FUNCTIONS, '_shared/payments/card-link.ts'), 'utf8')).toMatch(/cardPaymentOffered/);
  });

  it('web: no screen decides card by comparing the provider to "offline"', () => {
    const offenders = files(WEB, new Set(['node_modules', '__tests__', 'test', 'demo']))
      .map((f) => rel(WEB, f))
      .filter((r) => !(r in WEB_PROVIDER_CHECKS))
      .filter((r) => PROVIDER_VS_OFFLINE.test(withoutComments(readFileSync(join(WEB, r), 'utf8'))));
    expect(offenders, "Use cardPaymentOffered(studioCardFactsOf(tenant), place), not the provider alone").toEqual([]);
  });

  it('the checks catch the mistake', () => {
    expect(PROVIDER_VS_OFFLINE.test("tenantConfig?.payment_provider !== 'offline' && (")).toBe(true);
    expect(PROVIDER_VS_OFFLINE.test("if (paymentProvider === 'offline') return null;")).toBe(true);
    expect(PROVIDER_VS_OFFLINE.test("cardPaymentOffered(facts, { kind: 'checkout' })")).toBe(false);
  });
});

describe('Bug 24 Dec 2026: card link ignored the studio\'s Card (online) switch', () => {
  afterEach(() => {
    cleanup();
    state.tenant = { payment_provider: 'grow', takes_cards: true };
  });

  const TENANT = '00000000-0000-0000-0000-0000000000aa';
  const ENGAGEMENT = '11111111-1111-1111-1111-111111111111';

  it('the server refuses a card link when the studio has card off', async () => {
    const { service } = makeGrowFakeService({
      tables: { tenants: [{ id: TENANT, currency: 'ILS', payment_provider: 'grow', takes_cards: false }] },
    });
    const createCharge = vi.fn();
    expect(
      await createCardLinkCharge(service, { tenantId: TENANT, engagementId: ENGAGEMENT }, { createCharge, priceMinor: (p: number) => p }),
    ).toMatchObject({ ok: false, code: 'card_link_unsupported' });
    expect(createCharge).not.toHaveBeenCalled();
  });

  it('"Send card link" is not shown when the studio has card off', () => {
    state.tenant = { payment_provider: 'grow', takes_cards: false };
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <CardLinkButton engagementId={ENGAGEMENT} paymentProvider="grow" />
      </QueryClientProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
