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

const h = vi.hoisted(() => ({ released: true, save: vi.fn(), skins: undefined as unknown, tenantSkin: 'dance-studio' }));

vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 'tenant-1', skin: h.tenantSkin }) }));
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
  h.tenantSkin = 'dance-studio';
});

describe('Your field in Settings', () => {
  it('shows the wizard list with the studio\'s field picked, nothing to save yet', () => {
    wrap();
    expect(screen.getByText('settings.business.field_hint')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /vertical_dance-studio$/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /vertical_photographer$/ })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'settings.business.field_save' })).toBeDisabled();
  });

  it('before saving, says what changes and what stays, then saves on a yes', async () => {
    h.save.mockResolvedValue(undefined);
    wrap();
    fireEvent.click(screen.getByRole('radio', { name: /vertical_photographer$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'settings.business.field_save' }));
    expect(screen.getByText('settings.business.field_confirm_title')).toBeInTheDocument();
    expect(screen.getByText('settings.business.field_confirm_changes')).toBeInTheDocument();
    expect(screen.getByText('settings.business.field_confirm_stays')).toBeInTheDocument();
    // Dance has no service agreement; photography has one, and its own email wording.
    expect(screen.getByText('settings.business.field_confirm_agreement')).toBeInTheDocument();
    expect(screen.getByText('settings.business.field_confirm_emails')).toBeInTheDocument();
    expect(h.save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'settings.business.field_confirm_yes' }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith('tenant-1', 'photographer'));
  });

  it('mentions the agreement and email wording only when they change', () => {
    h.tenantSkin = 'photographer';
    wrap();
    fireEvent.click(screen.getByRole('radio', { name: /vertical_beautician$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'settings.business.field_save' }));
    // Photographer and beautician agreements differ (their own add-ons); emails change leaving photography.
    expect(screen.getByText('settings.business.field_confirm_agreement')).toBeInTheDocument();
    expect(screen.getByText('settings.business.field_confirm_emails')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'settings.business.field_confirm_back' }));
    cleanup();
    h.tenantSkin = 'beautician';
    wrap();
    fireEvent.click(screen.getByRole('radio', { name: /vertical_generic$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'settings.business.field_save' }));
    expect(screen.getByText('settings.business.field_confirm_agreement')).toBeInTheDocument();
    expect(screen.queryByText('settings.business.field_confirm_emails')).toBeNull();
  });

  it('Back saves nothing', () => {
    wrap();
    fireEvent.click(screen.getByRole('radio', { name: /vertical_photographer$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'settings.business.field_save' }));
    fireEvent.click(screen.getByRole('button', { name: 'settings.business.field_confirm_back' }));
    expect(h.save).not.toHaveBeenCalled();
    expect(screen.getByRole('radio', { name: /vertical_photographer$/ })).toBeChecked();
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
