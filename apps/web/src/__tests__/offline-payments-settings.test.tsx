// @vitest-environment jsdom
/**
 * Admin settings for studios that take payment at the studio: the payment-mode switch with
 * instructions, the tax-documents switch, and the instructions in the public notice.
 * Run: pnpm -C apps/web test offline-payments-settings.test.tsx
 */
import type { ReactNode } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OfflinePaymentsSettingsForm, resolvePaymentProviderToSave } from '../features/settings/components/OfflinePaymentsSettingsForm';
import { InvoicingToggleForm, resolveInvoicingProviderToSave } from '../features/settings/components/InvoicingToggleForm';
import { OfflinePaymentNotice } from '../features/enrolment/components/OfflinePaymentNotice';

const { update, eq, tenantState, locked } = vi.hoisted(() => ({
  locked: { to: null as string | null },
  update: vi.fn(),
  eq: vi.fn(),
  tenantState: {} as Record<string, unknown>,
}));

vi.mock('@/lib/supabase', () => ({
  supabase: { rpc: async () => ({ data: locked.to, error: null }), from: () => ({ update: (p: unknown) => { update(p); return { eq: (...a: unknown[]) => eq(...a) }; } }) },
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
  locked.to = null;
  update.mockReset();
  eq.mockReset();
  for (const k of Object.keys(tenantState)) delete tenantState[k];
});

const wrap = (ui: ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);

describe('save values', () => {
  it('maps the switches to the #114 slugs', () => {
    expect(resolvePaymentProviderToSave({ offline: true, onlineProvider: 'ypay' })).toBe('offline');
    expect(resolvePaymentProviderToSave({ offline: false, onlineProvider: 'ypay' })).toBe('ypay');
    expect(resolveInvoicingProviderToSave({ enabled: false, selectedProvider: 'grow' })).toBe('none');
    expect(resolveInvoicingProviderToSave({ enabled: true, selectedProvider: 'ypay' })).toBe('ypay');
  });
});

describe('OfflinePaymentsSettingsForm', () => {
  it('offline studio: shows its instructions and the receipts note, saves trimmed text', async () => {
    Object.assign(tenantState, { payment_provider: 'offline', offline_payment_instructions: 'Old' });
    eq.mockResolvedValue({ error: null });
    wrap(<OfflinePaymentsSettingsForm />);
    expect(screen.getByRole('radio', { name: 'studio_setup.payment_offline' })).toBeChecked();
    expect(screen.getByText('settings.offline_payments.receipts_note')).toBeTruthy();
    const box = screen.getByLabelText('settings.offline_payments.instructions_label');
    expect(box).toHaveValue('Old');
    fireEvent.change(box, { target: { value: '  Bank 12  ' } });
    // Keeping the same provider needs no "monthly fees?" answer.
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith({ payment_provider: 'offline', offline_payment_instructions: 'Bank 12' }),
    );
    expect(eq).toHaveBeenCalledWith('id', 'tenant-1');
  });

  it('a card studio cannot switch to pay at the studio itself; mock is never offered', () => {
    Object.assign(tenantState, { payment_provider: 'ypay', invoicing_provider: 'ypay' });
    wrap(<OfflinePaymentsSettingsForm />);
    const select = screen.getByRole('combobox', { name: 'settings.payments.provider' });
    expect(Array.from((select as HTMLSelectElement).options).map((o) => o.value)).not.toContain('mock');
    expect(screen.getByRole('checkbox', { name: 'settings.offline_payments.enabled_label' })).toBeDisabled();
    expect(screen.getByText('settings.offline_payments.switch_contact_support')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'common.save' })).toBeNull();
  });

  it('a pay-at-the-studio studio with tax documents keeps editing its instructions, not its provider', async () => {
    Object.assign(tenantState, { payment_provider: 'offline', invoicing_provider: 'ypay', offline_payment_instructions: '' });
    eq.mockResolvedValue({ error: null });
    wrap(<OfflinePaymentsSettingsForm />);
    expect(screen.getByRole('checkbox', { name: 'settings.offline_payments.enabled_label' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('settings.offline_payments.instructions_label'), { target: { value: 'Cash' } });
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith({ payment_provider: 'offline', offline_payment_instructions: 'Cash' }),
    );
  });
});

describe('InvoicingToggleForm', () => {
  it('invoicing off shows the registered-business note; turning off a provider saves none', async () => {
    Object.assign(tenantState, { invoicing_provider: 'ypay', payment_provider: 'ypay' });
    eq.mockResolvedValue({ error: null });
    wrap(<InvoicingToggleForm />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'settings.invoicing_toggle.enabled_label' }));
    expect(screen.getByRole('note')).toHaveTextContent('settings.invoicing_toggle.off_note');
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith({ invoicing_provider: 'none', invoicing_elsewhere: false }));
  });
});

describe('OfflinePaymentNotice', () => {
  it('shows the studio instructions when set', () => {
    wrap(<OfflinePaymentNotice instructions={'Bank 12\ncash at the desk'} />);
    expect(screen.getByTestId('offline-payment-instructions')).toHaveTextContent('Bank 12');
  });
  it('hides the block when the studio wrote nothing', () => {
    wrap(<OfflinePaymentNotice instructions="  " />);
    expect(screen.queryByTestId('offline-payment-instructions')).toBeNull();
  });
});

describe('receipts software that is connected stays (owner, 30 Dec 2026)', () => {
  it('Tax documents: no other software can be picked, and receipts can still be switched off', async () => {
    Object.assign(tenantState, { payment_provider: 'offline', invoicing_provider: 'takbull' });
    locked.to = 'takbull';
    eq.mockResolvedValue({ error: null });
    wrap(<InvoicingToggleForm />);
    expect(await screen.findByText('settings.invoicing_toggle.locked')).toBeInTheDocument();
    const select = screen.getByLabelText('settings.invoicing.provider');
    expect(select).toBeDisabled();
    expect([...select.querySelectorAll('option')].map((o) => o.value)).toEqual(['takbull']);
    fireEvent.click(screen.getByLabelText('settings.invoicing_toggle.enabled_label'));
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith(expect.objectContaining({ invoicing_provider: 'none' })));
  });

  it('switched off after connecting: only the connected software can be switched back on', async () => {
    Object.assign(tenantState, { payment_provider: 'offline', invoicing_provider: 'none' });
    locked.to = 'ypay';
    eq.mockResolvedValue({ error: null });
    wrap(<InvoicingToggleForm />);
    await new Promise((r) => setTimeout(r, 0));
    fireEvent.click(screen.getByLabelText('settings.invoicing_toggle.enabled_label'));
    expect(await screen.findByText('settings.invoicing_toggle.locked')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith(expect.objectContaining({ invoicing_provider: 'ypay' })));
  });

  it('not connected yet: the studio can still pick another', async () => {
    Object.assign(tenantState, { payment_provider: 'offline', invoicing_provider: 'ypay' });
    wrap(<InvoicingToggleForm />);
    const select = screen.getByLabelText('settings.invoicing.provider');
    expect(select).toBeEnabled();
    expect([...select.querySelectorAll('option')].map((o) => o.value)).toEqual(expect.arrayContaining(['ypay', 'takbull']));
    expect(screen.queryByText('settings.invoicing_toggle.locked')).not.toBeInTheDocument();
  });
});
