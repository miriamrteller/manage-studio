// @vitest-environment jsdom
/**
 * Settings → Discounts: a discount's on/off switch saves the moment it is tapped, with
 * "Saved. Undo", and saves only the switch (amounts being typed wait for Save). Same rule as
 * every Settings switch since bug classes-off-never-saved (24 Dec 2026). Fakes only.
 * Run: pnpm -C apps/web test class-discount-switch.test.tsx
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ClassDiscountSettings } from '../features/settings/components/ClassDiscountSettings';
import { DEFAULT_CLASS_DISCOUNTS } from '../features/settings/lib/classDiscounts';

const { upsert } = vi.hoisted(() => ({ upsert: vi.fn() }));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
      upsert: (row: unknown) => upsert(row),
    }),
  },
}));
vi.mock('@/hooks/useTenant', () => ({
  useTenant: () => ({ id: 't1', currency: 'ILS', profile: { teachesClasses: true } }),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

describe('Discounts switch', () => {
  it('saves at once, only the switch, and Undo puts it back', async () => {
    upsert.mockResolvedValue({ error: null });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ClassDiscountSettings />
      </QueryClientProvider>,
    );
    const sibling = await screen.findByRole('checkbox', { name: 'settings.class_discounts.sibling_switch' });
    await waitFor(() => expect(sibling).not.toBeDisabled());
    // An amount typed but not saved stays out of the switch's save.
    fireEvent.change(screen.getAllByRole('spinbutton')[0], { target: { value: '42' } });
    fireEvent.click(sibling);
    await waitFor(() => expect(upsert).toHaveBeenCalledTimes(1));
    expect(upsert.mock.calls[0][0]).toMatchObject({
      tenant_id: 't1',
      sibling_enabled: true,
      sibling_value: DEFAULT_CLASS_DISCOUNTS.sibling_value,
    });
    fireEvent.click(await screen.findByRole('button', { name: 'common.saved_undo.undo' }));
    await waitFor(() => expect(upsert).toHaveBeenCalledTimes(2));
    expect(upsert.mock.calls[1][0]).toMatchObject({ sibling_enabled: false });
    expect(sibling).not.toBeChecked();
  });
});
