// @vitest-environment jsdom
/**
 * Platform → Billing → "Due to be deleted" (owner, 31 Dec 2026): the list of studios that stopped
 * paying, why one is held, Keep, Try again and the off switch. A list that can't be read says so
 * (never an empty list), and a second press while saving does nothing.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';

const h = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn(), overview: null as unknown, fail: false }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: h.rpc, functions: { invoke: h.invoke } } }));

import i18n from '@/i18n/i18n';
import { StudioDeletions } from '@/features/platform/components/StudioDeletions';

const STUDIO = {
  tenant_id: 't1', name: 'Harbour Yoga', stopped_at: '2027-01-01T00:00:00Z', reason: 'trial', paid_before: false,
  hold: null, closed_at: null,
  sent: { email1: { at: '2027-03-02T00:00:00Z', delivered: true } }, files: [],
};

function renderIt() {
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <StudioDeletions />
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

beforeEach(async () => {
  h.fail = false;
  h.overview = { switched_on: true, copy_opened_at: '2027-02-01T00:00:00Z', studios: [STUDIO], kept: [], deleted: [{ subdomain: 'x', reason: 'trial', deleted_at: '2027-01-01' }] };
  h.rpc.mockReset().mockImplementation(async (name: string) => {
    if (name === 'platform_studio_deletions') return h.fail ? { data: null, error: { message: 'boom' } } : { data: h.overview, error: null };
    return { data: null, error: null };
  });
  await i18n.changeLanguage('en');
});
afterEach(cleanup);

describe('Due to be deleted', () => {
  it('lists each studio with its closing day, what was sent and its state', async () => {
    renderIt();
    expect(await screen.findByText('Harbour Yoga')).toBeInTheDocument();
    expect(screen.getByText('30 days')).toBeInTheDocument();
    expect(screen.getByText('On its way')).toBeInTheDocument();
    expect(screen.getByText('Deleting is on.')).toBeInTheDocument();
    expect(screen.getByText('1 studio deleted so far.')).toBeInTheDocument();
  });

  it('says why a studio is held, and offers Try again only when its files email was not delivered', async () => {
    h.overview = { switched_on: true, copy_opened_at: '2027-02-01T00:00:00Z', studios: [{ ...STUDIO, hold: 'not_delivered' }], kept: [], deleted: [] };
    renderIt();
    expect(await screen.findByText("Held: the files email wasn't delivered")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('platform_retry_studio_deletion', { p_tenant_id: 't1' }));
  });

  it('a studio held for a payment with no answer: "nothing was paid" is saved once', async () => {
    h.overview = { switched_on: true, copy_opened_at: '2027-02-01T00:00:00Z', studios: [{ ...STUDIO, hold: 'payment_waiting' }], kept: [], deleted: [] };
    renderIt();
    const button = await screen.findByRole('button', { name: 'I checked: nothing was paid' });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('platform_studio_nothing_paid', { p_tenant_id: 't1' }));
    expect(h.rpc.mock.calls.filter(([n]) => n === 'platform_studio_nothing_paid')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('until a real copy was opened: says so, shows no closing day, and records it once', async () => {
    h.overview = { switched_on: true, copy_opened_at: null, studios: [{ ...STUDIO, hold: 'copy_not_opened', sent: {} }], kept: [], deleted: [] };
    renderIt();
    expect(await screen.findByText(/must be opened with the backup key/)).toBeInTheDocument();
    expect(screen.getByText('Held: waiting for the copy test')).toBeInTheDocument();
    expect(screen.queryByText(/2027/)).not.toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'I opened a real copy' });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('platform_studio_copy_opened'));
    expect(h.rpc.mock.calls.filter(([n]) => n === 'platform_studio_copy_opened')).toHaveLength(1);
  });

  it('once a copy was opened, the button is gone', async () => {
    renderIt();
    expect(await screen.findByText(/^A real copy was opened on/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'I opened a real copy' })).not.toBeInTheDocument();
  });

  it('a new backup key: the copy test starts again, saved once', async () => {
    renderIt();
    const button = await screen.findByRole('button', { name: 'The backup key changed: test again' });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('platform_studio_copy_test_again'));
    expect(h.rpc.mock.calls.filter(([n]) => n === 'platform_studio_copy_test_again')).toHaveLength(1);
  });

  it('a list that cannot be read says so, never an empty list', async () => {
    h.fail = true;
    renderIt();
    expect(await screen.findByText("The list couldn't be loaded.")).toBeInTheDocument();
    expect(screen.queryByText('No studio is on its way to being deleted.')).not.toBeInTheDocument();
  });

  it('a missing answer is a failure too', async () => {
    h.overview = null;
    renderIt();
    expect(await screen.findByText("The list couldn't be loaded.")).toBeInTheDocument();
  });

  it('Keep saves once, however many times it is pressed', async () => {
    let release: () => void = () => {};
    h.rpc.mockImplementation(async (name: string) => {
      if (name === 'platform_studio_deletions') return { data: h.overview, error: null };
      if (name === 'platform_set_studio_deletion_keep') await new Promise<void>((r) => { release = r; });
      return { data: null, error: null };
    });
    renderIt();
    const keep = await screen.findByRole('button', { name: 'Keep' });
    fireEvent.click(keep);
    fireEvent.click(keep);
    await waitFor(() => expect(keep).toBeDisabled());
    release();
    expect(h.rpc.mock.calls.filter(([n]) => n === 'platform_set_studio_deletion_keep')).toHaveLength(1);
  });

  it('the off switch saves and says when it fails', async () => {
    h.rpc.mockImplementation(async (name: string) => {
      if (name === 'platform_studio_deletions') return { data: h.overview, error: null };
      if (name === 'platform_set_studio_deletion') return { data: null, error: { message: 'refused' } };
      return { data: null, error: null };
    });
    renderIt();
    fireEvent.click(await screen.findByRole('button', { name: 'Switch off' }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('platform_set_studio_deletion', { p_on: false }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('reads in Hebrew', async () => {
    await i18n.changeLanguage('he');
    renderIt();
    expect(await screen.findByText('ממתינים למחיקה')).toBeInTheDocument();
  });
});
