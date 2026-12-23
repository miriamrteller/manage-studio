// @vitest-environment jsdom
/**
 * Change web address later (owner: every choice in onboarding can also be changed later):
 * Settings shows the address, "Change web address" checks the new one is free and saves it,
 * and says the old one forwards. Old addresses send visitors to the same page on the new one.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ released: true, used: false, free: vi.fn(), change: vi.fn(), rpc: vi.fn() }));

vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 'tenant-1', subdomain: 'oldname' }) }));
vi.mock('@/lib/query-client', () => ({ default: { invalidateQueries: vi.fn() } }));
vi.mock('@/lib/tenantUrl', () => ({ appRootDomain: () => 'opalswift.com', tenantOrigin: (s: string) => `https://${s}.opalswift.com` }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => h.rpc(...a) } }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => (id: string) => id === 'web_address_in_settings' && h.released }));
vi.mock('@/features/settings/services/webAddressService', () => ({
  isWebAddressFree: (...a: unknown[]) => h.free(...a),
  changeWebAddress: (...a: unknown[]) => h.change(...a),
  webAddressChangeUsed: async () => h.used,
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: { address?: string }) => (o?.address ? `${k}:${o.address}` : k) }),
}));

import { WebAddressSetting } from '@/features/settings/components/WebAddressSetting';
import { isValidWebAddress } from '@shared/webAddress';
import { movedStudioUrl, movedSubdomain } from '@/lib/movedStudio';

const wrap = () => render(<QueryClientProvider client={new QueryClient()}><WebAddressSetting /></QueryClientProvider>);

afterEach(() => {
  cleanup();
  h.released = true;
  h.used = false;
  h.free.mockReset();
  h.change.mockReset();
  h.rpc.mockReset();
});

describe('Web address in Settings', () => {
  it('shows the address, then changes it once the new one is free, and says the old one forwards', async () => {
    h.free.mockResolvedValue(true);
    h.change.mockResolvedValue('newname');
    wrap();
    expect(screen.getByText('oldname.opalswift.com')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'settings.hub.web_address_change' }));
    const input = screen.getByLabelText('settings.hub.web_address_new');
    expect(input).toHaveValue('oldname');
    fireEvent.change(input, { target: { value: 'NewName ' } });
    fireEvent.click(screen.getByRole('button', { name: 'settings.hub.web_address_continue' }));
    // Before anything changes: old and new address, what happens, once only, and a yes.
    expect(await screen.findByText('settings.hub.web_address_confirm_title')).toBeInTheDocument();
    expect(h.free).toHaveBeenCalledWith('newname');
    expect(screen.getByText('settings.hub.web_address_confirm_from:oldname.opalswift.com')).toBeInTheDocument();
    expect(screen.getByText('settings.hub.web_address_confirm_to:newname.opalswift.com')).toBeInTheDocument();
    for (const k of ['new', 'forward', 'kept', 'once']) expect(screen.getByText(`settings.hub.web_address_confirm_${k}`)).toBeInTheDocument();
    expect(h.change).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'settings.hub.web_address_confirm_yes' }));
    await waitFor(() => expect(h.change).toHaveBeenCalledWith('newname'));
    expect(await screen.findByText('settings.hub.web_address_saved:newname.opalswift.com')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'settings.hub.web_address_open' })).toBeInTheDocument();
  });

  it('a taken or badly written address says so and changes nothing', async () => {
    h.free.mockResolvedValue(false);
    wrap();
    fireEvent.click(screen.getByRole('button', { name: 'settings.hub.web_address_change' }));
    fireEvent.change(screen.getByLabelText('settings.hub.web_address_new'), { target: { value: 'taken' } });
    fireEvent.click(screen.getByRole('button', { name: 'settings.hub.web_address_continue' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('settings.hub.web_address_taken');
    fireEvent.change(screen.getByLabelText('settings.hub.web_address_new'), { target: { value: '-x' } });
    fireEvent.click(screen.getByRole('button', { name: 'settings.hub.web_address_continue' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('settings.hub.web_address_invalid');
    expect(h.change).not.toHaveBeenCalled();
  });

  it('Back changes nothing', async () => {
    h.free.mockResolvedValue(true);
    wrap();
    fireEvent.click(screen.getByRole('button', { name: 'settings.hub.web_address_change' }));
    fireEvent.change(screen.getByLabelText('settings.hub.web_address_new'), { target: { value: 'newname' } });
    fireEvent.click(screen.getByRole('button', { name: 'settings.hub.web_address_continue' }));
    fireEvent.click(await screen.findByRole('button', { name: 'settings.hub.web_address_confirm_back' }));
    expect(h.change).not.toHaveBeenCalled();
    expect(screen.getByLabelText('settings.hub.web_address_new')).toHaveValue('newname');
  });

  it('once the one change is used, it says to write to us instead of offering another', async () => {
    h.used = true;
    wrap();
    expect(await screen.findByText('settings.hub.web_address_used')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'settings.hub.web_address_change' })).toBeNull();
  });

  it('before the release reaches the studio, the address is read-only as before', () => {
    h.released = false;
    wrap();
    expect(screen.getByDisplayValue('oldname')).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'settings.hub.web_address_change' })).toBeNull();
  });

  it('follows the same address rule as the wizard', () => {
    expect(['a', 'abc', 'my-studio', 'a1b'].every(isValidWebAddress)).toBe(true);
    expect(['', '-abc', 'abc-', 'a_b', 'My'].some(isValidWebAddress)).toBe(false);
  });
});

describe('old addresses forward', () => {
  it('finds the new address for an old one, and opens the same page there', async () => {
    h.rpc.mockResolvedValue({ data: 'newname', error: null });
    expect(await movedSubdomain('oldname')).toBe('newname');
    expect(h.rpc).toHaveBeenCalledWith('current_subdomain_for', { p_subdomain: 'oldname' });
    expect(movedStudioUrl('newname', { pathname: '/enrol', search: '?class=1', hash: '#top' })).toBe('https://newname.opalswift.com/enrol?class=1#top');
    h.rpc.mockResolvedValue({ data: null, error: null });
    expect(await movedSubdomain('nobody')).toBeNull();
  });
});
