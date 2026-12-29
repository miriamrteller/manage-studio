// @vitest-environment jsdom
/**
 * Settings, expenses, studio set-up and OpalSwift's own forms keep what was typed until it is
 * saved (useKeptTyping; owner, 29 Dec 2026). Here: the forms where it can go wrong, because
 * saved values load later, a switch saves by itself, a save leaves a row unfinished, or part of
 * the form must never be kept (bank details, ID numbers, a terms tick). Fakes only.
 * Run: pnpm -C apps/web test kept-typing-settings.test.tsx
 */
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({
  row: {} as Record<string, unknown>,
  updates: [] as Record<string, unknown>[],
  legalProfile: {} as Record<string, string>,
  /** The class discount or term pricing row. */
  settingsRow: null as Record<string, unknown> | null,
  released: true,
  ways: {} as Record<string, unknown>,
  saveWays: vi.fn(async (_values: unknown) => undefined),
  products: [] as Array<Record<string, unknown>>,
  readReceipt: vi.fn(),
  feedback: [] as unknown[],
  saveAnswer: vi.fn(async (_id: string, _answer: string) => undefined),
  invoke: vi.fn(async (..._args: unknown[]): Promise<{ data: unknown; error: unknown }> => ({ data: null, error: null })),
  tenant: {
    id: 't-1',
    name: 'Thornby Studio',
    subdomain: 'thornby',
    currency: 'ILS',
    business_preset: 'programs',
    payment_provider: 'offline',
    profile: { teachesClasses: true, paymentFlow: 'recurring' },
  } as Record<string, unknown>,
}));

vi.mock('@/hooks/useTenant', () => ({
  useTenant: () => h.tenant,
  useTenantQuery: () => ({ tenant: h.tenant, isLoading: false, notFound: false }),
}));
vi.mock('@/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ user: { id: 'u-1', tenant_id: 't-1', full_name: 'Dana Thornby' }, isLoading: false, isProfileChecked: true }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuthSession: () => ({ session: { user: { email: 'dana@login.test' } }, isLoading: false }) }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => h.released }));
vi.mock('@/legal/acceptance', () => ({ platformTermsVersion: async () => 'v-test-1' }));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: async (name: string) =>
      name === 'get_tenant_legal_profile'
        ? {
            data: [
              {
                tenant_id: 't-1',
                name: 'Thornby Studio',
                contact_email: 'hello@thornby.test',
                skin: 'dance-studio',
                legal_profile: h.legalProfile,
                legal_pages_published: false,
                legal_profile_updated_at: null,
                legal_pack_required: false,
                legal_pack_acknowledged_at: null,
                language_default: 'en',
              },
            ],
            error: null,
          }
        : { data: name === 'check_subdomain_available', error: null },
    auth: { getSession: async () => ({ data: { session: null }, error: null }) },
    functions: { invoke: h.invoke },
    from: (table: string) => {
      const one = () => ({ data: table === 'tenants' ? { ...h.row } : h.settingsRow, error: null });
      const q: Record<string, unknown> = {
        select: () => q,
        eq: () => q,
        neq: () => q,
        in: () => q,
        order: () => q,
        limit: () => q,
        single: async () => one(),
        maybeSingle: async () => one(),
        update: (values: Record<string, unknown>) => {
          h.updates.push(values);
          Object.assign(h.row, values);
          if (values.legal_profile) h.legalProfile = values.legal_profile as Record<string, string>;
          return { eq: async () => ({ error: null }) };
        },
        upsert: async (values: Record<string, unknown>) => {
          h.updates.push(values);
          h.settingsRow = values;
          return { error: null };
        },
        then: (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null }),
      };
      return q;
    },
  },
}));
vi.mock('@/features/jobs/hooks/usePhotoShop', async (orig) => ({
  ...(await orig<typeof import('@/features/jobs/hooks/usePhotoShop')>()),
  usePhotoShopEnabled: () => true,
}));
vi.mock('@/features/jobs/services/photoShopService', async (orig) => {
  const real = await orig<typeof import('@/features/jobs/services/photoShopService')>();
  return {
    ...real,
    PhotoShopService: {
      ...real.PhotoShopService,
      listProducts: async () => h.products,
      saveProducts: async (_tenantId: string, rows: Array<Record<string, unknown>>) => {
        h.products = rows.map((r, i) => ({ ...r, id: r.id ?? `new-${i}` }));
        return h.products;
      },
      getDefaults: async () => ({ price_per_photo_minor: 3000, all_photos_price_minor: null, gallery_open_days: 90, card_payments: false }),
      saveDefaults: async () => undefined,
    },
  };
});
vi.mock('@/features/pay-direct/useStudioPayWays', () => ({
  useStudioPayWays: () => ({ ways: { data: h.ways, isLoading: false }, save: { mutateAsync: h.saveWays, isPending: false } }),
}));
vi.mock('@/features/finance-admin/hooks/useExpenses', () => ({
  useExpenseCategories: () => ({ categories: [{ id: 'cat-vat', name: 'Supplies', is_vat_eligible: true, is_active: true }] }),
  useKnownSuppliers: () => [],
}));
vi.mock('@/features/finance-admin/lib/receiptPhoto', async (orig) => ({
  ...(await orig<typeof import('@/features/finance-admin/lib/receiptPhoto')>()),
  prepareReceiptFile: async (file: File) => file,
}));
vi.mock('@/features/finance-admin/services/expenseService', () => ({
  ExpenseService: { readReceipt: h.readReceipt, uploadReceipt: async () => 't-1/x.jpg', removeReceipt: async () => undefined },
}));
vi.mock('@/features/platform/services/feedbackAdminService', async (orig) => ({
  ...(await orig<typeof import('@/features/platform/services/feedbackAdminService')>()),
  fetchFeedback: async () => h.feedback,
  saveHelpAnswer: (id: string, answer: string) => h.saveAnswer(id, answer),
}));

import i18n, { loadLanguages } from '@/i18n/i18n';
import appQueryClient from '@/lib/query-client';
import { localStore, sessionStore } from '@/lib/browserStorage';
import { ExpenseForm } from '@/features/finance-admin/components/ExpenseForm';
import { FeedbackInbox } from '@/features/platform/components/FeedbackInbox';
import { OperatorOnboardingWizard } from '@/features/platform/components/OperatorOnboardingWizard';
import { BrandingSettingsForm } from '@/features/settings/components/BrandingSettingsForm';
import { ClassDiscountSettings } from '@/features/settings/components/ClassDiscountSettings';
import { CouponsSection } from '@/features/settings/components/ClientDiscountsAndCoupons';
import { LeadFormSettings } from '@/features/settings/components/LeadFormSettings';
import { LeadThankYouSetting } from '@/features/settings/components/LeadThankYouSetting';
import { LegalLinksSettingsForm } from '@/features/settings/components/LegalLinksSettingsForm';
import { LegalSettingsForm } from '@/features/settings/components/LegalSettingsForm';
import { PayWaysSetting } from '@/features/settings/components/PayWaysSetting';
import { PhotoProductsSetting, typedRows } from '@/features/settings/components/PhotoProductsSetting';
import { SchoolProfileForm } from '@/features/settings/components/SchoolProfileForm';
import { TermPricingSetting } from '@/features/settings/components/TermPricingSetting';

await loadLanguages(['en', 'he']);

/** Opens the page as a new visit: the app's own query client too, so everything loads again. */
function open(ui: ReactNode) {
  cleanup();
  appQueryClient.clear();
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={appQueryClient}>
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

const NOTICE = /Not saved yet\./;
const notice = () => screen.queryByText(NOTICE);
const box = (label: string | RegExp) => screen.getByLabelText(label) as HTMLInputElement;
const type = (el: Element, value: string) => fireEvent.change(el, { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const drafts = (store = localStore) => store.keys().filter((k) => k.startsWith('draft:form:'));
const draftText = (store = localStore) => drafts(store).map((k) => store.getItem(k)).join('\n');

beforeEach(() => {
  h.row = {};
  h.updates = [];
  h.legalProfile = {};
  h.settingsRow = null;
  h.released = true;
  h.ways = {};
  h.products = [];
  h.feedback = [];
  h.saveWays.mockClear();
  h.saveAnswer.mockClear();
  h.readReceipt.mockReset();
  h.invoke.mockReset().mockResolvedValue({ data: null, error: null });
  vi.stubEnv('VITE_APP_ROOT_DOMAIN', 'opalswift.com');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  appQueryClient.clear();
});

describe('expense', () => {
  const onSubmit = vi.fn(async (_params: { input: Record<string, unknown> }) => undefined);
  const form = (props: Partial<Parameters<typeof ExpenseForm>[0]> = {}) => (
    <ExpenseForm onSuccess={vi.fn()} onCancel={vi.fn()} onSubmit={onSubmit} {...props} />
  );

  it('comes back as typed until it is saved', async () => {
    open(form());
    fireEvent.change(box(/^Category/), { target: { value: 'cat-vat' } });
    type(box(/^Description/), 'Floor tape');
    type(box(/^Amount/), '48');
    type(box(/^Supplier name/), 'Quill Supplies');
    open(form());
    expect(box(/^Description/).value).toBe('Floor tape');
    expect(box(/^Amount/).value).toBe('48');
    expect(box(/^Supplier name/).value).toBe('Quill Supplies');
    expect(notice()).toBeInTheDocument();

    fireEvent.submit(box(/^Description/).form!);
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    await waitFor(() => expect(drafts()).toEqual([]));
    open(form());
    expect(box(/^Description/).value).toBe('');
    expect(notice()).toBeNull();
  });

  it('what a receipt filled in comes back with what was typed after it', async () => {
    h.readReceipt.mockResolvedValue({
      expenseDate: '2026-12-21', supplierName: 'Alder Paper', supplierTaxId: null, totalMinor: 24800, vatMinor: null, description: null, categoryId: 'cat-vat',
    });
    open(form());
    fireEvent.change(box(/^Receipt/), { target: { files: [new File(['x'], 'r.jpg', { type: 'image/jpeg' })] } });
    await waitFor(() => expect(box(/^Amount/).value).toBe('248'));
    expect(drafts()).toEqual([]);
    type(box(/^Amount/), '250');
    open(form());
    expect(box(/^Amount/).value).toBe('250');
    expect(box(/^Supplier name/).value).toBe('Alder Paper');
    expect(box(/date/i).value).toBe('2026-12-21');
  });

  it('a photographed receipt never gets text typed for another expense', () => {
    h.readReceipt.mockResolvedValue(null);
    open(form());
    type(box(/^Description/), 'Floor tape');
    open(form({ initialReceipt: new File(['x'], 'r.jpg', { type: 'image/jpeg' }) }));
    expect(box(/^Description/).value).toBe('');
    open(form());
    expect(box(/^Description/).value).toBe('Floor tape');
  });
});

describe('studio set-up', () => {
  const next = () => press('Next');
  /** The name, how clients pay, then on to the payments step. */
  async function start() {
    type(box('Studio name'), 'Rena Arts');
    next();
    await screen.findByText('What kind of business is it?');
    fireEvent.click(screen.getByRole('radio', { name: 'Per project' }));
    next();
  }

  it('comes back on the same step with every answer, on this tab only', async () => {
    open(<OperatorOnboardingWizard mode="self_serve" />);
    await start();
    expect(screen.getByText(/Step 3 of 6/)).toBeInTheDocument();
    expect(drafts()).toEqual([]);
    expect(drafts(sessionStore)).toHaveLength(1);

    open(<OperatorOnboardingWizard mode="self_serve" />);
    expect(screen.getByText(/Step 3 of 6/)).toBeInTheDocument();
    expect(notice()).toBeInTheDocument();
    press('Back');
    expect(screen.getByRole('radio', { name: 'Per project' })).toBeChecked();
    press('Back');
    expect(box('Studio name').value).toBe('Rena Arts');

    press('Start again');
    expect(screen.getByText(/Step 1 of 6/)).toBeInTheDocument();
    expect(box('Studio name').value).toBe('');
    expect(drafts(sessionStore)).toEqual([]);
  });

  it('the terms tick is given again, and nothing is kept once the studio is there', async () => {
    const onCreated = vi.fn();
    const wizard = <OperatorOnboardingWizard mode="self_serve" onSelfServeCreated={onCreated} />;
    open(wizard);
    await start();
    next();
    next();
    await screen.findByText('This address is available.');
    next();
    await screen.findByText('Check the details');
    fireEvent.click(screen.getByRole('checkbox'));
    open(wizard);
    expect(screen.getByText('Check the details')).toBeInTheDocument();
    expect(screen.getByRole('checkbox')).not.toBeChecked();

    h.invoke.mockResolvedValue({ data: { tenantId: 't-9', subdomain: 'rena-arts' }, error: null });
    fireEvent.click(screen.getByRole('checkbox'));
    press(/create/i);
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(drafts(sessionStore)).toEqual([]);
  });
});

describe('photo products', () => {
  const canvas = { id: 'p1', name_en: 'Canvas', name_he: 'קנבס', size_label: '20x30', price_minor: 14000, position: 0 };

  it('a row without a price is still there after the others were saved', async () => {
    h.products = [canvas];
    open(<PhotoProductsSetting />);
    await screen.findByDisplayValue('Canvas');
    type(screen.getAllByLabelText(/^Price/)[0], '150');
    press(/add/i);
    type(screen.getAllByLabelText('Name (English)')[1], 'Mug');
    press('Save');
    await waitFor(() => expect(h.products[0].price_minor).toBe(15000));
    await screen.findByText(/^Saved/);

    open(<PhotoProductsSetting />);
    await screen.findByDisplayValue('Mug');
    expect(screen.getByDisplayValue('150')).toBeInTheDocument();
    expect(notice()).toBeInTheDocument();
    type(screen.getAllByLabelText(/^Price/)[1], '40');
    press('Save');
    await waitFor(() => expect(h.products).toHaveLength(2));
    await waitFor(() => expect(drafts()).toEqual([]));
  });

  it('typed rows never cover a product saved since then', () => {
    const row = (id: string | undefined, price: string) => ({ id, name_en: 'Canvas', name_he: 'קנבס', size: '', price });
    const typed = [row('a', '99'), row('b', '20'), row(undefined, '7')];
    expect(typedRows([row('a', '12'), row('b', '10'), row('c', '5')], [row('a', '10'), row('b', '10')], typed)).toEqual([
      row('a', '12'), row('b', '20'), row(undefined, '7'), row('c', '5'),
    ]);
    // A row taken out stays out; one deleted elsewhere doesn't come back.
    expect(typedRows([row('b', '10')], [row('a', '10'), row('b', '10')], [row('a', '10')])).toEqual([]);
  });
});

describe('ways to pay', () => {
  it('keeps the Bit number and the notes, never the bank details', async () => {
    h.ways = { accepts_bit: true, bit_phone: '', accepts_bank: true, bank_details: '', accepts_cash: true, cash_instructions: '' };
    open(<PayWaysSetting />);
    type(box('Your Bit phone number'), '0500000001');
    type(box('Your bank details'), 'Account 12345678');
    type(box('Note for clients (optional)'), 'To Tal, after class');
    expect(draftText()).not.toContain('12345678');
    open(<PayWaysSetting />);
    expect(box('Your Bit phone number').value).toMatch(/050.?000.?0001/);
    expect(screen.getByDisplayValue('To Tal, after class')).toBeInTheDocument();
    expect(notice()).toBeInTheDocument();
    press('Save');
    await waitFor(() => expect(h.saveWays).toHaveBeenCalled());
    await waitFor(() => expect(drafts()).toEqual([]));
  });
});

describe('legal details', () => {
  it('keeps what was typed over details that are filled in later, never an ID number', async () => {
    open(<LegalSettingsForm />);
    const field = async (id: string) => waitFor(() => document.getElementById(`legal-${id}`) as HTMLInputElement);
    await waitFor(() => expect(document.getElementById('legal-legal_name')).toHaveValue('Thornby Studio'));
    type(await field('address'), '1 Quill Street');
    type(await field('legal_name'), 'Avi Quill');
    type(await field('business_number'), '000000018');
    expect(draftText()).not.toContain('000000018');

    open(<LegalSettingsForm />);
    await waitFor(() => expect(document.getElementById('legal-address')).toHaveValue('1 Quill Street'));
    expect(await field('legal_name')).toHaveValue('Avi Quill');
    expect(notice()).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]);
    await waitFor(() => expect(h.updates[0]?.legal_profile).toMatchObject({ address: '1 Quill Street', legal_name: 'Avi Quill' }));
    await waitFor(() => expect(drafts()).toEqual([]));

    open(<LegalSettingsForm />);
    await waitFor(() => expect(document.getElementById('legal-address')).toHaveValue('1 Quill Street'));
    expect(notice()).toBeNull();
  });

  it('"Start again" brings back the details filled in from the studio', async () => {
    open(<LegalSettingsForm />);
    await waitFor(() => expect(document.getElementById('legal-legal_name')).toHaveValue('Thornby Studio'));
    type(document.getElementById('legal-legal_name')!, 'Avi Quill');
    open(<LegalSettingsForm />);
    await waitFor(() => expect(document.getElementById('legal-legal_name')).toHaveValue('Avi Quill'));
    press('Start again');
    expect(document.getElementById('legal-legal_name')).toHaveValue('Thornby Studio');
    expect(drafts()).toEqual([]);
  });
});

describe('settings filled from the studio', () => {
  it('coupon, colours and links come back', async () => {
    open(<CouponsSection />);
    type(box('Code'), 'NOA10');
    open(<CouponsSection />);
    expect(box('Code').value).toBe('NOA10');
    expect(notice()).toBeInTheDocument();

    open(<BrandingSettingsForm />);
    type(document.querySelector('input[type="text"]')!, '#12345');
    open(<BrandingSettingsForm />);
    expect(document.querySelector('input[type="text"]')).toHaveValue('#12345');
    press('Start again');
    expect(document.querySelector('input[type="text"]')).toHaveValue('#6366f1');

    open(<LegalLinksSettingsForm />);
    type(document.getElementById('legal-terms_url')!, 'https://alder.test/terms');
    open(<LegalLinksSettingsForm />);
    expect(document.getElementById('legal-terms_url')).toHaveValue('https://alder.test/terms');
    press('Save');
    await waitFor(() => expect(h.updates[0]).toMatchObject({ terms_url: 'https://alder.test/terms' }));
    await waitFor(() => expect(draftText()).not.toContain('alder'));
  });
});

describe('settings that load first', () => {
  it('enquiry form: a new question and its words come back', async () => {
    h.row = { lead_form: {} };
    open(<LeadFormSettings />);
    press((await screen.findByRole('button', { name: /add/i })).textContent!);
    type(screen.getByLabelText(/^Question.*English/i), 'Which day suits you?');
    open(<LeadFormSettings />);
    expect(await screen.findByDisplayValue('Which day suits you?')).toBeInTheDocument();
    expect(notice()).toBeInTheDocument();
    press('Save');
    await waitFor(() => expect(h.updates).toHaveLength(1));
    await waitFor(() => expect(drafts()).toEqual([]));
  });

  it('thank-you email: the tick saves by itself and leaves the wording being typed', async () => {
    h.row = { lead_thank_you: { enabled: false, subject_en: 'Hello', body_en: 'B', subject_he: 'ש', body_he: 'ב' } };
    open(<LeadThankYouSetting />);
    type(await screen.findByDisplayValue('Hello'), 'Hello from Dana');
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => expect(h.updates[0]).toMatchObject({ lead_thank_you: { enabled: true, subject_en: 'Hello' } }));
    await waitFor(() => expect(screen.getByRole('checkbox')).toBeEnabled());
    expect(screen.getByDisplayValue('Hello from Dana')).toBeInTheDocument();
    open(<LeadThankYouSetting />);
    await screen.findByDisplayValue('Hello from Dana');
    expect(screen.getByRole('checkbox')).toBeChecked();
    press('Save');
    await waitFor(() => expect(h.updates).toHaveLength(2));
    await waitFor(() => expect(drafts()).toEqual([]));
  });

  it('discounts and term prices: the numbers come back, and a switch is never "not saved yet"', async () => {
    open(<ClassDiscountSettings />);
    await waitFor(() => expect(screen.getAllByRole('checkbox')[0]).toBeEnabled());
    fireEvent.click(screen.getAllByRole('checkbox')[0]);
    await waitFor(() => expect(h.updates).toHaveLength(1));
    expect(drafts()).toEqual([]);
    type(screen.getAllByRole('spinbutton')[0], '42');
    open(<ClassDiscountSettings />);
    await waitFor(() => expect(screen.getAllByRole('spinbutton')[0]).toHaveValue(42));
    expect(screen.getAllByRole('checkbox')[0]).toBeChecked();
    expect(notice()).toBeInTheDocument();
    press('Save');
    await waitFor(() => expect(drafts()).toEqual([]));

    h.settingsRow = { upfront_discount_pct: 5, round_minor: 500, early_enrol_by: null, early_until: null, sibling_discount_pct: 0, sibling_from: 2, trial_offering_id: null };
    open(<TermPricingSetting />);
    type((await screen.findAllByRole('spinbutton'))[0], '8');
    open(<TermPricingSetting />);
    await waitFor(() => expect(screen.getAllByRole('spinbutton')[0]).toHaveValue(8));
    expect(notice()).toBeInTheDocument();
  });

  it('studio profile: name and business email come back', async () => {
    h.row = { contact_email: 'hello@thornby.test', legal_profile: {} };
    open(<SchoolProfileForm />);
    await waitFor(() => expect(document.getElementById('school-email')).toHaveValue('hello@thornby.test'));
    type(document.getElementById('school-name')!, 'Thornby Arts');
    type(document.getElementById('school-email')!, 'noa@thornby.test');
    open(<SchoolProfileForm />);
    await waitFor(() => expect(document.getElementById('school-email')).toHaveValue('noa@thornby.test'));
    expect(document.getElementById('school-name')).toHaveValue('Thornby Arts');
    expect(notice()).toBeInTheDocument();
    press('Save');
    await waitFor(() => expect(h.updates[0]).toMatchObject({ name: 'Thornby Arts', contact_email: 'noa@thornby.test' }));
    await waitFor(() => expect(drafts()).toEqual([]));
  });
});

describe('help answer', () => {
  it('is there again when Edit is pressed after Cancel, until it is saved', async () => {
    h.feedback = [
      {
        id: 'h1', kind: 'help', status: 'new', message: 'How do I add a class?', route: null, screenshot_path: null, created_at: '2026-12-28T09:00:00Z',
        studio_name: 'Alder Studio', subdomain: 'alder', industry: null, sender_email: null, idea_stage: null, idea_plan: null, idea_changes: [],
        idea_full_plan: null, help_answer: 'Press Add.', help_fixed_note: null, help_sent_at: null, bug_emails: null,
      },
    ];
    open(<FeedbackInbox />);
    // The Help tab.
    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'help' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit answer' }));
    type(screen.getByDisplayValue('Press Add.'), 'Press Add, then Save.');
    press('Cancel');
    expect(screen.getByText('Press Add.')).toBeInTheDocument();
    press('Edit answer');
    expect(screen.getByDisplayValue('Press Add, then Save.')).toBeInTheDocument();
    expect(notice()).toBeInTheDocument();
    press(/^Save/);
    await waitFor(() => expect(h.saveAnswer).toHaveBeenCalledWith('h1', 'Press Add, then Save.'));
    await waitFor(() => expect(drafts()).toEqual([]));
  });
});
