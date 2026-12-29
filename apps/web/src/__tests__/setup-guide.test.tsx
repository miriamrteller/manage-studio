// @vitest-environment jsdom
/**
 * The "Finish setup" checklist: rows per kind of studio, ticking from real data,
 * skipping, closing, and reopening.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import {
  buildSetupRows,
  EMPTY_FACTS,
  setupFlavour,
  setupProgress,
} from '@/features/setup-guide/lib/setupChecklist';

const h = vi.hoisted(() => ({
  tenant: {} as Record<string, unknown>,
  counts: {} as Record<string, number>,
  legalPublished: false,
}));

vi.mock('@/hooks/useTenant', () => ({ useTenant: () => h.tenant }));
vi.mock('@/lib/supabase', () => {
  const from = (table: string) => {
    const result = { count: h.counts[table] ?? 0, error: null };
    const chain: Record<string, unknown> = {};
    chain.select = () => chain;
    chain.eq = () => chain;
    chain.is = () => chain;
    chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve);
    return chain;
  };
  return {
    supabase: {
      from,
      rpc: async () => ({ data: [{ legal_pages_published: h.legalPublished }], error: null }),
    },
  };
});

import i18n from '@/i18n/i18n';
import { SetupGuideCard, useSetupGuide } from '@/features/setup-guide';

// The three live studios' ticks (22 Dec 2026). Rows come from the ticks, never the skin (audit N5).
const DANCE = { classes: true, projects: false, appointments: true };
const PHOTOGRAPHER = { classes: false, projects: true, appointments: true };
const GENERIC = { classes: false, projects: false, appointments: false };
const ids = (m: typeof GENERIC) => buildSetupRows(EMPTY_FACTS, m).map((r) => r.id);

describe('setup checklist rows', () => {
  it('keeps the rows each live studio sees, from its ticks', () => {
    expect(ids(DANCE)).toEqual(['branding', 'import', 'levels', 'season', 'classes', 'payments', 'legal', 'test_enrolment']);
    expect(ids(PHOTOGRAPHER)).toEqual(['branding', 'import', 'packages', 'payments', 'legal', 'leads', 'first_quote']);
    expect(ids(GENERIC)).toEqual(['branding', 'import', 'offerings', 'payments', 'legal', 'leads']);
    expect(setupFlavour(undefined)).toBe('general');
  });

  it('ticks rows from real data', () => {
    const rows = buildSetupRows({ ...EMPTY_FACTS, hasLogo: true, levels: 2, offerings: 1 }, DANCE);
    expect(rows.filter((r) => r.done).map((r) => r.id)).toEqual(['branding', 'levels', 'classes']);
  });

  // Owner, 28 Dec 2026: "shouldn't there be an import section in the setup?"
  it('bringing in what the studio has is the second step, for every way of working, and ticks from clients or money', () => {
    for (const modes of [DANCE, PHOTOGRAPHER, GENERIC]) {
      expect(ids(modes)[1]).toBe('import');
      const done = (facts: Partial<typeof EMPTY_FACTS>) =>
        buildSetupRows({ ...EMPTY_FACTS, ...facts }, modes).find((r) => r.id === 'import')?.done;
      expect(done({})).toBe(false);
      expect(done({ clients: 1 })).toBe(true);
      expect(done({ moneyImports: 1 })).toBe(true);
    }
    // Starting fresh: Skip counts, like any other step.
    expect(setupProgress(buildSetupRows({ ...EMPTY_FACTS, hasLogo: true }, GENERIC), ['import']).next?.id).toBe('offerings');
  });

  it('adds "Connect online payments" only for studios on online payment, and ticks it when keys are saved', () => {
    const off = buildSetupRows({ ...EMPTY_FACTS }, GENERIC);
    expect(off.map((r) => r.id)).not.toContain('connect_payments');
    const on = buildSetupRows({ ...EMPTY_FACTS, onlinePayments: true, paymentsReady: true }, GENERIC);
    expect(on.map((r) => r.id)).toEqual(['branding', 'import', 'offerings', 'payments', 'connect_payments', 'legal', 'leads']);
    expect(on.find((r) => r.id === 'connect_payments')?.done).toBe(false);
    const saved = buildSetupRows({ ...EMPTY_FACTS, onlinePayments: true, paymentsReady: true, paymentsConnected: true }, GENERIC);
    expect(saved.find((r) => r.id === 'connect_payments')?.done).toBe(true);
  });

  it('counts skipped rows as resolved, and points at the first open row', () => {
    const rows = buildSetupRows({ ...EMPTY_FACTS, hasLogo: true }, PHOTOGRAPHER);
    const p = setupProgress(rows, ['import', 'packages']);
    expect(p).toMatchObject({ resolved: 3, total: 7, complete: false });
    expect(p.next?.id).toBe('payments');
    const all = setupProgress(rows, ['import', 'packages', 'payments', 'leads', 'first_quote']);
    expect(all.complete).toBe(false);
    expect(all.next?.id).toBe('legal');
  });

  it('the legal row cannot be skipped: going live depends on it', () => {
    const rows = buildSetupRows({ ...EMPTY_FACTS, hasLogo: true }, PHOTOGRAPHER);
    const p = setupProgress(rows, ['import', 'packages', 'payments', 'legal', 'leads', 'first_quote']);
    expect(p.complete).toBe(false);
    expect(p.next?.id).toBe('legal');
    const done = setupProgress(buildSetupRows({ ...EMPTY_FACTS, hasLogo: true, legalPublished: true }, PHOTOGRAPHER), [
      'import', 'packages', 'payments', 'leads', 'first_quote',
    ]);
    expect(done.complete).toBe(true);
  });
});

function Harness() {
  const guide = useSetupGuide();
  return (
    <>
      {guide.isLoading ? <p>loading</p> : guide.visible ? <SetupGuideCard guide={guide} /> : <p>hidden</p>}
      <button onClick={guide.reopen}>reopen</button>
    </>
  );
}

function renderHarness() {
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <Harness />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  h.counts = {};
  h.legalPublished = false;
  h.tenant = { id: 't1', vertical: 'dance-studio', payment_provider: 'offline', offline_payment_instructions: '' };
});

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage('en');
});

describe('SetupGuideCard', () => {
  it('shows progress, the next step as one big link, and ticks from data', async () => {
    h.tenant = { ...h.tenant, logo_url: 'https://x/logo.png' };
    h.counts = { categories: 1, people: 1 };
    renderHarness();
    // The set-up wizard counts as a step already done: 4 of 9.
    expect(await screen.findByText("You're 44% there")).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '44');
    expect(screen.getByText('Level: Open for enquiries')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Next: Set up your season\s*About 3 minutes$/ })).toHaveAttribute('href', '/admin/classes/seasons');
    expect(screen.getByRole('link', { name: 'hello@opalswift.com' })).toHaveAttribute('href', 'mailto:hello@opalswift.com');
  });

  it('the import step opens the Import page, which knows it came from the setup', async () => {
    h.tenant = { ...h.tenant, logo_url: 'x' };
    renderHarness();
    expect(await screen.findByRole('link', { name: /^Next: Bring in your clients and payments\s*About 5 minutes$/ })).toHaveAttribute(
      'href', '/admin/import?from=setup',
    );
    const row = screen.getByRole('link', { name: /^Bring in your clients and payments/ }).closest('li')!;
    fireEvent.click(row.querySelector('button')!);
    expect(await screen.findByRole('link', { name: /^Next: Add your levels/ })).toBeInTheDocument();
  });

  it('uses "health declaration" for dance, "contract" for photographers, "service agreement" for others', async () => {
    renderHarness();
    expect(await screen.findByText(/legal details and health declaration/)).toBeInTheDocument();
    cleanup();
    h.tenant = { id: 't1', vertical: 'photographer', payment_provider: 'offline' };
    renderHarness();
    expect(await screen.findByText(/legal details and contract/)).toBeInTheDocument();
    cleanup();
    h.tenant = { id: 't1', vertical: 'generic', payment_provider: 'offline' };
    renderHarness();
    expect(await screen.findByText(/legal details and service agreement/)).toBeInTheDocument();
    expect(screen.queryByText(/waiver/i)).toBeNull();
  });

  it('the legal row says the documents are drafts (nobody waits on it) and has no Skip', async () => {
    renderHarness();
    expect(await screen.findByText("Your legal documents are still drafts. Parents can still sign up, sign and pay.")).toBeInTheDocument();
    const legalRow = screen.getByRole('link', { name: /legal details and health declaration/ }).closest('li')!;
    expect(legalRow.querySelector('button')).toBeNull();
  });

  it('a new Grow studio sees "Connect online payments" linking to Settings → Payments', async () => {
    h.tenant = { id: 't1', vertical: 'generic', payment_provider: 'grow', payment_provider_secret_configured: false };
    renderHarness();
    const link = await screen.findByRole('link', { name: /Connect online payments/ });
    expect(link).toHaveAttribute('href', '/admin/settings?tab=payment');
  });

  it('skip and undo update the count; the choice is kept', async () => {
    renderHarness();
    await screen.findByText("You're 11% there");
    fireEvent.click(screen.getAllByRole('button', { name: 'Skip' })[0]);
    expect(screen.getByText("You're 22% there")).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem('setup-guide:t1')!).skipped).toEqual(['branding']);
    fireEvent.click(screen.getByRole('button', { name: 'Undo skip' }));
    expect(screen.getByText("You're 11% there")).toBeInTheDocument();
  });

  it('close hides it and reopen brings it back, even when everything is done', async () => {
    renderHarness();
    await screen.findByText("You're 11% there");
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByText('hidden')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'reopen' }));
    expect(await screen.findByText("You're 11% there")).toBeInTheDocument();
  });

  it('hides itself once every row is done', async () => {
    h.tenant = { ...h.tenant, logo_url: 'x', offline_payment_instructions: 'Cash' };
    h.counts = { categories: 1, seasons: 1, offerings: 1, engagements: 1, people: 3 };
    h.legalPublished = true;
    renderHarness();
    await waitFor(() => expect(screen.getByText('hidden')).toBeInTheDocument());
  });

  it('is in Hebrew too', async () => {
    await i18n.changeLanguage('he');
    renderHarness();
    expect(await screen.findByText('הגעתם ל-11%')).toBeInTheDocument();
    expect(screen.getByText('שלב: מתחילים')).toBeInTheDocument();
  });
});
