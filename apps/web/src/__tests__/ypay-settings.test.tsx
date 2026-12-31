// @vitest-environment jsdom
/**
 * YPay in Settings -> Payment: its own labelled fields, Test connection, and which document is
 * issued, which follows the business status (owner, 31 Dec 2026): nothing to choose here.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';

const h = vi.hoisted(() => ({
  tenant: {} as Record<string, unknown>,
  rpc: vi.fn(),
  invoke: vi.fn(),
  update: vi.fn(),
  businessStatus: 'osek_murshe' as string | undefined,
}));

vi.mock('@/hooks/useAuth', () => ({ useAuthSession: () => ({ session: { user: { id: 'user-1' } }, isLoading: false }) }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => h.tenant }));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: h.rpc,
    functions: { invoke: h.invoke },
    from: () => ({
      update: (values: unknown) => ({
        eq: async () => {
          h.update(values);
          return { error: null };
        },
      }),
    }),
  },
}));

import i18n from '@/i18n/i18n';
import { PaymentSettingsForm } from '@/features/settings/components/PaymentSettingsForm';
import { isEncryptionKeyMissing } from '@/features/settings/components/YpaySettingsForm';

function renderIt() {
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <PaymentSettingsForm />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

beforeEach(() => {
  h.tenant = { id: 't1', payment_provider: 'ypay', invoicing_provider: 'ypay', payment_provider_secret_configured: true };
  h.businessStatus = 'osek_murshe';
  h.rpc.mockImplementation(async (name: string) =>
    name === 'get_tenant_legal_profile'
      ? { data: [{ tenant_id: 't1', skin: 'generic', legal_profile: { business_status: h.businessStatus } }], error: null }
      : { error: null });
});

afterEach(async () => {
  cleanup();
  vi.clearAllMocks();
  await i18n.changeLanguage('en');
});

describe('YPay settings', () => {
  it('shows YPay-named fields, no webhook box and no Stripe labels', () => {
    renderIt();
    expect(screen.getByLabelText('YPay client ID')).toBeInTheDocument();
    expect(screen.getByLabelText('YPay client secret')).toBeInTheDocument();
    expect(screen.queryByLabelText('Webhook secret')).toBeNull();
    expect(screen.queryByLabelText('Publishable key')).toBeNull();
    expect(screen.getByText(/Find your client ID and client secret in your YPay account/)).toBeInTheDocument();
  });

  it('saves with the YPay credentials RPC', async () => {
    renderIt();
    fireEvent.change(screen.getByLabelText('YPay client ID'), { target: { value: ' cid ' } });
    fireEvent.change(screen.getByLabelText('YPay client secret'), { target: { value: 'sec' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save YPay details' }));
    await waitFor(() =>
      expect(h.rpc).toHaveBeenCalledWith('save_tenant_ypay_credentials', { p_client_id: 'cid', p_client_secret: 'sec' }),
    );
  });

  it('Test connection says Connected ✓', async () => {
    h.invoke.mockResolvedValue({ data: { ok: true, valid: true, message: 'YPay credentials accepted.' }, error: null });
    renderIt();
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(await screen.findByText(/Connected ✓/)).toBeInTheDocument();
    expect(h.invoke).toHaveBeenCalledWith('verify-ypay-credentials');
  });

  it('Test connection shows the real reason when it fails', async () => {
    h.invoke.mockResolvedValue({ data: { ok: false, valid: false, message: 'YPay rejected the client secret' }, error: null });
    renderIt();
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('YPay rejected the client secret');
  });

  it('a missing platform encryption key is said plainly, not as a generic error', async () => {
    const legal = h.rpc.getMockImplementation()!;
    h.rpc.mockImplementation(async (name: string) =>
      name === 'save_tenant_ypay_credentials' ? { error: new Error('app.encryption_key is not configured') } : legal(name));
    renderIt();
    fireEvent.change(screen.getByLabelText('YPay client ID'), { target: { value: 'cid' } });
    fireEvent.change(screen.getByLabelText('YPay client secret'), { target: { value: 'sec' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save YPay details' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Online payments can't be saved yet: the platform's encryption key isn't set up",
    );
    expect(isEncryptionKeyMissing('app.encryption_key is not configured')).toBe(true);
    expect(isEncryptionKeyMissing('rejected')).toBe(false);
  });

  it('Test connection is off until keys are saved', () => {
    h.tenant = { ...h.tenant, payment_provider_secret_configured: false };
    renderIt();
    expect(screen.getByRole('button', { name: 'Test connection' })).toBeDisabled();
  });

  it('shows the document of the business status, with nothing to choose or save', async () => {
    renderIt();
    expect(await screen.findByText('With each payment: a tax invoice-receipt (חשבונית מס קבלה).')).toBeInTheDocument();
    expect(screen.queryByLabelText('Document type')).toBeNull();
    expect(screen.getByRole('link', { name: 'Business status' })).toHaveAttribute('href', '/admin/settings?tab=legal');
    expect(h.update).not.toHaveBeenCalled();
  });

  it('an osek patur sees a receipt', async () => {
    h.businessStatus = 'osek_patur';
    renderIt();
    expect(await screen.findByText('With each payment: a receipt (קבלה).')).toBeInTheDocument();
  });

  it('is in Hebrew too', async () => {
    await i18n.changeLanguage('he');
    renderIt();
    expect(screen.getByLabelText('מזהה לקוח ב-YPay')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'בדיקת חיבור' })).toBeInTheDocument();
    expect(await screen.findByText('עם כל תשלום: חשבונית מס קבלה.')).toBeInTheDocument();
  });
});
