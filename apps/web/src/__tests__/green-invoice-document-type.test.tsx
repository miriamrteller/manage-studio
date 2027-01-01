// @vitest-environment jsdom
/**
 * Settings -> Tax documents. The document follows the business status (owner, 31 Dec 2026), so
 * there is nothing to choose here: the page shows which document is issued and links to the
 * business status. The rule itself: document-for-status.test.ts.
 */
import type { ReactNode } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

const h = vi.hoisted(() => ({
  update: vi.fn(),
  tenant: {} as Record<string, unknown>,
  row: { legal_profile: {}, invoicing_elsewhere: false } as Record<string, unknown>,
  readError: null as Error | null,
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: async (name: string) => {
      if (name === 'my_invoicing_locked_to') return { data: null, error: null };
      return h.readError
        ? { data: null, error: h.readError }
        : { data: [{ tenant_id: 'tenant-1', skin: 'generic', ...h.row }], error: null };
    },
    from: () => ({
      select: () => ({
        eq: () => ({ single: async () => (h.readError ? { data: null, error: h.readError } : { data: h.row, error: null }) }),
      }),
      update: (p: unknown) => {
        h.update(p);
        return { eq: async () => ({ error: null }) };
      },
    }),
  },
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 'tenant-1', ...h.tenant }) }));
vi.mock('@/lib/query-client', () => ({ default: { invalidateQueries: vi.fn() } }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, string>) => (o ? `${k} ${Object.values(o).join(' ')}` : k),
    i18n: { language: 'en' },
  }),
}));

import { InvoicingToggleForm } from '@/features/settings/components/InvoicingToggleForm';

afterEach(() => {
  cleanup();
  h.update.mockReset();
  for (const k of Object.keys(h.tenant)) delete h.tenant[k];
  h.row = { legal_profile: {}, invoicing_elsewhere: false };
  h.readError = null;
});

const wrap = (ui: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
const TITLE = 'settings.sale_document.title';

describe('Settings -> Tax documents', () => {
  it('Green Invoice is not offered to a studio switching (owner decision 2026-11-10)', () => {
    Object.assign(h.tenant, { payment_provider: 'offline', invoicing_provider: 'none' });
    h.row = { legal_profile: { business_status: 'osek_patur' } };
    wrap(<InvoicingToggleForm />);

    fireEvent.click(screen.getByLabelText('settings.invoicing_toggle.enabled_label'));
    const options = Array.from((screen.getByLabelText('settings.invoicing.provider') as HTMLSelectElement).options).map(
      (o) => o.value,
    );
    expect(options).toEqual(['ypay', 'takbull']);
  });

  it('the tick is kept behind Save on purpose, so it says "Not saved yet" once changed (bug classes-off-never-saved)', () => {
    Object.assign(h.tenant, { payment_provider: 'offline', invoicing_provider: 'none' });
    wrap(<InvoicingToggleForm />);
    expect(screen.queryByText('common.saved_undo.not_saved')).toBeNull();
    fireEvent.click(screen.getByLabelText('settings.invoicing_toggle.enabled_label'));
    expect(screen.getByText('common.saved_undo.not_saved')).toBeTruthy();
    expect(h.update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText('settings.invoicing_toggle.enabled_label'));
    expect(screen.queryByText('common.saved_undo.not_saved')).toBeNull();
  });

  it('an osek murshe sees the tax invoice-receipt, with nothing to choose, and Save sends only the service', async () => {
    Object.assign(h.tenant, { payment_provider: 'offline', invoicing_provider: 'green_invoice' });
    h.row = { legal_profile: { business_status: 'osek_murshe' } };
    wrap(<InvoicingToggleForm />);

    expect(await screen.findByText(TITLE)).toBeTruthy();
    expect(screen.getByText(/settings\.sale_document\.issued settings\.sale_document\.tax_invoice_receipt/)).toBeTruthy();
    expect(screen.getByText(/settings\.sale_document\.follows Licensed dealer/)).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: /document/i })).toBeNull();
    expect(screen.getByRole('link', { name: 'settings.sale_document.change_status' })).toHaveAttribute('href', '/admin/settings?tab=legal');
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() => expect(h.update).toHaveBeenCalledWith({ invoicing_provider: 'green_invoice', invoicing_elsewhere: false }));
  });

  it('an osek patur sees a receipt', async () => {
    Object.assign(h.tenant, { payment_provider: 'takbull', invoicing_provider: 'takbull' });
    h.row = { legal_profile: { business_status: 'osek_patur' } };
    wrap(<InvoicingToggleForm />);
    expect(await screen.findByText(/settings\.sale_document\.issued settings\.sale_document\.receipt/)).toBeTruthy();
  });

  it('no business status yet: asks for it, never a block', async () => {
    Object.assign(h.tenant, { payment_provider: 'takbull', invoicing_provider: 'takbull' });
    wrap(<InvoicingToggleForm />);
    expect(await screen.findByText('settings.sale_document.no_status')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'common.save' })).toBeEnabled();
  });

  it('a failed read says so, never shows a document it does not know', async () => {
    Object.assign(h.tenant, { payment_provider: 'takbull', invoicing_provider: 'takbull' });
    h.readError = new Error('boom');
    wrap(<InvoicingToggleForm />);
    expect(await screen.findByRole('alert')).toHaveTextContent('settings.sale_document.load_error');
    expect(screen.queryByText(/settings\.sale_document\.issued/)).toBeNull();
  });

  it('pressing Save twice sends the same thing twice, nothing else', async () => {
    Object.assign(h.tenant, { payment_provider: 'ypay', invoicing_provider: 'ypay' });
    wrap(<InvoicingToggleForm />);
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() => expect(h.update).toHaveBeenCalledWith({ invoicing_provider: 'ypay', invoicing_elsewhere: false }));
  });

  it('"I use other invoicing software": kept with Save, and says how to copy the payments into it', async () => {
    Object.assign(h.tenant, { payment_provider: 'offline', invoicing_provider: 'none' });
    wrap(<InvoicingToggleForm />);
    const tick = await screen.findByRole('checkbox', { name: 'settings.invoicing_toggle.elsewhere_label' });
    await waitFor(() => expect(tick).toBeEnabled());
    expect(tick).not.toBeChecked();
    fireEvent.click(tick);
    expect(tick).toHaveAccessibleDescription(/settings.invoicing_toggle.elsewhere_hint/);
    expect(screen.getByRole('link', { name: 'settings.invoicing_toggle.elsewhere_link' })).toHaveAttribute('href', '/admin/finance/payments');
    expect(screen.getByText('common.saved_undo.not_saved')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() => expect(h.update).toHaveBeenCalledWith({ invoicing_provider: 'none', invoicing_elsewhere: true }));
  });

  it('"I use other invoicing software" that could not be read is left as it is, never saved as no', async () => {
    Object.assign(h.tenant, { payment_provider: 'offline', invoicing_provider: 'none' });
    h.readError = new Error('boom');
    wrap(<InvoicingToggleForm />);
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() => expect(h.update).toHaveBeenCalledWith({ invoicing_provider: 'none' }));
  });
});
