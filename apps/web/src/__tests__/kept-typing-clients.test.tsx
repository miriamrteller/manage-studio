// @vitest-environment jsdom
/**
 * Clients, enquiries, enrolment and emails: what was typed is there again after the form was
 * closed or the page reloaded, says it isn't saved yet, and is gone once it is saved
 * (useKeptTyping; owner, 29 Dec 2026).
 * Run: pnpm -C apps/web test kept-typing-clients.test.tsx
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { localStore, sessionStore } from '@/lib/browserStorage';

const h = vi.hoisted(() => ({
  invoke: vi.fn(),
  rpc: vi.fn(),
  sendFeedback: vi.fn(),
  saveForm: vi.fn(),
  saveOwn: vi.fn(),
  sendBlast: vi.fn(),
  saveDiscounts: vi.fn(),
  saveReminders: vi.fn(),
  leadForm: {} as unknown,
}));

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ user: null, isLoading: false, isProfileChecked: true }) }));
vi.mock('@/lib/supabase', () => ({
  supabase: { functions: { invoke: h.invoke }, rpc: h.rpc, from: vi.fn(), auth: { getSession: async () => ({ data: { session: null } }) } },
}));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => false }));
vi.mock('@/legal/useLegalDocument', () => ({ useLegalLang: () => 'en' }));
vi.mock('@/components/PrivacyNotice', () => ({ PrivacyNotice: () => null }));
vi.mock('@/lib/monitoring/sendFeedback', async (orig) => ({
  ...(await orig<typeof import('@/lib/monitoring/sendFeedback')>()),
  sendFeedback: h.sendFeedback,
}));
vi.mock('@/features/crm/services/leadFormsService', () => ({
  isFormSlugFree: async () => true,
  saveNamedForm: h.saveForm,
  listFormOfferings: async () => [],
  listNamedForms: async () => [],
  namedFormCounts: async () => ({}),
  deleteNamedForm: vi.fn(),
  uploadFormImage: vi.fn(),
  prepareFormImage: vi.fn(),
  FORM_IMAGE_MAX_BYTES: 1,
}));
vi.mock('@/features/client-actions/clientActionsService', async (orig) => ({
  ...(await orig<typeof import('@/features/client-actions/clientActionsService')>()),
  fetchClientDiscounts: async (_tenant: string, emails: string[]) =>
    emails.map((email) => ({ id: `d-${email}`, email, unit: 'percent', value: 15, note: 'On file' })),
  saveClientDiscounts: h.saveDiscounts,
}));
vi.mock('@/features/own-columns/ownColumnsService', () => ({
  OwnColumnsService: {
    list: async () => [
      { id: 'a', name: 'Shoe size', hidden: false, private: false, teachers_can_see: false },
      { id: 'b', name: 'Allergies', hidden: false, private: true, teachers_can_see: false },
    ],
    forClient: async () => ({ values: { a: '38' }, differences: [] }),
    saveForClient: h.saveOwn,
  },
}));
vi.mock('@/features/classes/hooks/useClasses', () => ({ useClasses: () => ({ classes: [], isLoading: false }) }));
vi.mock('@/features/levels/hooks/useLevels', () => ({ useLevels: () => ({ levels: [], isLoading: false }) }));
vi.mock('@/features/notifications-admin/hooks/useNotificationBlast', () => {
  const previewRecipients = async () => [{ recipient_email: 'noa@example.test', recipient_name: 'Noa' }];
  return {
    useNotificationBlast: () => ({ previewRecipients, explainAccountExclusion: vi.fn(), isPreviewing: false, sendBlast: h.sendBlast, isSending: false }),
  };
});
vi.mock('@/services/tenantSettings', () => ({
  readTenantSetting: async () => ({ morning: true, wear_en: 'Black leotard', closed_dates: ['2027-01-03'] }),
  saveTenantSettings: h.saveReminders,
}));
vi.mock('@/features/email-texts/useEditableEmail', () => ({
  useEditableEmail: () => ({ save: async () => true }),
  useReleasedEditableEmail: () => ({ save: async () => true }),
}));
vi.mock('@/features/email-texts/EditEmailSection', () => ({ EditEmailSection: () => null }));

import { ReportProblemDialog } from '@/components/ReportProblem/ReportProblemDialog';
import { ClientDiscountDialog } from '@/features/client-actions/ClientDiscountDialog';
import { InquiryForm } from '@/features/crm/components/InquiryForm';
import { NamedFormsManager } from '@/features/crm/components/NamedFormsManager';
import { StepSelectStudent } from '@/features/enrolment/components/StepSelectStudent';
import { ClassRemindersSetting } from '@/features/notifications-admin/components/ClassRemindersSetting';
import { NotificationBlastForm } from '@/features/notifications-admin/components/NotificationBlastForm';
import { OwnColumnsSection } from '@/features/own-columns/OwnColumnsSection';
import { PersonForm } from '@/features/people/components/PersonForm';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';

const NOTICE = 'Not saved yet. We kept what you typed last time.';
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const keptIn = (store: typeof localStore) =>
  store
    .keys()
    .filter((k) => k.startsWith('draft:form:'))
    .map((k) => store.getItem(k));
const nothingKept = () => expect([...keptIn(localStore), ...keptIn(sessionStore)]).toEqual([]);

beforeAll(() => {
  // jsdom has no <dialog> methods.
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

beforeEach(async () => {
  await setLanguage('en');
  setTenant('dance');
  vi.clearAllMocks();
  h.invoke.mockResolvedValue({ data: { outcome: 'created' }, error: null });
  h.rpc.mockImplementation(async (name: string) => ({ data: name === 'get_lead_form' ? h.leadForm : null, error: null }));
  h.leadForm = {};
});

describe('the public enquiry form', () => {
  const field = (name: string) => document.getElementById(`inquire-${name}`) as HTMLInputElement;

  it('keeps contact details and picked answers for this tab, never written answers, and still arrives', async () => {
    h.leadForm = {
      presets: { experience: { enabled: true, required: false } },
      custom: [{ id: 'health', type: 'short_text', label: { en: 'Anything we should know?', he: 'x' }, required: false }],
    };
    renderInApp(<InquiryForm />);
    const experience = await screen.findByRole('group', { name: /Previous experience/ });
    type(field('name'), 'Dana');
    type(field('email'), 'dana@example.test');
    type(field('message'), 'Classes on Mondays');
    fireEvent.click(experience.querySelector('input[value="some"]')!);
    type(screen.getByLabelText(/Anything we should know/), 'Asthma');
    expect(keptIn(localStore)).toEqual([]);
    expect(keptIn(sessionStore).join()).not.toContain('Asthma');
    cleanup();

    renderInApp(<InquiryForm />);
    expect(await screen.findByText(NOTICE)).toBeInTheDocument();
    expect(field('name')).toHaveValue('Dana');
    expect(field('message')).toHaveValue('Classes on Mondays');
    expect(document.querySelector('input[value="some"]')).toBeChecked();
    expect(screen.getByLabelText(/Anything we should know/)).toHaveValue('');

    fireEvent.submit(field('name').closest('form')!);
    await waitFor(() => expect(h.invoke).toHaveBeenCalled());
    const { body } = h.invoke.mock.calls[0][1] as { body: Record<string, unknown> };
    // Sent within seconds of opening: the time check for robots must not swallow it.
    expect(body).toMatchObject({ name: 'Dana', elapsedMs: null, answers: { experience: 'some' } });
    await waitFor(nothingKept);
  });

  it('stays kept when sending fails', async () => {
    h.invoke.mockResolvedValue({ data: { error: 'server' }, error: null });
    renderInApp(<InquiryForm />);
    await waitFor(() => expect(h.rpc).toHaveBeenCalled());
    await waitFor(() => {
      type(field('name'), 'Noa');
      type(field('email'), 'noa@example.test');
      expect(keptIn(sessionStore)).toHaveLength(1);
    });
    fireEvent.submit(field('name').closest('form')!);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(keptIn(sessionStore)).toHaveLength(1);
  });
});

describe('a named form', () => {
  it('comes back with its link and words, and is gone once saved', async () => {
    renderInApp(<NamedFormsManager />);
    press('New form');
    type(screen.getByLabelText(/^Name \(only you see it\)/), 'Open day');
    type(screen.getByLabelText('Title in English'), 'Come and dance');
    cleanup();

    renderInApp(<NamedFormsManager />);
    press('New form');
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Name \(only you see it\)/)).toHaveValue('Open day');
    expect(screen.getByLabelText('Title in English')).toHaveValue('Come and dance');
    // The link was not typed by hand, so it still follows the name.
    type(screen.getByLabelText(/^Name \(only you see it\)/), 'Open week');
    expect(screen.getByDisplayValue('open-week')).toBeInTheDocument();
    h.saveForm.mockResolvedValue('f-1');
    press('Save');
    await waitFor(() => expect(h.saveForm).toHaveBeenCalled());
    await waitFor(nothingKept);
  });
});

describe("a client's special price", () => {
  const open = (personId: string) =>
    renderInApp(<ClientDiscountDialog clients={[{ personId, name: 'Tal', email: `${personId}@example.test` }]} onClose={() => {}} />);

  it('is put back over what is on file, for that client only', async () => {
    open('p1');
    const value = await screen.findByDisplayValue('15');
    nothingKept();
    type(value, '25');
    cleanup();

    open('p2');
    expect(await screen.findByDisplayValue('15')).toBeInTheDocument();
    expect(screen.queryByText(NOTICE)).toBeNull();
    cleanup();

    open('p1');
    expect(await screen.findByDisplayValue('25')).toBeInTheDocument();
    expect(screen.getByDisplayValue('On file')).toBeInTheDocument();
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    h.saveDiscounts.mockResolvedValue(undefined);
    press('Save special price');
    await waitFor(() => expect(h.saveDiscounts).toHaveBeenCalled());
    expect(h.saveDiscounts.mock.calls[0][2]).toMatchObject({ unit: 'percent', value: 25 });
    await waitFor(nothingKept);
  });
});

describe('an email to a group', () => {
  it('comes back ready to send, and is gone once sent', async () => {
    renderInApp(<NotificationBlastForm />);
    const template = (screen.getByLabelText('Message') as HTMLTextAreaElement).value;
    expect(template).toContain('Test Studio');
    nothingKept();
    type(screen.getByLabelText(/^Subject/), 'No class on Monday');
    type(screen.getByLabelText('Message'), 'Hi, the studio is closed on Monday.');
    fireEvent.click(screen.getByRole('radio', { name: 'Leads (not enrolled yet)' }));
    cleanup();

    renderInApp(<NotificationBlastForm />);
    expect(await screen.findByText(NOTICE)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Subject/)).toHaveValue('No class on Monday');
    expect(screen.getByLabelText('Message')).toHaveValue('Hi, the studio is closed on Monday.');
    expect(screen.getByRole('radio', { name: 'Leads (not enrolled yet)' })).toBeChecked();
    h.sendBlast.mockResolvedValue({ sent: 1, total: 1, failed: 0, copySent: false });
    const send = () => screen.getAllByRole('button', { name: 'Send email' });
    await waitFor(() => expect(send()[0]).toBeEnabled());
    fireEvent.click(send()[0]);
    await screen.findByRole('dialog');
    fireEvent.click(send().at(-1)!);
    await waitFor(() => expect(h.sendBlast).toHaveBeenCalled());
    expect(h.sendBlast.mock.calls[0][0].values).toMatchObject({ subject: 'No class on Monday', scope: 'leads' });
    await waitFor(nothingKept);
  });
});

describe('class reminders', () => {
  it('words and a picked day come back over the saved ones', async () => {
    renderInApp(<ClassRemindersSetting />);
    type(await screen.findByLabelText('What to wear (English)'), 'Pink tights');
    type(document.querySelector('input[type="date"]')!, '2027-02-07');
    cleanup();

    renderInApp(<ClassRemindersSetting />);
    expect(await screen.findByText(NOTICE)).toBeInTheDocument();
    expect(screen.getByLabelText('What to wear (English)')).toHaveValue('Pink tights');
    expect(document.querySelector('input[type="date"]')).toHaveValue('2027-02-07');
    press('Save');
    await waitFor(() => expect(h.saveReminders).toHaveBeenCalled());
    expect(h.saveReminders.mock.calls[0][1]).toMatchObject({
      class_reminders: { wear_en: 'Pink tights', closed_dates: ['2027-01-03', '2027-02-07'], morning: true },
    });
    await waitFor(nothingKept);
  });
});

describe('who is enrolling', () => {
  const step = (create: () => Promise<void> = async () => undefined) => (
    <StepSelectStudent
      mode="admin"
      constraints={{} as never}
      guardian={null}
      students={[]}
      guardianPersonId={null}
      studentsLoading={false}
      studentsError={null}
      onSelectPerson={() => undefined}
      onCreateMinor={async () => undefined}
      onCreateAdult={create}
      onCreateMinorWithGuardian={async () => undefined}
    />
  );
  const name = () => screen.getByPlaceholderText('Full name');

  it('stays kept while moving back and forth, until the person is saved', async () => {
    renderInApp(step());
    press(/new adult/i);
    type(name(), 'Avi Alder');
    press('Back');
    press(/new adult/i);
    expect(name()).toHaveValue('Avi Alder');
    cleanup();

    const create = vi.fn(async () => undefined);
    renderInApp(step(create));
    press(/new adult/i);
    expect(name()).toHaveValue('Avi Alder');
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    fireEvent.submit(name().closest('form')!);
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Avi Alder' })));
    await waitFor(nothingKept);
  });
});

describe('health and other private answers stay off the device', () => {
  it("a client's medical notes and allergies are not kept; an empty field is still sent as it was", async () => {
    const person = { id: '11111111-1111-4111-8111-111111111111', name: 'Noa', email: null, date_of_birth: '2018-05-04', status: 'active' as const };
    renderInApp(<PersonForm person={person} onSubmit={async () => undefined} />);
    type(screen.getByLabelText(/^Full name/), 'Noa Quill');
    type(screen.getByLabelText(/^Medical notes/), 'Asthma');
    expect(keptIn(localStore)).toHaveLength(1);
    expect(keptIn(localStore).join()).not.toContain('Asthma');
    cleanup();

    const save = vi.fn(async () => undefined);
    renderInApp(<PersonForm person={person} onSubmit={save} />);
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Full name/)).toHaveValue('Noa Quill');
    fireEvent.submit(screen.getByLabelText(/^Full name/).closest('form')!);
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect((save.mock.calls as unknown[][])[0][0]).toMatchObject({ name: 'Noa Quill', email: null });
    await waitFor(nothingKept);
  });

  it("the studio's own columns come back, private ones do not", async () => {
    renderInApp(<OwnColumnsSection personId="p1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    type(screen.getByLabelText('Shoe size'), '39');
    type(screen.getByLabelText('Allergies'), 'Nuts');
    expect(keptIn(localStore).join()).not.toContain('Nuts');
    cleanup();

    renderInApp(<OwnColumnsSection personId="p1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    expect(screen.getByLabelText('Shoe size')).toHaveValue('39');
    expect(screen.getByLabelText('Allergies')).toHaveValue('');
    press('Save');
    await waitFor(() => expect(h.saveOwn).toHaveBeenCalled());
    await waitFor(nothingKept);
  });
});

describe('Send feedback, which starts empty each time it opens', () => {
  const dialog = (isOpen: boolean) => <ReportProblemDialog isOpen={isOpen} onClose={() => {}} tenantId="t1" />;
  const message = () => screen.getByLabelText(/^What happened/);

  it('has the message again after a reload, and after closing and opening', async () => {
    render(dialog(true));
    fireEvent.click(screen.getByRole('radio', { name: 'Bug' }));
    type(message(), 'The list is empty');
    cleanup();

    const { rerender } = render(dialog(false));
    rerender(dialog(true));
    expect(message()).toHaveValue('The list is empty');
    expect(screen.getByText(NOTICE)).toBeInTheDocument();

    rerender(dialog(false));
    rerender(dialog(true));
    expect(message()).toHaveValue('The list is empty');

    h.sendFeedback.mockResolvedValue(true);
    press('Send');
    await waitFor(() => expect(h.sendFeedback).toHaveBeenCalled());
    await waitFor(nothingKept);
    rerender(dialog(false));
    rerender(dialog(true));
    expect(screen.queryByText(NOTICE)).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
