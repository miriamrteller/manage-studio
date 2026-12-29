/**
 * Slow opening (29 Dec 2026): the app waited for its own studio lookup after its files had loaded.
 * It now starts from the details the page brought (worker/page.ts), and only from those.
 */
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: { rpc } }));

import { useTenantQuery } from '../hooks/useTenant';
import { PAGE_STUDIO_FRESH_MS, PAGE_STUDIO_ID, pageStudioTag, studioFromPage, studioLanguageFromPage } from '../lib/pageStudio';
import { queryKeys } from '../lib/queryKeys';

const row = { id: 't-1', name: 'Studio', tenant_subdomain: 'mystudio', language_default: 'he', skin: 'generic', labels: {}, enabled_features: [] };
const send = (site: string, value: object = row) => {
  document.getElementById(PAGE_STUDIO_ID)?.remove();
  document.head.insertAdjacentHTML('beforeend', pageStudioTag(site, value));
};

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.stubEnv('VITE_APP_ROOT_DOMAIN', 'opalswift.com');
  Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, hostname: 'mystudio.opalswift.com' } });
  vi.spyOn(performance, 'now').mockReturnValue(500);
  rpc.mockResolvedValue({ data: [{ ...row, name: 'From the database' }], error: null });
});
afterEach(() => {
  document.getElementById(PAGE_STUDIO_ID)?.remove();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rpc.mockReset();
});

describe('the studio sent with the page', () => {
  it('is there from the first draw, with no second lookup', async () => {
    send('mystudio');
    const { result } = renderHook(() => useTenantQuery(), { wrapper });
    expect(result.current).toMatchObject({ isLoading: false, notFound: false, tenant: { id: 't-1', name: 'Studio' } });
    await act(async () => { await Promise.resolve(); });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('gives way to the database as soon as a setting is saved', async () => {
    send('mystudio');
    const { result } = renderHook(() => useTenantQuery(), { wrapper });
    await act(() => client.invalidateQueries({ queryKey: queryKeys.tenant() }));
    await waitFor(() => expect(result.current.tenant?.name).toBe('From the database'));
  });

  it.each([
    ["is another site's", () => send('other')],
    ['has no id', () => send('mystudio', { name: 'x' })],
    ['is missing', () => undefined],
    ['is not readable', () => document.head.insertAdjacentHTML('beforeend', `<script type="application/json" id="${PAGE_STUDIO_ID}">{oops</script>`)],
    ['is from a page opened a while ago', () => { send('mystudio'); vi.mocked(performance.now).mockReturnValue(PAGE_STUDIO_FRESH_MS + 1); }],
    ['is from the browser\'s saved copy (Back)', () => {
      send('mystudio');
      Object.defineProperty(performance, 'getEntriesByType', { configurable: true, value: () => [{ type: 'back_forward' }] });
    }],
  ])('is not used when it %s: the database is asked, as before', async (_name, arrange) => {
    const original = Object.getOwnPropertyDescriptor(performance, 'getEntriesByType');
    arrange();
    const { result } = renderHook(() => useTenantQuery(), { wrapper });
    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.tenant?.name).toBe('From the database'));
    if (original) Object.defineProperty(performance, 'getEntriesByType', original);
    else delete (performance as { getEntriesByType?: unknown }).getEntriesByType;
  });

  it('tells the first screen which language the studio works in', () => {
    expect(studioLanguageFromPage()).toBeNull();
    send('mystudio');
    expect(studioLanguageFromPage()).toBe('he');
    expect(studioFromPage(null)).toBeNull();
  });
});
