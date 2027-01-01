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
  setupFirstChoices,
  setupFlavour,
  setupProgress,
} from '@shared/setupChecklist';

const h = vi.hoisted(() => ({
  tenant: {} as Record<string, unknown>,
  counts: {} as Record<string, number>,
  legalPublished: false,
  /** The studio's saved choices (tenants.setup_first, setup_skipped), and whether saving works. */
  choices: { setup_first: null as string | null, setup_skipped: null as string[] | null },
  saves: [] as unknown[],
  saveFails: false as boolean | ((step: string) => boolean),
}));

vi.mock('@/hooks/useTenant', () => ({ useTenant: () => h.tenant }));
vi.mock('@/lib/supabase', () => {
  const from = (table: string) => {
    const result = { count: h.counts[table] ?? 0, error: null };
    const chain: Record<string, unknown> = {};
    chain.select = () => chain;
    chain.eq = () => chain;
    chain.is = () => chain;
    chain.single = async () => ({ data: { ...h.choices }, error: null });
    chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve);
    return chain;
  };
  return {
    supabase: {
      from,
      rpc: async (name: string, args: Record<string, unknown>) => {
        if (name === 'get_tenant_legal_profile') return { data: [{ legal_pages_published: h.legalPublished }], error: null };
        h.saves.push([name, args.p_first ?? args.p_step]);
        if (typeof h.saveFails === 'function' ? h.saveFails(String(args.p_step)) : h.saveFails) return { data: null, error: new Error('offline') };
        if (name === 'set_setup_first') h.choices.setup_first = args.p_first as string;
        if (name === 'set_setup_step_skipped') {
          const others = (h.choices.setup_skipped ?? []).filter((id) => id !== args.p_step);
          h.choices.setup_skipped = args.p_skipped ? [...others, args.p_step as string] : others;
        }
        return { data: null, error: null };
      },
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
  h.choices = { setup_first: null, setup_skipped: null };
  h.saves = [];
  h.saveFails = false;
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

  it.each(['takbull', 'ypay', 'grow'])('on %s, the step is ticked once its keys are saved', async (payment_provider) => {
    const rowOf = async () => (await screen.findByRole('link', { name: /Connect online payments/ })).textContent;
    h.tenant = { id: 't1', vertical: 'generic', payment_provider, payment_provider_secret_configured: false };
    const { unmount } = renderHarness();
    expect(await rowOf()).toContain('to do');
    unmount();
    h.tenant = { ...h.tenant, payment_provider_secret_configured: true };
    renderHarness();
    expect(await rowOf()).toContain('done');
  });

  it('skip and undo update the count; the choice is kept on the studio, not only in this browser', async () => {
    renderHarness();
    await screen.findByText("You're 11% there");
    fireEvent.click(screen.getAllByRole('button', { name: 'Skip' })[0]);
    expect(screen.getByText("You're 22% there")).toBeInTheDocument();
    await waitFor(() => expect(h.choices.setup_skipped).toEqual(['branding']));
    fireEvent.click(screen.getByRole('button', { name: 'Undo skip' }));
    expect(screen.getByText("You're 11% there")).toBeInTheDocument();
    await waitFor(() => expect(h.choices.setup_skipped).toEqual([]));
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

describe('"What would help you most first?" (owner, 29 Dec 2026)', () => {
  it('offers three answers and one that fits how the studio works, never one that is done', () => {
    expect(setupFirstChoices(PHOTOGRAPHER, EMPTY_FACTS)).toEqual(['clients', 'leads', 'paid', 'quotes']);
    expect(setupFirstChoices(DANCE, EMPTY_FACTS)).toEqual(['clients', 'leads', 'paid', 'signups']);
    expect(setupFirstChoices({ ...GENERIC, appointments: true }, EMPTY_FACTS)).toEqual(['clients', 'leads', 'paid', 'bookings']);
    expect(setupFirstChoices(GENERIC, EMPTY_FACTS)).toEqual(['clients', 'leads', 'paid']);
    expect(setupFirstChoices(PHOTOGRAPHER, { ...EMPTY_FACTS, clients: 2, paymentsReady: true })).toEqual(['leads', 'quotes']);
    // Online payment is chosen but not connected: getting paid is still to do.
    expect(setupFirstChoices(GENERIC, { ...EMPTY_FACTS, paymentsReady: true, onlinePayments: true })).toContain('paid');
  });

  it('the answer puts its steps first and keeps the rest in order', () => {
    const order = (modes: typeof GENERIC, first: Parameters<typeof buildSetupRows>[2], facts = EMPTY_FACTS) => buildSetupRows(facts, modes, first).map((r) => r.id);
    expect(order(PHOTOGRAPHER, 'leads')).toEqual(['leads', 'branding', 'import', 'packages', 'payments', 'legal', 'first_quote']);
    expect(order(DANCE, 'signups').slice(0, 4)).toEqual(['levels', 'season', 'classes', 'branding']);
    expect(order(GENERIC, 'paid', { ...EMPTY_FACTS, onlinePayments: true }).slice(0, 2)).toEqual(['payments', 'connect_payments']);
    // A class studio's list has no enquiry form step until it asks for more leads.
    expect(order(DANCE, 'leads')[0]).toBe('leads');
    expect(order(DANCE, 'not_now')).toEqual(ids(DANCE));
    // An answer from before the studio changed how it works adds nothing it doesn't use.
    expect(order(GENERIC, 'quotes')).toEqual(ids(GENERIC));
  });

  it('one tap starts the guide there and is saved; Change asks again', async () => {
    h.tenant = { id: 't1', vertical: 'dance-studio', payment_provider: 'offline' };
    renderHarness();
    fireEvent.click(await screen.findByRole('button', { name: 'Get paid' }));
    expect(await screen.findByRole('link', { name: /^Next: Choose how (customers|parents|clients) pay/ })).toBeInTheDocument();
    expect(screen.getByText('Get paid').closest('p')).toHaveTextContent('Starting with: Get paid · Change');
    await waitFor(() => expect(h.choices.setup_first).toBe('paid'));
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bring in my clients' }));
    expect(await screen.findByRole('link', { name: /^Next: Bring in your clients/ })).toBeInTheDocument();
    await waitFor(() => expect(h.choices.setup_first).toBe('clients'));
  });

  it('does not ask when only one thing is left to choose', async () => {
    h.tenant = { id: 't1', vertical: 'generic', payment_provider: 'offline', offline_payment_instructions: 'Bit' };
    h.counts = { people: 1, leads: 1 };
    renderHarness();
    await screen.findByRole('link', { name: /^Next:/ });
    expect(screen.queryByText('What would help you most first?')).toBeNull();
  });

  it('"Not now" puts the question away and keeps the usual order', async () => {
    renderHarness();
    fireEvent.click(await screen.findByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByText('What would help you most first?')).toBeNull());
    expect(screen.getByRole('link', { name: /^Next: Add your logo/ })).toBeInTheDocument();
    await waitFor(() => expect(h.choices.setup_first).toBe('not_now'));
  });

  it('is asked once: an answer from another device shows here, and goes once its step is done', async () => {
    h.choices.setup_first = 'clients';
    renderHarness();
    expect(await screen.findByText(/Starting with:/)).toBeInTheDocument();
    cleanup();
    h.counts = { people: 1 };
    renderHarness();
    await screen.findByRole('link', { name: /^Next: Add your logo/ });
    expect(screen.queryByText(/Starting with:/)).toBeNull();
    expect(screen.queryByText('What would help you most first?')).toBeNull();
  });

  it('a choice that could not be saved says so, and a skip is kept in this browser and saved next time', async () => {
    h.saveFails = true;
    renderHarness();
    fireEvent.click(await screen.findByRole('button', { name: 'Get more leads' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("That choice wasn't saved. Please try again.");
    expect(screen.getByRole('button', { name: 'Get more leads' })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Skip' })[0]);
    await waitFor(() => expect(h.saves.at(-1)).toEqual(['set_setup_step_skipped', 'branding']));
    expect(JSON.parse(window.localStorage.getItem('setup-guide:t1')!).unsaved).toEqual({ branding: true });
    cleanup();
    h.saveFails = false;
    renderHarness();
    await screen.findByText("You're 22% there");
    await waitFor(() => expect(h.choices.setup_skipped).toEqual(['branding']));
  });

  it('a skip on another device is kept, and steps skipped in the browser long ago reach the studio once', async () => {
    window.localStorage.setItem('setup-guide:t1', JSON.stringify({ skipped: ['import'], closed: false }));
    renderHarness();
    await screen.findByText("You're 22% there");
    await waitFor(() => expect(h.saves).toEqual([['set_setup_step_skipped', 'import']]));
    h.choices.setup_skipped = ['import', 'payments']; // the other device, meanwhile
    fireEvent.click(screen.getAllByRole('button', { name: 'Skip' })[0]);
    await waitFor(() => expect(h.choices.setup_skipped).toEqual(['import', 'payments', 'branding']));
    expect(h.saves).toHaveLength(2);
    expect(JSON.parse(window.localStorage.getItem('setup-guide:t1')!).unsaved).toEqual({});
  });

  it('two quick taps are saved one after the other, and the one that failed is not lost', async () => {
    h.saveFails = (step) => step === 'import';
    renderHarness();
    const skips = await screen.findAllByRole('button', { name: 'Skip' });
    fireEvent.click(skips[0]);
    fireEvent.click(skips[1]);
    expect(await screen.findByRole('alert')).toHaveTextContent("That choice wasn't saved.");
    expect(h.saves.map((x) => (x as string[])[1])).toEqual(['branding', 'import']);
    expect(h.choices.setup_skipped).toEqual(['branding']);
    // Both still show as skipped, and the second one waits for the next visit.
    expect(screen.getAllByRole('button', { name: 'Undo skip' })).toHaveLength(2);
    expect(JSON.parse(window.localStorage.getItem('setup-guide:t1')!).unsaved).toEqual({ import: true });
  });

  it('choosing what was skipped earlier brings it back, and the keyboard stays at the question', async () => {
    h.choices.setup_skipped = ['import'];
    renderHarness();
    const button = await screen.findByRole('button', { name: 'Bring in my clients' });
    button.focus();
    fireEvent.click(button);
    expect(await screen.findByRole('link', { name: /^Next: Bring in your clients/ })).toBeInTheDocument();
    await waitFor(() => expect(h.choices).toEqual({ setup_first: 'clients', setup_skipped: [] }));
    expect(document.activeElement).toContainElement(screen.getByText(/Starting with:/));
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(document.activeElement).toContainElement(screen.getByText('What would help you most first?'));
  });

  it('an answer about work the studio no longer does is not shown', async () => {
    h.choices.setup_first = 'quotes';
    renderHarness();
    await screen.findByRole('link', { name: /^Next:/ });
    expect(screen.queryByText(/Starting with:/)).toBeNull();
  });
});
