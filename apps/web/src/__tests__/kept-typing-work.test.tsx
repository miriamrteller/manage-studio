// @vitest-environment jsdom
/**
 * The studio's working forms (projects, classes, quotes, packages, booking hours, Diary, email
 * words, shop) keep what is typed until it is saved (owner, 29 Dec 2026).
 * Run: pnpm -C apps/web test kept-typing-work.test.tsx
 */
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { localStore, sessionStore } from '@/lib/browserStorage';

const h = vi.hoisted(() => ({
  createJob: vi.fn(async (_input: unknown) => 'e-1'),
  settings: {} as Record<string, unknown>,
  saveSettings: vi.fn(async (_tenant: unknown, _values: Record<string, unknown>) => {}),
  services: [] as Array<Record<string, unknown>>,
  updateService: vi.fn(async (_tenant: unknown, _id: string, _input: Record<string, unknown>) => ({})),
  saveQuote: vi.fn(async (_draft: unknown) => 'q-1'),
  saveWords: vi.fn(async (..._args: unknown[]) => {}),
  catalogue: [] as unknown[],
  checkout: vi.fn(async (_input: unknown) => ({ orderId: 'o-1', payToken: null })),
  saveItem: vi.fn(async (_input: unknown) => 'i-9'),
  saveAuto: vi.fn(async (_input: { draft: unknown }) => {}),
  sendGallery: vi.fn(async (_input: unknown) => ({ sent: 1, skipped: 0, failed: 0, results: [{ outcome: 'sent' }] })),
  ask: vi.fn(async (_input: unknown) => ({ sentTo: 'dana@example.test', emailFailed: false, payUrl: null })),
  choices: [] as unknown[],
  createHold: vi.fn(async (_input: unknown) => ({ hold_id: 'h-1' })),
}));

const tenant = { id: 't-1', name: 'Quill Studio', subdomain: 'quill', currency: 'ILS', language_default: 'en' };
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => tenant }));
vi.mock('@/hooks/useHasFeature', () => ({
  useHasFeature: () => ({ hasFeature: () => true, hasAnyFeature: () => true, isLoading: false }),
}));
vi.mock('@/hooks/useWorkModes', () => ({ useWorkModes: () => ({ projects: true, appointments: false, classes: false }) }));
vi.mock('@/hooks/useEntityLabels', () => ({
  useEntityLabels: () => ({
    labels: { offering: { singular: 'Package', plural: 'Packages' }, account: { singular: 'Client', plural: 'Clients' } },
  }),
}));
vi.mock('@/hooks/useSignedInPrefill', async (orig) => ({
  ...(await orig<typeof import('@/hooks/useSignedInPrefill')>()),
  useSignedInPrefill: () => ({ name: '', email: '', phone: '' }),
}));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));
vi.mock('@/lib/supabase', () => {
  const q = {
    select: () => q,
    eq: () => q,
    not: () => q,
    order: () =>
      Promise.resolve({
        data: [
          { name: 'Dana Alder', email: 'dana@example.test' },
          { name: 'Noa Thornby', email: 'noa@example.test' },
        ],
        error: null,
      }),
  };
  return { supabase: { from: () => q, functions: { invoke: vi.fn() } } };
});
vi.mock('@/features/jobs/hooks/usePhotoShop', () => ({ usePhotoShopEnabled: () => false }));
vi.mock('@/features/jobs/hooks/useJobs', () => ({
  useJobPackages: () => ({
    data: [
      { id: 'p-1', name: 'Family', duration_mins: 60, price_minor: 90000, currency: 'ILS', location: 'Studio' },
      { id: 'p-2', name: 'Wedding', duration_mins: 480, price_minor: 800000, currency: 'ILS', location: 'Hall' },
    ],
  }),
  useJobs: () => ({ createJob: h.createJob, isCreating: false }),
}));
vi.mock('@/features/scheduling/bookingSettingsService', async (orig) => {
  const real = await orig<typeof import('@/features/scheduling/bookingSettingsService')>();
  return {
    ...real,
    BookingSettingsService: {
      getSettings: async () => ({ ...real.DEFAULT_BOOKING_SETTINGS, ...h.settings }),
      getHours: async () => [],
      saveSettings: h.saveSettings,
      saveHours: async () => {},
    },
  };
});
vi.mock('@/features/scheduling/servicesService', async (orig) => ({
  ...(await orig<typeof import('@/features/scheduling/servicesService')>()),
  ServicesService: { list: async () => h.services, update: h.updateService, create: vi.fn(), remove: vi.fn() },
}));
vi.mock('@/features/scheduling/bookingService', () => ({
  BookingService: {
    listBookableOfferings: async () => [{ id: 'o-1', name: 'Facial', duration_mins: 60, price_minor: 20000, currency: 'ILS' }],
    createHold: h.createHold,
    prepareCheckout: async () => ({ engagement_id: 'e-1', redirect_path: '/pay' }),
    emailPayLink: async () => null,
  },
}));
vi.mock('@/features/scheduling/components/SlotPicker', () => ({
  SlotPicker: ({ onSelectSlot }: { onSelectSlot: (s: { starts_at: string; ends_at: string }) => void }) => (
    <button type="button" onClick={() => onSelectSlot({ starts_at: '2030-01-02T08:00:00Z', ends_at: '2030-01-02T09:00:00Z' })}>
      a time
    </button>
  ),
}));
vi.mock('@/features/classes/hooks/useDefaultClassLocation', () => ({ useDefaultClassLocation: () => 'Main hall' }));
vi.mock('@/features/quotes/hooks/useQuotes', async () => {
  const { useMutation } = await import('@tanstack/react-query');
  return { useQuotePackages: () => ({ data: [] }), useQuoteMutations: () => ({ save: useMutation({ mutationFn: h.saveQuote }) }) };
});
vi.mock('@/features/email-texts/emailTextService', () => ({
  useEmailTexts: () => ({ data: {} }),
  saveEmailTexts: h.saveWords,
  translateWords: async () => 'מילים',
}));
vi.mock('@/features/shop/services/shopOrdersService', async (orig) => ({
  ...(await orig<typeof import('@/features/shop/services/shopOrdersService')>()),
  ShopOrdersService: {
    publicCatalogue: async () => h.catalogue,
    studioOffersCoupons: async () => false,
    guestCheckout: h.checkout,
  },
}));
vi.mock('@/features/shop/hooks/useStudioShop', async () => {
  const { useMutation } = await import('@tanstack/react-query');
  const item = (id: string, name: string) => ({
    id, name, description: null, price_minor: 1500, currency: 'ILS', image_path: null, active: true,
    variants: [{ id: `${id}-v`, label: 'One size', stock: null }],
  });
  return {
    useStudioShopProducts: () => ({
      products: { data: [item('i-1', 'Hair net'), item('i-2', 'Shoes')], isLoading: false, error: null },
      save: useMutation({ mutationFn: h.saveItem }),
      remove: useMutation({ mutationFn: async (_id: string) => 'deleted' }),
    }),
  };
});
vi.mock('@/features/auto-emails/autoEmailService', async (orig) => ({
  ...(await orig<typeof import('@/features/auto-emails/autoEmailService')>()),
  useOfferingChoices: () => ({ data: [] }),
  useAutoEmailMutations: () => ({ save: { mutateAsync: h.saveAuto } }),
}));
vi.mock('@/features/jobs/hooks/useSendShootGallery', async () => {
  const { useMutation } = await import('@tanstack/react-query');
  return {
    useSendShootGallery: () => useMutation({ mutationFn: h.sendGallery }),
    useGalleryEmailStandardBody: (on: boolean) => ({ body: on ? 'Your gallery is ready.' : undefined, language: 'en' }),
    useGalleryEmailSignature: () => ({ name: 'Rena' }),
    useUploadGalleryEmailPhoto: () => useMutation({ mutationFn: async (_file: File) => '' }),
  };
});
vi.mock('@/features/ask-payment/useAskChoices', () => ({
  useAskChoices: () => ({ choices: h.choices, offerings: [], phone: null, isLoading: false }),
}));
vi.mock('@/features/ask-payment/askPaymentService', () => ({ askForPayment: h.ask }));
vi.mock('@/components/captcha/useCaptcha', () => ({
  useCaptcha: () => ({ ready: true, unavailable: false, token: 'x', widget: null, reset: () => {} }),
}));
vi.mock('@/components/PrivacyNotice', () => ({ PrivacyNotice: () => null }));

import { JobCreateForm } from '@/features/jobs/components/JobCreateForm';
import { ClassForm } from '@/features/classes/components/ClassForm';
import { QuoteEditor, type UnsavedQuote } from '@/features/quotes/components/QuoteEditor';
import type { QuoteDraft } from '@/features/quotes/lib/quoteSchemas';
import { BookingHoursSection } from '@/features/scheduling/components/BookingHoursSection';
import { BookForClientPanel } from '@/features/scheduling/components/BookForClientPanel';
import { AutomaticEmailWords } from '@/features/email-texts/AutomaticEmailWords';
import { AutoEmailDialog } from '@/features/auto-emails/AutoEmailDialog';
import { AskForPaymentDialog } from '@/features/ask-payment/AskForPaymentDialog';
import { SendGalleryButton } from '@/features/jobs/components/SendGallery';
import { ShopProducts } from '@/features/shop/components/ShopProducts';
import BookingServicesPage from '@/pages/BookingServicesPage';
import PublicShopPage from '@/pages/PublicShopPage';

const show = (ui: ReactElement) => {
  cleanup();
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
};
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const kept = () => [localStore, sessionStore].flatMap((s) => s.keys()).filter((k) => k.startsWith('draft:form:'));
const notice = () => screen.queryByText(/^Not saved yet\./);

beforeEach(() => {
  // jsdom has no <dialog>.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  h.services = [];
  h.settings = {};
  for (const fn of [h.createJob, h.saveSettings, h.updateService, h.saveQuote, h.saveWords, h.checkout, h.createHold, h.saveItem, h.saveAuto, h.sendGallery, h.ask]) fn.mockClear();
});

describe('a new project', () => {
  it('has everything typed again after leaving, and nothing once it is made', async () => {
    show(<JobCreateForm />);
    fireEvent.click(screen.getByLabelText('New client'));
    type(/Client name/, 'Dana Alder');
    type(/^Package/, 'p-2');
    type(/^Start/, '2027-02-01T10:00');
    type(/^End/, '2027-02-01T12:15');
    type(/Notes/, 'Twins, morning light');

    show(<JobCreateForm />);
    expect(notice()).toBeInTheDocument();
    expect(screen.getByLabelText(/Client name/)).toHaveValue('Dana Alder');
    expect(screen.getByLabelText(/^Package/)).toHaveValue('p-2');
    // The end time typed by hand, not the package's own length.
    expect(screen.getByLabelText(/^End/)).toHaveValue('2027-02-01T12:15');
    expect(screen.getByLabelText(/Notes/)).toHaveValue('Twins, morning light');

    press(/without/i);
    await waitFor(() => expect(h.createJob).toHaveBeenCalledOnce());
    await waitFor(() => expect(kept()).toEqual([]));
  });

  it('what the form fills in by itself is not typing, even right after the press that opened it', () => {
    show(<JobCreateForm />);
    fireEvent.click(document.body);
    show(<JobCreateForm />);
    expect(screen.getByLabelText(/Location/)).toHaveValue('Studio');
    expect(kept()).toEqual([]);
    expect(notice()).toBeNull();
  });

  it('"Start again" brings back the form with its own suggestions', () => {
    show(<JobCreateForm />);
    type(/Location/, 'The beach');
    show(<JobCreateForm />);
    expect(screen.getByLabelText(/Location/)).toHaveValue('The beach');
    press('Start again');
    expect(screen.getByLabelText(/Location/)).toHaveValue('Studio');
    expect(screen.getByLabelText(/^Package/)).toHaveValue('p-1');
    expect(kept()).toEqual([]);
  });

  it('started from a client, it never has another client\'s details', () => {
    show(<JobCreateForm />);
    type(/Notes/, 'Noa wants the beach');
    show(<JobCreateForm prefill={{ clientMode: 'existing', personId: 'c-1', personName: 'Dana Alder' }} />);
    expect(screen.getByLabelText(/Notes/)).toHaveValue('');
  });
});

describe('a new class', () => {
  const TERM = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
  const onSubmit = vi.fn(async (_data: Record<string, unknown>) => {});
  const form = () => (
    <ClassForm terms={[{ id: TERM, name: 'Spring', status: 'active', start_date: '2027-01-01' }] as never} levels={[]} teachers={[]} onSubmit={onSubmit as never} />
  );

  it('comes back with an end time typed by hand, and is let go once saved', async () => {
    show(form());
    type(/^Class name|^Name/, 'Tuesday beginners');
    type(/^End time/, '18:20');
    type(/^Start time/, '17:30');

    show(form());
    expect(notice()).toBeInTheDocument();
    expect(screen.getByLabelText(/^Class name|^Name/)).toHaveValue('Tuesday beginners');
    expect(screen.getByLabelText(/^Start time/)).toHaveValue('17:30');
    expect(screen.getByLabelText(/^End time/)).toHaveValue('18:20');
    expect(screen.getByLabelText(/^Location/)).toHaveValue('Main hall');

    press('Cancel');
    expect(kept()).toEqual([]);

    type(/^Class name|^Name/, 'Tuesday beginners');
    expect(kept()).toHaveLength(1);
    fireEvent.change(screen.getByLabelText(/^Season/), { target: { value: TERM } });
    press('Create');
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    // No day picked stays no day, also after the form was put back and cancelled.
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ name: 'Tuesday beginners', day_of_week: null });
    await waitFor(() => expect(kept()).toEqual([]));
  });

  it('an end time equal to the form\'s first one stays too', () => {
    show(form());
    type(/^Start time/, '09:15');
    type(/^End time/, '10:00');
    show(form());
    expect(screen.getByLabelText(/^End time/)).toHaveValue('10:00');
  });
});

describe('a quote', () => {
  const draft: QuoteDraft = {
    id: '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b', lead_id: '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4c', engagement_id: null,
    title: 'Quote', shoot_date: null, valid_until: null, notes: null, deposit_percent: 0, balance_max_installments: 1,
    send_contract_on_accept: false,
    lines: [{ offering_id: null, description: 'Session', qty: 1, unit_price_minor: 50000, is_optional: false, is_selected: true }],
  };
  const unsaved = { current: null as UnsavedQuote | null };
  const editor = () => <QuoteEditor initial={draft} currency="ILS" editable onSaved={() => {}} unsaved={unsaved} />;

  it('shows the price typed last time, and sending it from the panel above saves it first', async () => {
    show(editor());
    type('Unit price', '620');
    show(editor());
    expect(notice()).toBeInTheDocument();
    expect(screen.getByLabelText('Unit price')).toHaveValue('620');
    await act(async () => { await unsaved.current!.save(); });
    expect(h.saveQuote.mock.calls[0][0]).toMatchObject({ lines: [{ unit_price_minor: 62000 }] });
    expect(kept()).toEqual([]);
    expect(notice()).toBeNull();
  });

  it('"Start again" shows the saved price, and there is nothing to save', async () => {
    show(editor());
    type('Unit price', '620');
    show(editor());
    press('Start again');
    expect(screen.getByLabelText('Unit price')).toHaveValue('500');
    await act(async () => { await unsaved.current!.save(); });
    expect(h.saveQuote).not.toHaveBeenCalled();
  });
});

describe('booking hours', () => {
  it('waits for the saved ones, puts the typing over them, and is let go once saved', async () => {
    h.settings = { slot_duration_mins: 45 };
    show(<BookingHoursSection />);
    await waitFor(() => expect(screen.getByLabelText(/Slot|Appointment length/i)).toHaveValue(45));
    type(/Buffer|between/i, '15');
    show(<BookingHoursSection />);
    await waitFor(() => expect(notice()).toBeInTheDocument());
    expect(screen.getByLabelText(/Buffer|between/i)).toHaveValue(15);
    expect(screen.getByLabelText(/Slot|Appointment length/i)).toHaveValue(45);
    press(/^Save/);
    await waitFor(() => expect(h.saveSettings.mock.calls[0]?.[1]).toMatchObject({ buffer_mins: 15, slot_duration_mins: 45 }));
    await waitFor(() => expect(kept()).toEqual([]));
  });
});

describe('packages', () => {
  const service = (id: string, name: string) => ({
    id, name, duration_mins: 60, price_minor: 90000, currency: 'ILS', location: null, is_public: true, photos_included: 0,
    online_booking: true, price_display: 'show', deposit_percent: 30, booking_deposit: false, quote_request: true,
  });
  const edit = async (n: number) => fireEvent.click((await screen.findAllByRole('button', { name: 'Edit' }))[n]);

  it('each package keeps its own typing: opening another one, or leaving, drops nothing', async () => {
    h.services = [service('a', 'Family'), service('b', 'Wedding')];
    show(<BookingServicesPage />);
    await edit(0);
    type('Price', '950');
    await edit(1);
    expect(screen.getByLabelText('Price')).toHaveValue(900);
    await edit(0);
    expect(screen.getByLabelText('Price')).toHaveValue(950);
    expect(notice()).toBeInTheDocument();

    show(<BookingServicesPage />);
    await edit(0);
    expect(screen.getByLabelText('Price')).toHaveValue(950);
    press(/^Save/);
    await waitFor(() => expect(h.updateService).toHaveBeenCalledWith(tenant, 'a', expect.objectContaining({ price_minor: 95000 })));
    await waitFor(() => expect(kept()).toEqual([]));
  });

  it('closed with Cancel and opened again on the same page, it is there', async () => {
    h.services = [service('a', 'Family')];
    show(<BookingServicesPage />);
    await edit(0);
    type('Price', '950');
    press('Cancel');
    await edit(0);
    expect(screen.getByLabelText('Price')).toHaveValue(950);
    expect(notice()).toBeInTheDocument();
  });
});

describe('Book for a client', () => {
  const open = async () => {
    press('Book for a client');
    await waitFor(() => expect(document.querySelectorAll('datalist option')).toHaveLength(2));
  };

  it('comes back with the client, and another name still brings its own email', async () => {
    show(<BookForClientPanel onBooked={() => {}} />);
    await open();
    type(/name/i, 'Dana Alder');
    expect(screen.getByLabelText(/email/i)).toHaveValue('dana@example.test');

    show(<BookForClientPanel onBooked={() => {}} />);
    await open();
    expect(notice()).toBeInTheDocument();
    expect(screen.getByLabelText(/name/i)).toHaveValue('Dana Alder');
    type(/name/i, 'Noa Thornby');
    expect(screen.getByLabelText(/email/i)).toHaveValue('noa@example.test');

    press('a time');
    fireEvent.submit(screen.getByLabelText(/name/i).closest('form')!);
    await waitFor(() => expect(h.createHold).toHaveBeenCalledWith(expect.objectContaining({ clientEmail: 'noa@example.test' })));
    await waitFor(() => expect(kept()).toEqual([]));
  });

  it('closed with Cancel and opened again, it is there', async () => {
    show(<BookForClientPanel onBooked={() => {}} />);
    await open();
    type(/name/i, 'Tal');
    press('Cancel');
    await open();
    expect(screen.getByLabelText(/name/i)).toHaveValue('Tal');
    expect(notice()).toBeInTheDocument();
  });
});

describe('the words of an automatic email', () => {
  const words = () => <AutomaticEmailWords emailKey="quote_nudge" />;
  const box = () => screen.getByLabelText(/message/i);

  it('come back when the boxes are opened, not before, and are let go once saved', async () => {
    show(words());
    press('Edit email text');
    fireEvent.change(box(), { target: { value: 'Did you see our quote?' } });
    show(words());
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    press('Edit email text');
    expect(notice()).toBeInTheDocument();
    expect(box()).toHaveValue('Did you see our quote?');
    press('Save');
    await waitFor(() => expect(h.saveWords).toHaveBeenCalledOnce());
    // The other language is still written from them.
    expect(h.saveWords.mock.calls[0][2]).toMatchObject({ message: { en: 'Did you see our quote?', he: 'מילים' } });
    await waitFor(() => expect(kept()).toEqual([]));
  });

  it('"Start again" leaves nothing to save', () => {
    show(words());
    press('Edit email text');
    const standard = (box() as HTMLTextAreaElement).value;
    fireEvent.change(box(), { target: { value: 'Did you see our quote?' } });
    show(words());
    press('Edit email text');
    press('Start again');
    expect(box()).toHaveValue(standard);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });
});

describe('the public shop', () => {
  it('has the cart and the details again after a reload, on this tab only, until the order is sent', async () => {
    h.catalogue = [
      { id: 'i-1', name: 'Hair net', description: null, price_minor: 1500, currency: 'ILS', image_path: null, variants: [{ id: 'v-1', label: 'One size', in_stock: true }] },
    ];
    show(<PublicShopPage />);
    fireEvent.click(await screen.findByRole('button', { name: /add/i }));
    type('Full name', 'Ron Quill');
    expect(localStore.keys().filter((k) => k.startsWith('draft:form:'))).toEqual([]);

    show(<PublicShopPage />);
    await waitFor(() => expect(notice()).toBeInTheDocument());
    expect(screen.getByLabelText('Full name')).toHaveValue('Ron Quill');
    expect(within(screen.getByLabelText('Your cart')).getByText(/Hair net/)).toBeInTheDocument();
    type('Email', 'ron@example.test');
    press(/order/i);
    await waitFor(() => expect(h.checkout).toHaveBeenCalledWith(expect.objectContaining({ lines: [{ variantId: 'v-1', quantity: 1 }] })));
    await waitFor(() => expect(kept()).toEqual([]));
  });
});

describe('shop items', () => {
  it('each item keeps its own typing, sizes too', async () => {
    show(<ShopProducts />);
    press('Change Hair net');
    type(/^Price/, '18');
    press('Add size');
    fireEvent.change(screen.getAllByLabelText('Size')[1], { target: { value: 'Large' } });
    press('Change Shoes');
    expect(screen.getByLabelText(/^Price/)).toHaveValue(15);

    show(<ShopProducts />);
    press('Change Hair net');
    expect(notice()).toBeInTheDocument();
    expect(screen.getByLabelText(/^Price/)).toHaveValue(18);
    expect(screen.getAllByLabelText('Size')[1]).toHaveValue('Large');
    press('Save');
    await waitFor(() => expect(h.saveItem).toHaveBeenCalledOnce());
    await waitFor(() => expect(kept()).toEqual([]));
  });
});

describe('an automatic email of the studio\'s own', () => {
  const modes = { classes: true, projects: false, appointments: false };
  const dialog = () => <AutoEmailDialog open onClose={() => {}} rule={null} studio="Quill Studio" modes={modes as never} />;

  it('comes back with its words, its other language still to be written, and is let go once saved', async () => {
    show(dialog());
    type(/^Subject/, 'Welcome in');
    type(/^Name/, 'First hello');
    show(dialog());
    expect(notice()).toBeInTheDocument();
    expect(screen.getByLabelText(/^Subject/)).toHaveValue('Welcome in');
    expect(screen.getByLabelText(/^Name/)).toHaveValue('First hello');
    press('Save (on)');
    await waitFor(() => expect(h.saveAuto).toHaveBeenCalledOnce());
    expect(h.saveAuto.mock.calls[0][0].draft).toMatchObject({ name: 'First hello', words: { subject: { en: 'Welcome in', he: 'מילים' } } });
    await waitFor(() => expect(kept()).toEqual([]));
  });
});

describe('Send gallery', () => {
  it('its words come back in an open box, so they go with the email', async () => {
    show(<SendGalleryButton engagementId="e-1" />);
    press('Edit email text or add a photo');
    expect(kept()).toEqual([]);
    type('Your message to the client', 'It was lovely to meet you all.');
    show(<SendGalleryButton engagementId="e-2" />);
    expect(screen.queryByLabelText('Your message to the client')).toBeNull();
    show(<SendGalleryButton engagementId="e-1" />);
    expect(notice()).toBeInTheDocument();
    expect(screen.getByLabelText('Your message to the client')).toHaveValue('It was lovely to meet you all.');
    expect(screen.getByLabelText(/^Signed/)).toHaveValue('Rena');
    press('Send gallery');
    await waitFor(() => expect(h.sendGallery.mock.calls[0]?.[0]).toMatchObject({ message: 'It was lovely to meet you all.' }));
    await waitFor(() => expect(kept()).toEqual([]));
  });
});

describe('Ask for a payment', () => {
  const dialog = () => <AskForPaymentDialog person={{ id: 'c-1', name: 'Dana Alder' }} onClose={() => {}} />;
  const project = { key: 'project:e-1', kind: 'project', engagementId: 'e-1', label: 'Family', amountMinor: 90000 };
  const wedding = { key: 'project:e-2', kind: 'project', engagementId: 'e-2', label: 'Wedding', amountMinor: 800000 };
  const other = { key: 'other', kind: 'other', label: '', amountMinor: null };

  it('comes back with what it is for and the amount, and is let go once sent', async () => {
    h.choices = [project, other];
    show(dialog());
    fireEvent.click(screen.getByRole('radio', { name: 'Something else' }));
    type("What it's for", 'Extra prints');
    type(/^Amount/, '120');
    show(dialog());
    expect(notice()).toBeInTheDocument();
    expect(screen.getByLabelText("What it's for")).toHaveValue('Extra prints');
    expect(screen.getByLabelText(/^Amount/)).toHaveValue('120');
    press('Send pay link');
    await waitFor(() => expect(h.ask).toHaveBeenCalledWith(expect.objectContaining({ label: 'Extra prints', amountMinor: 12000 })));
    await waitFor(() => expect(kept()).toEqual([]));
  });

  it('an amount typed for something no longer there never moves to something else', () => {
    h.choices = [project, other];
    show(dialog());
    type(/^Amount/, '450');
    h.choices = [wedding, other];
    show(dialog());
    expect(screen.getByLabelText(/^Amount/)).toHaveValue('8000');
    type(/^Amount/, '7000');
    expect(screen.getByLabelText(/^Amount/)).toHaveValue('7000');
  });
});
