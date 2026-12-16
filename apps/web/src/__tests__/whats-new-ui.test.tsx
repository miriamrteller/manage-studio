// @vitest-environment jsdom
/**
 * "Get new features early" switch and the "What's new" dialog. Fakes only.
 * Run: pnpm -C apps/web test whats-new-ui.test.tsx
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const { rpc, sendFeedback } = vi.hoisted(() => ({ rpc: vi.fn(), sendFeedback: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }));
vi.mock('@/lib/monitoring/sendFeedback', () => ({ sendFeedback }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1', subdomain: 'creativeballet' }) }));
vi.mock('@/lib/devStudioPicker', () => ({ isDevStudioPickerOn: () => false }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, string>) => (opts?.month ? `${key}:${opts.month}` : key),
    i18n: { language: 'en' },
  }),
}));

import { EarlyFeaturesSetting } from '../features/whats-new/EarlyFeaturesSetting';
import { WhatsNewDialog } from '../features/whats-new/WhatsNewDialog';

const wrap = (ui: ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

afterEach(() => {
  cleanup();
  rpc.mockReset();
  sendFeedback.mockReset();
});

describe('Get new features early', () => {
  it('starts off and saves through the audited call', async () => {
    rpc.mockImplementation(async (name: string) => (name === 'tenant_early_features' ? { data: false, error: null } : { data: null, error: null }));
    wrap(<EarlyFeaturesSetting />);
    const sw = await screen.findByRole('switch', { name: 'whats_new.setting.label' });
    await waitFor(() => expect(sw).not.toBeDisabled());
    expect(sw).not.toBeChecked();
    fireEvent.click(sw);
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('set_tenant_early_features', { p_tenant_id: 't1', p_on: true }),
    );
  });
});

describe("What's new dialog", () => {
  const months: [string, { id: string; liveOn: string; tour?: string; needsAction?: boolean }[]][] = [
    ['2027-01', [
      { id: 'b', liveOn: '2026-12-20', needsAction: true },
      { id: 'a', liveOn: '2026-12-05', tour: 'new_class' },
    ]],
  ];

  it('shows the month, the action box first, Show me, and closes', () => {
    const onClose = vi.fn();
    const onShowMe = vi.fn();
    wrap(<WhatsNewDialog open onClose={onClose} months={months} mode="popup" tenantId="t1" onShowMe={onShowMe} />);
    expect(screen.getByRole('heading', { name: /whats_new.title_month:/ })).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent('whats_new.items.b.action');
    fireEvent.click(screen.getByRole('button', { name: 'whats_new.show_me' }));
    expect(onClose).toHaveBeenCalled();
    expect(onShowMe).toHaveBeenCalledWith('new_class');
  });

  it('feedback is optional and goes to the feedback inbox', async () => {
    sendFeedback.mockResolvedValue(true);
    wrap(<WhatsNewDialog open onClose={vi.fn()} months={months} mode="history" tenantId="t1" onShowMe={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'whats_new.feedback_send' })).toBeNull();
    fireEvent.change(screen.getByLabelText('whats_new.feedback_label'), { target: { value: 'Love it' } });
    fireEvent.click(screen.getByRole('button', { name: 'whats_new.feedback_send' }));
    await waitFor(() =>
      expect(sendFeedback).toHaveBeenCalledWith({ kind: 'idea', message: "What's new: Love it", tenantId: 't1' }),
    );
    expect(await screen.findByText('whats_new.feedback_sent')).toBeInTheDocument();
  });
});
