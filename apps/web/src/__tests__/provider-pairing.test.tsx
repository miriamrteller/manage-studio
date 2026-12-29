// @vitest-environment jsdom
/**
 * Which invoicing services work with which payment providers (payments audit P1 #5): the shared
 * rules and the two Settings forms refusing a combination
 * whose documents could never be issued.
 * Run: pnpm -C apps/web test provider-pairing.test.tsx
 */
import type { ReactNode } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as web from '@shared/providerPairing';
import { OfflinePaymentsSettingsForm } from '../features/settings/components/OfflinePaymentsSettingsForm';
import { InvoicingToggleForm, invoicingChoicesFor } from '../features/settings/components/InvoicingToggleForm';

const { update, tenantState } = vi.hoisted(() => ({
  update: vi.fn(),
  tenantState: {} as Record<string, unknown>,
}));
vi.mock('@/lib/supabase', () => ({
  supabase: { from: () => ({ update: (p: unknown) => { update(p); return { eq: async () => ({ error: null }) }; } }) },
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 'tenant-1', ...tenantState }) }));
vi.mock('@/lib/query-client', () => ({ default: { invalidateQueries: vi.fn() } }));
// Before the card_switch release (its own behaviour: card-switch.test.tsx).
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => false }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));

afterEach(() => {
  cleanup();
  update.mockReset();
  for (const k of Object.keys(tenantState)) delete tenantState[k];
});

const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

const PAYMENTS = ['offline', 'grow', 'icount', 'invoice4u', 'ypay', 'tranzila'];

describe('pairing rules', () => {
  it('offers per payment choice only services that can issue its documents', () => {
    expect(web.invoicingOptionsFor('offline')).toEqual(['ypay', 'takbull', 'green_invoice', 'none']);
    expect(web.invoicingOptionsFor('grow')).toEqual(['grow', 'green_invoice', 'none']);
    expect(web.invoicingOptionsFor('icount')).toEqual(['icount', 'green_invoice', 'none']);
    expect(web.invoicingOptionsFor('invoice4u')).toEqual(['invoice4u', 'green_invoice', 'none']);
    expect(web.invoicingOptionsFor('ypay')).toEqual(['ypay', 'green_invoice', 'none']);
    expect(web.invoicingOptionsFor('tranzila')).toEqual(['green_invoice', 'none']);
  });

  it('never offers Yesh or Tranzila invoicing', () => {
    for (const p of PAYMENTS) {
      expect(web.invoicingPairsWithPayment(p, 'yesh')).toBe(false);
      expect(web.invoicingPairsWithPayment(p, 'tranzila')).toBe(false);
    }
  });
});

describe('Settings → Tax documents', () => {
  it('lists only services that fit the payment provider and are offered, keeping an old saved one visible', () => {
    // Grow, Invoice4U and Green Invoice are hidden (owner decision 2026-11-10) unless saved.
    expect(invoicingChoicesFor('grow', 'grow')).toEqual(['grow']);
    expect(invoicingChoicesFor('offline', 'none')).toEqual(['ypay', 'takbull']);
    expect(invoicingChoicesFor('ypay', 'ypay')).toEqual(['ypay']);
    expect(invoicingChoicesFor('offline', 'green_invoice')).toEqual(['green_invoice', 'ypay', 'takbull']);
    // An existing studio saved with Yesh still sees it, so the form shows what is stored.
    expect(invoicingChoicesFor('grow', 'yesh')).toEqual(['yesh']);
  });

  it('refuses to save documents that cannot be issued, and says why', async () => {
    Object.assign(tenantState, { payment_provider: 'grow', invoicing_provider: 'yesh' });
    wrap(<InvoicingToggleForm />);
    expect(screen.getByRole('alert')).toHaveTextContent('settings.invoicing_toggle.pairing_problem');
    expect(screen.getByRole('button', { name: 'common.save' })).toBeDisabled();

    // Green Invoice is no longer offered; Yesh is shown only because it is saved.
    const options = Array.from((screen.getByLabelText('settings.invoicing.provider') as HTMLSelectElement).options).map(
      (o) => o.value,
    );
    expect(options).not.toContain('green_invoice');
    expect(update).not.toHaveBeenCalled();
  });
});

describe('Settings → How customers pay', () => {
  it('an online studio cannot change provider here: it is told to contact support', () => {
    Object.assign(tenantState, { payment_provider: 'grow', invoicing_provider: 'grow' });
    wrap(<OfflinePaymentsSettingsForm />);
    expect(screen.getByLabelText('settings.offline_payments.enabled_label')).toBeDisabled();
    expect(screen.getByLabelText('settings.payments.provider')).toBeDisabled();
    expect(screen.getByText('settings.offline_payments.switch_contact_support')).toBeTruthy();
    expect(screen.queryByText('settings.offline_payments.choose_carefully')).toBeNull();
    expect(screen.queryByRole('button', { name: 'common.save' })).toBeNull();
  });

  it('a studio paying at the studio with no documents can move online', async () => {
    Object.assign(tenantState, { payment_provider: 'offline', invoicing_provider: 'none', profile: { paymentFlow: 'project' } });
    wrap(<OfflinePaymentsSettingsForm />);
    expect(screen.queryByText('settings.offline_payments.switch_contact_support')).toBeNull();
    expect(screen.getByText('payment_choice.disclaimer')).toBeTruthy();
    // No "monthly fees?" question: switching is not held up by one.
    fireEvent.click(screen.getByRole('radio', { name: 'studio_setup.payment_ypay' }));
    expect(screen.getByRole('button', { name: 'common.save' })).toBeEnabled();
    // Grow and Invoice4U are not offered (owner decision 2026-11-10).
    expect(screen.queryByRole('radio', { name: 'studio_setup.payment_invoice4u' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'studio_setup.payment_grow' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith(expect.objectContaining({ payment_provider: 'ypay' })));
  });
});

describe('Settings → unfinished payment providers (iCount, Tranzila)', () => {
  it('are not offered as a new choice, but a studio already on one still sees it', async () => {
    const { onlinePaymentChoices } = await import('../features/settings/components/OfflinePaymentsSettingsForm');
    expect(onlinePaymentChoices('grow')).toEqual(['takbull', 'ypay', 'grow']);
    expect(onlinePaymentChoices('offline')).toEqual(['takbull', 'ypay']);
    expect(onlinePaymentChoices('icount')).toEqual(['takbull', 'ypay', 'icount']);
    expect(onlinePaymentChoices('tranzila')).toEqual(['takbull', 'ypay', 'tranzila']);
  });

  it('labels a saved unfinished provider as not finished', () => {
    Object.assign(tenantState, { payment_provider: 'icount', invoicing_provider: 'icount' });
    wrap(<OfflinePaymentsSettingsForm />);
    const options = Array.from(
      (screen.getByLabelText('settings.payments.provider') as HTMLSelectElement).options,
    ).map((o) => o.value);
    expect(options).toEqual(['takbull', 'ypay', 'icount']);
    expect(screen.getByRole('option', { name: 'settings.offline_payments.provider_not_finished' })).toBeTruthy();
  });
});

// Bug 23 Dec 2026: a studio on Takbull (HQ) saw "Grow" in Settings, because Takbull was not in
// the provider list and the locked list fell back to its first entry, Grow.
describe('Settings shows Grow to a Takbull studio (bug 23 Dec 2026)', () => {
  it('a Takbull studio sees Takbull as its provider, and Grow is never listed', () => {
    Object.assign(tenantState, { payment_provider: 'takbull', invoicing_provider: 'takbull' });
    wrap(<OfflinePaymentsSettingsForm />);
    const select = screen.getByLabelText('settings.payments.provider') as HTMLSelectElement;
    expect(select.value).toBe('takbull');
    const options = Array.from(select.options).map((o) => o.value);
    expect(options).not.toContain('grow');
    expect(options).not.toContain('invoice4u');
  });

  it('every saved provider is in its own list, so the form never shows another name', async () => {
    const { onlinePaymentChoices, ONLINE_PAYMENT_PROVIDERS } = await import(
      '../features/settings/components/OfflinePaymentsSettingsForm'
    );
    for (const slug of [...ONLINE_PAYMENT_PROVIDERS, ...web.JOB_ONLINE_PAYMENT_PROVIDERS.filter((s) => s !== 'mock')]) {
      expect(onlinePaymentChoices(slug)).toContain(slug);
    }
  });

  it('tax documents through Takbull show as Takbull', () => {
    Object.assign(tenantState, { payment_provider: 'takbull', invoicing_provider: 'takbull' });
    wrap(<InvoicingToggleForm />);
    const select = screen.getByLabelText('settings.invoicing.provider') as HTMLSelectElement;
    expect(select.value).toBe('takbull');
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['takbull']);
  });
});
