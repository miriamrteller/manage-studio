// @vitest-environment jsdom
/**
 * Lead form "Email each new sign-up from my website form": the tick saves the moment it is
 * tapped, with "Saved. Undo", and saves only the tick (wording being typed waits for Save).
 * Same rule as bug classes-off-never-saved (24 Dec 2026). Fakes only.
 * Run: pnpm -C apps/web test lead-thank-you-tick.test.tsx
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LeadThankYouSetting } from '../features/settings/components/LeadThankYouSetting';

const { save } = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock('@/services/tenantSettings', () => ({
  readTenantSetting: async () => ({ enabled: false, subject_en: 'Saved subject' }),
  saveTenantSettings: (...a: unknown[]) => save(...a),
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1' }) }));
vi.mock('@/i18n/useLanguagesLoaded', () => ({ useLanguagesLoaded: () => true }));
vi.mock('@/lib/query-client', () => ({ default: { invalidateQueries: vi.fn() } }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { t: (k: string, o: { lng: string }) => `${k}:${o.lng}` } }),
}));

describe('Lead form thank-you tick', () => {
  it('saves at once, only the tick, and Undo puts it back', async () => {
    save.mockResolvedValue(undefined);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <LeadThankYouSetting />
      </QueryClientProvider>,
    );
    const tick = await screen.findByRole('checkbox', { name: 'settings.lead_thank_you.label' });
    fireEvent.change(screen.getByLabelText('settings.lead_thank_you.subject_en'), { target: { value: 'Typed, not saved' } });
    fireEvent.click(tick);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][1].lead_thank_you).toMatchObject({ enabled: true, subject_en: 'Saved subject' });
    fireEvent.click(await screen.findByRole('button', { name: 'common.saved_undo.undo' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1][1].lead_thank_you).toMatchObject({ enabled: false });
    expect(tick).not.toBeChecked();
  });
});
