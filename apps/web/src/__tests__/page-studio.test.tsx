/**
 * Slow opening (29 Dec 2026): the app asked which studio it is only after its files had loaded. The
 * page now asks first (src/lib/pageStudio.ts); the app takes that answer once, and only that one.
 */
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: { rpc } }));

import { useTenantQuery } from '../hooks/useTenant';
import {
  PAGE_STUDIO_FRESH_MS,
  PAGE_STUDIO_WAIT_MS,
  pageStudioScript,
  studioFromPage,
  studioLanguageFromPage,
  studioLanguageOnItsWay,
} from '../lib/pageStudio';
import { queryKeys } from '../lib/queryKeys';

const row = { id: 't-1', name: 'Studio', tenant_subdomain: 'mystudio', language_default: 'he', skin: 'generic', labels: {}, enabled_features: [] };
const LOOKUP = 'https://p.supabase.co/rest/v1/rpc/get_tenant_config_by_subdomain?p_subdomain=mystudio&apikey=k';

/** Opens a page that asks about `site`: runs the Worker's real script against this answer. */
function openPage(site: string, reply: () => Promise<Response>) {
  const code = pageStudioScript(site, LOOKUP).replace(/^<script>|<\/script>$/g, '');
  const asked = vi.fn(reply);
  new Function('window', 'fetch', code)(Object.assign(window, { fetch: asked }), asked);
  return asked;
}
const json = (value: unknown) => async () => new Response(JSON.stringify(value));
const settled = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const realFetch = window.fetch;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.stubEnv('VITE_APP_ROOT_DOMAIN', 'opalswift.com');
  Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, hostname: 'mystudio.opalswift.com' } });
  vi.spyOn(performance, 'now').mockReturnValue(500);
  rpc.mockResolvedValue({ data: [{ ...row, name: 'From the database' }], error: null });
});
afterEach(() => {
  vi.useRealTimers();
  delete (window as { __studio?: unknown }).__studio;
  window.fetch = realFetch;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rpc.mockReset();
});

describe('the studio the page asked for', () => {
  it('is there from the first draw when the answer is already in, with no second lookup', async () => {
    openPage('mystudio', json([row]));
    await settled();
    const { result } = renderHook(() => useTenantQuery(), { wrapper });
    expect(result.current).toMatchObject({ isLoading: false, notFound: false, tenant: { id: 't-1', name: 'Studio' } });
    await settled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('is waited for when it is still on its way, with no second lookup', async () => {
    let answer: (r: Response) => void = () => undefined;
    openPage('mystudio', () => new Promise((resolve) => { answer = resolve; }));
    const { result } = renderHook(() => useTenantQuery(), { wrapper });
    expect(result.current.isLoading).toBe(true);
    answer(new Response(JSON.stringify([row])));
    await waitFor(() => expect(result.current.tenant?.name).toBe('Studio'));
    expect(rpc).not.toHaveBeenCalled();
  });

  it('gives way to the database as soon as a setting is saved', async () => {
    openPage('mystudio', json([row]));
    await settled();
    const { result } = renderHook(() => useTenantQuery(), { wrapper });
    expect(result.current.tenant?.name).toBe('Studio');
    await act(() => client.invalidateQueries({ queryKey: queryKeys.tenant() }));
    await waitFor(() => expect(result.current.tenant?.name).toBe('From the database'));
  });

  it('gives way to the database after a save also when the app had to wait for it', async () => {
    openPage('mystudio', json([row]));
    const { result } = renderHook(() => useTenantQuery(), { wrapper });
    await waitFor(() => expect(result.current.tenant?.name).toBe('Studio'));
    await act(() => client.invalidateQueries({ queryKey: queryKeys.tenant() }));
    await waitFor(() => expect(result.current.tenant?.name).toBe('From the database'));
  });

  it('says so when there is no studio at this address', async () => {
    openPage('mystudio', json([]));
    const { result } = renderHook(() => useTenantQuery(), { wrapper });
    await waitFor(() => expect(result.current.notFound).toBe(true));
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each<[string, () => unknown]>([
    ["is another site's", () => openPage('other', json([row]))],
    ['has no id', () => openPage('mystudio', json([{ name: 'x' }]))],
    ['is not a list', () => openPage('mystudio', json({ message: 'no' }))],
    ['was refused', () => openPage('mystudio', async () => new Response('no', { status: 500 }))],
    ['never came', () => openPage('mystudio', () => Promise.reject(new Error('offline')))],
    ['was never asked for', () => undefined],
    ['is from a page opened a while ago', () => {
      openPage('mystudio', json([row]));
      vi.mocked(performance.now).mockReturnValue(PAGE_STUDIO_FRESH_MS + 1);
    }],
  ])('is not used when it %s: the database is asked, as before', async (_name, arrange) => {
    arrange();
    const { result } = renderHook(() => useTenantQuery(), { wrapper });
    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.tenant?.name).toBe('From the database'));
  });

  it('is not waited for longer than a few seconds', async () => {
    vi.useFakeTimers();
    openPage('mystudio', () => new Promise(() => undefined));
    const { result } = renderHook(() => useTenantQuery(), { wrapper });
    await act(() => vi.advanceTimersByTimeAsync(PAGE_STUDIO_WAIT_MS - 1));
    expect(rpc).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(50)); // a moment for the answer to be drawn
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(result.current.tenant?.name).toBe('From the database');
  });

  it('tells the first screen which language the studio works in, once it is known', async () => {
    expect(studioLanguageFromPage()).toBeNull();
    expect(studioLanguageOnItsWay()).toBeNull();
    openPage('mystudio', json([row]));
    expect(studioLanguageFromPage()).toBeNull();
    await studioLanguageOnItsWay();
    expect(studioLanguageFromPage()).toBe('he');
    expect(studioLanguageOnItsWay()).toBeNull();
    expect(studioFromPage(null)).toBeNull();
  });

  it('cannot be broken out of by an address', () => {
    const script = pageStudioScript('</script><img>\u2028', 'https://x/?a=</script>');
    expect(script.match(/<\/script>/g)).toHaveLength(1);
    expect(script).not.toMatch(/<img>|\u2028/);
  });
});
