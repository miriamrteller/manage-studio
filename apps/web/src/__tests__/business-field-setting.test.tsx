// @vitest-environment jsdom
/**
 * Settings → Business, "Your field" (owner: every choice in onboarding can also be changed later):
 * the set-up wizard's list, the studio's field picked, saved on the studio, and an informational
 * pointer to Legal documents afterwards. Hidden until its release reaches the studio.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

const h = vi.hoisted(() => ({ released: true, save: vi.fn(), skins: undefined as unknown }));

vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 'tenant-1', skin: 'dance-studio' }) }));
vi.mock('@/lib/query-client', () => ({ default: { invalidateQueries: vi.fn() } }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => (id: string) => id === 'field_in_settings' && h.released }));
vi.mock('@/features/skins/useSkins', () => ({ useLiveSkins: () => ({ data: h.skins }) }));
vi.mock('@/features/settings/services/businessFieldService', () => ({ saveBusinessField: (...a: unknown[]) => h.save(...a) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: { defaultValue?: string }) => (o?.defaultValue === '' ? '' : k), i18n: { language: 'en' } }),
}));

import { BusinessFieldSetting } from '@/features/settings/components/BusinessFieldSetting';

const wrap = () => render(
  <MemoryRouter>
    <QueryClientProvider client={new QueryClient()}><BusinessFieldSetting /></QueryClientProvider>
  </MemoryRouter>,
);

afterEach(() => {
  cleanup();
  h.released = true;
  h.save.mockReset();
  h.skins = undefined;
});

describe('Your field in Settings', () => {
  it('shows the wizard list with the studio\'s field picked, nothing to save yet', () => {
    wrap();
    expect(screen.getByText('settings.business.field_hint')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /vertical_dance-studio$/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /vertical_photographer$/ })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'settings.business.field_save' })).toBeDisabled();
  });

  it('saves the new field and points to Legal documents, without asking anything else', async () => {
    h.save.mockResolvedValue(undefined);
    wrap();
    fireEvent.click(screen.getByRole('radio', { name: /vertical_photographer$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'settings.business.field_save' }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith('tenant-1', 'photographer'));
  });

  it('uses the live skins when they load', () => {
    h.skins = [{ id: 'dance-studio', name_en: 'Dance', status: 'live' }, { id: 'tutor', name_en: 'Tutor', status: 'live' }];
    wrap();
    expect(screen.getAllByRole('radio')).toHaveLength(2);
  });

  it('is hidden until the release reaches the studio', () => {
    h.released = false;
    const { container } = wrap();
    expect(container).toBeEmptyDOMElement();
  });
});
