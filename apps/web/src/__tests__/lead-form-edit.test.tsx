// @vitest-environment jsdom
/**
 * Lead forms > Edit form (owner, 24 Dec 2026): every line of the enquiry form can be reworded
 * (incl. "What are you interested in?" and its hint) and put in any order; phone and message
 * can be hidden or required; name and email always stay. Old leads keep their words.
 * Run: pnpm -C apps/web test lead-form-edit
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import {
  formQuestions,
  formText,
  missingBuiltins,
  moveField,
  orderedFields,
  parseLeadFormConfig,
  questionCount,
  type LeadFormConfig,
} from '@shared/index';

const h = vi.hoisted(() => ({
  invoke: vi.fn(async (..._args: unknown[]): Promise<{ data: unknown; error: unknown }> => ({ data: { outcome: 'created' }, error: null })),
  rpc: vi.fn(async (name: string): Promise<{ data: unknown; error: unknown }> => {
    if (name === 'get_lead_form') return { data: h.form, error: null };
    if (name === 'get_public_offerings_by_subdomain') return { data: h.classes, error: null };
    return { data: null, error: { message: 'unknown' } };
  }),
  update: vi.fn(),
  form: {} as unknown,
  user: null as unknown,
  released: true,
  classes: [] as Array<{ id: string; name: string }>,
  tenant: { id: 't-1', name: 'Creative Ballet', subdomain: 'creativeballet', vertical: 'dance-studio', business_preset: 'programs' },
}));
// Signed out: the public form starts blank (signed-in prefill: prefill-enrolment.test.tsx).
vi.mock('@/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ user: h.user, isLoading: false, isProfileChecked: true }),
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    functions: { invoke: h.invoke },
    rpc: h.rpc,
    from: () => ({
      select: () => ({ eq: () => ({ single: async () => ({ data: { lead_form: h.form }, error: null }) }) }),
      update: (values: unknown) => {
        h.update(values);
        return { eq: async () => ({ error: null }) };
      },
    }),
  },
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o && 'count' in o ? `${k}:${o.count}` : k),
    i18n: { language: 'en' },
  }),
}));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => h.released }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => h.tenant }));
vi.mock('@/lib/resolveTenantSubdomain', () => ({ resolveTenantSubdomain: () => 'creativeballet' }));
vi.mock('@/legal/useLegalDocument', () => ({ useLegalLang: () => 'en' }));
vi.mock('@/components/PrivacyNotice', () => ({ PrivacyNotice: () => null }));
vi.mock('@/lib/query-client', () => ({ default: { invalidateQueries: vi.fn(async () => undefined) } }));

import { InquiryForm } from '@/features/crm/components/InquiryForm';
import { LeadFormSettings } from '@/features/settings/components/LeadFormSettings';
import { returnPath } from '@/pages/LeadFormEditPage';

function wrap(ui: ReactNode, url = '/inquire') {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.clearAllMocks();
  h.form = {};
  h.user = null;
  h.released = true;
  h.classes = [];
});


describe('shared rules: words, order, phone and message', () => {
  it('reads the studio\'s words, phone/message settings and order, and drops the rest', () => {
    const parsed = parseLeadFormConfig({
      presets: { experience: { enabled: true, required: false, options: { none: { en: 'Never danced' }, bogus: { en: 'x' } } } },
      custom: [],
      texts: { title: { en: '  Say hello ', he: '' }, message: { en: '', he: 'מה מעניין אתכם?' }, nonsense: { en: 'x' } },
      builtins: { phone: { enabled: false, required: true }, message: { required: true }, name: { enabled: false } },
      order: ['message', 'name', 'message', 42, 'email'],
    });
    expect(parsed.texts).toEqual({
      title: { en: 'Say hello', he: 'Say hello' },
      message: { en: 'מה מעניין אתכם?', he: 'מה מעניין אתכם?' },
    });
    // Hidden can't be required; name and email are never hidden.
    expect(parsed.builtins).toEqual({ phone: { enabled: false, required: false }, message: { enabled: true, required: true } });
    expect(parsed.order).toEqual(['message', 'name', 'email']);
    expect(parsed.presets.experience?.options).toEqual({ none: { en: 'Never danced', he: 'Never danced' } });
  });

  it('phone and email stand together: they move as one, and swap between themselves', () => {
    const all = () => true;
    // An order saved before, with the message between them.
    expect(orderedFields({ order: ['name', 'email', 'message', 'phone'] }, [])).toEqual(['name', 'email', 'phone', 'message']);
    const usual = ['name', 'phone', 'email', 'message', 'c_a'];
    expect(moveField(usual, 'message', -1, all)).toEqual(['name', 'message', 'phone', 'email', 'c_a']);
    expect(moveField(usual, 'name', 1, all)).toEqual(['phone', 'email', 'name', 'message', 'c_a']);
    expect(moveField(usual, 'phone', -1, all)).toEqual(['phone', 'email', 'name', 'message', 'c_a']);
    expect(moveField(usual, 'email', 1, all)).toEqual(['name', 'message', 'phone', 'email', 'c_a']);
    expect(moveField(usual, 'email', -1, all)).toEqual(['name', 'email', 'phone', 'message', 'c_a']);
    expect(moveField(usual, 'phone', 1, all)).toEqual(['name', 'email', 'phone', 'message', 'c_a']);
    expect(moveField(usual, 'name', -1, all)).toEqual(usual);
    // A ready-made question that isn't ticked keeps its place.
    expect(moveField(usual, 'c_a', -1, (k) => k !== 'message')).toEqual(['name', 'c_a', 'phone', 'message', 'email']);
  });

  it('a studio that never edited has the usual order', () => {
    expect(orderedFields({}, ['child_name', 'c_abc'])).toEqual(['name', 'phone', 'email', 'message', 'child_name', 'c_abc']);
    expect(formText({}, 'title', 'en')).toBeNull();
    expect(missingBuiltins({}, { phone: '', message: '' })).toEqual([]);
  });

  it('keeps the saved order; a new question goes after the field it followed', () => {
    const config = { order: ['child_name', 'message', 'name', 'email', 'phone'] };
    expect(orderedFields(config, ['child_name', 'c_new'])).toEqual(['child_name', 'c_new', 'message', 'name', 'email', 'phone']);
    // A hidden phone is left out.
    expect(orderedFields({ ...config, builtins: { phone: { enabled: false, required: false } } }, ['child_name'])).toEqual([
      'child_name',
      'message',
      'name',
      'email',
    ]);
  });

  it('a required phone or message must be filled in', () => {
    const config = { builtins: { phone: { enabled: true, required: true }, message: { enabled: true, required: true } } };
    expect(missingBuiltins(config, { phone: ' ', message: null })).toEqual(['phone', 'message']);
    expect(missingBuiltins(config, { phone: '050', message: 'Hi' })).toEqual([]);
  });

  it('ready-made answers show in the studio\'s words but keep their values', () => {
    const config = parseLeadFormConfig({
      presets: { experience: { enabled: true, required: false, label: { en: 'Danced before?' }, options: { none: { en: 'Never' } } } },
      custom: [],
    });
    const [q] = formQuestions(config, 'classes');
    expect(q.label.en).toBe('Danced before?');
    expect(q.options.map((o) => [o.value, o.label.en])).toEqual([
      ['none', 'Never'],
      ['some', 'Up to a year'],
      ['more', 'More than a year'],
    ]);
  });
});

describe('public form uses the studio\'s words and order', () => {
  it('shows its own words, its order and hides the phone', async () => {
    h.form = {
      presets: { child_name: { enabled: true, required: false } },
      custom: [],
      texts: {
        title: { en: 'Book your first class', he: 'x' },
        message: { en: 'Anything we should know?', he: 'x' },
        message_placeholder: { en: 'Allergies, worries…', he: 'x' },
        submit: { en: 'Send it', he: 'x' },
      },
      builtins: { phone: { enabled: false, required: false } },
      order: ['child_name', 'name', 'email', 'message'],
    } satisfies LeadFormConfig;
    const { container } = wrap(<InquiryForm />);
    await screen.findByLabelText(/Child's name/);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Book your first class');
    const message = screen.getByLabelText(/Anything we should know\?/) as HTMLTextAreaElement;
    expect(message.placeholder).toBe('Allergies, worries…');
    expect(screen.getByRole('button', { name: 'Send it' })).toBeTruthy();
    expect(screen.queryByLabelText(/pages.crm.inquire.phone/)).toBeNull();
    const ids = [...container.querySelectorAll('form input:not([type=checkbox]), form textarea')]
      .map((el) => el.id)
      .filter((id) => id.startsWith('inquire-') && id !== 'inquire-website');
    expect(ids).toEqual(['inquire-q-child_name', 'inquire-name', 'inquire-email', 'inquire-message']);
  });

  it('a required phone left empty stops the send and is marked', async () => {
    h.form = { presets: {}, custom: [], builtins: { phone: { enabled: true, required: true } } };
    wrap(<InquiryForm />);
    const phone = await screen.findByLabelText(/pages.crm.inquire.phone \*/);
    fireEvent.change(screen.getByLabelText(/pages.crm.inquire.name/), { target: { value: 'Dana' } });
    fireEvent.change(screen.getByLabelText(/pages.crm.inquire.email/), { target: { value: 'dana@example.com' } });
    fireEvent.submit(phone.closest('form')!);
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'pages.crm.inquire.answers_error');
    expect(phone.getAttribute('aria-invalid')).toBe('true');
    expect(h.invoke).not.toHaveBeenCalled();
  });
});

describe('Edit form', () => {
  const savedForm = () => (h.update.mock.calls[0][0] as { lead_form: LeadFormConfig }).lead_form;

  it('every line starts filled in; untouched words are not saved as the studio\'s own', async () => {
    wrap(<LeadFormSettings />);
    const name = await screen.findAllByLabelText(/settings.lead_form.field_name/);
    expect((name[0] as HTMLInputElement).value).toBe('pages.crm.inquire.name');
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1));
    expect(savedForm().texts).toBeUndefined();
    expect(savedForm().builtins).toBeUndefined();
  });

  it('rewords "What are you interested in?", its hint and a ready-made question', async () => {
    wrap(<LeadFormSettings />);
    const [messageEn] = await screen.findAllByLabelText(/settings.lead_form.field_message English/);
    fireEvent.change(messageEn, { target: { value: 'What would you like to learn?' } });
    // Name, email, phone and message each have a hint; the message box is the fourth.
    const hintEn = screen.getAllByLabelText(/settings.lead_form.placeholder English/)[3];
    fireEvent.change(hintEn, { target: { value: 'e.g. ballet for my son' } });
    // Ticked in the ready-made list, it appears in the form list to reword.
    fireEvent.click(screen.getByRole('checkbox', { name: "Child's name" }));
    const [childEn] = screen.getAllByLabelText(/Child's name English/);
    fireEvent.change(childEn, { target: { value: "Daughter's first name" } });
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1));
    expect(savedForm().texts?.message?.en).toBe('What would you like to learn?');
    expect(savedForm().texts?.message_placeholder?.en).toBe('e.g. ballet for my son');
    expect(savedForm().presets.child_name?.label?.en).toBe("Daughter's first name");
  });

  it('moves a question up with the keyboard-reachable ↑ button and saves the order', async () => {
    wrap(<LeadFormSettings />);
    await screen.findAllByRole('button', { name: /settings.lead_form.move_up_named/ });
    const ups = screen.getAllByRole('button', { name: /settings.lead_form.move_up_named/ });
    // The first line can't move up.
    expect((ups[0] as HTMLButtonElement).disabled).toBe(true);
    // The message box (4th line) goes up one, before how to reach them (phone and email go together).
    fireEvent.click(ups[3]);
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1));
    expect(savedForm().order?.slice(0, 4)).toEqual(['name', 'message', 'phone', 'email']);
  });

  it('hides the phone and makes the message required', async () => {
    wrap(<LeadFormSettings />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'settings.lead_form.field_phone' }));
    const required = screen.getAllByRole('checkbox', { name: 'settings.lead_form.required' });
    // Phone's Required is off and disabled once hidden; the message box's is next.
    expect((required[0] as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(required[1]);
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1));
    expect(savedForm().builtins).toEqual({
      phone: { enabled: false, required: false },
      message: { enabled: true, required: true },
    });
  });
});

describe('Edit this form on the form itself', () => {
  it('a visitor never sees it', async () => {
    wrap(<InquiryForm />);
    await screen.findByLabelText(/pages.crm.inquire.name/);
    expect(screen.queryByRole('link', { name: 'pages.crm.inquire.edit_this_form' })).toBeNull();
  });

  it('an admin of another studio never sees it', async () => {
    h.user = { id: 'u', role: ['tenant_admin'], tenant_id: 'other' };
    wrap(<InquiryForm />);
    await screen.findByLabelText(/pages.crm.inquire.name/);
    expect(screen.queryByRole('link', { name: 'pages.crm.inquire.edit_this_form' })).toBeNull();
  });

  it('this studio\'s admin gets a link that comes back to the form', async () => {
    h.user = { id: 'u', role: ['tenant_admin'], tenant_id: 't-1' };
    wrap(<InquiryForm />, '/f/open-day?src=flyer');
    const link = await screen.findByRole('link', { name: 'pages.crm.inquire.edit_this_form' });
    expect(link.getAttribute('href')).toBe(`/admin/leads/form?from=${encodeURIComponent('/f/open-day?src=flyer')}`);
  });

  it('not in a studio\'s own website, and not before the feature reaches the studio', async () => {
    h.user = { id: 'u', role: ['tenant_admin'], tenant_id: 't-1' };
    const { unmount } = wrap(<InquiryForm embedded />);
    await screen.findByLabelText(/pages.crm.inquire.name/);
    expect(screen.queryByRole('link', { name: 'pages.crm.inquire.edit_this_form' })).toBeNull();
    unmount();
    h.released = false;
    wrap(<InquiryForm />);
    await screen.findByLabelText(/pages.crm.inquire.name/);
    expect(screen.queryByRole('link', { name: 'pages.crm.inquire.edit_this_form' })).toBeNull();
  });

  it('Back and Save go only to a page on this site', () => {
    expect(returnPath('/inquire')).toBe('/inquire');
    expect(returnPath('/f/open-day?src=flyer')).toBe('/f/open-day?src=flyer');
    expect(returnPath(null)).toBe('/admin/leads/get');
    expect(returnPath('https://evil.example')).toBe('/admin/leads/get');
    expect(returnPath('//evil.example')).toBe('/admin/leads/get');
    expect(returnPath('/\\evil.example')).toBe('/admin/leads/get');
  });
});

describe('date answers and hint text (owner, 24 Dec 2026)', () => {
  it('own questions can ask for a date; hints stay only where a box can show one', () => {
    const parsed = parseLeadFormConfig({
      presets: { child_name: { enabled: true, required: false, placeholder: { en: 'First name only' } } },
      custom: [
        { id: 'when', type: 'date', label: { en: 'When would you like to start?' }, required: false, placeholder: { en: 'x' } },
        { id: 'size', type: 'number', label: { en: 'How many people?' }, required: false, placeholder: { en: 'e.g. 4' } },
        { id: 'pick', type: 'select', label: { en: 'Pick' }, required: false, options: [{ en: 'A' }], placeholder: { en: 'x' } },
      ],
    });
    expect(parsed.custom.map((q) => [q.type, q.placeholder?.en])).toEqual([
      ['date', undefined],
      ['number', 'e.g. 4'],
      ['select', undefined],
    ]);
    expect(parsed.presets.child_name?.placeholder).toEqual({ en: 'First name only', he: 'First name only' });
  });

  it('the form shows a date box and the hints, and sends the date', async () => {
    h.form = {
      presets: { child_name: { enabled: true, required: false, placeholder: { en: 'First name only', he: 'x' } } },
      custom: [{ id: 'when', type: 'date', label: { en: 'Start date', he: 'x' }, required: false }],
      texts: { phone_placeholder: { en: '050-0000000', he: 'x' } },
    } satisfies LeadFormConfig;
    wrap(<InquiryForm />);
    const child = (await screen.findByLabelText(/Child's name/)) as HTMLInputElement;
    expect(child.placeholder).toBe('First name only');
    expect((screen.getByLabelText(/pages.crm.inquire.phone/) as HTMLInputElement).placeholder).toBe('050-0000000');
    const when = screen.getByLabelText(/Start date/) as HTMLInputElement;
    expect(when.type).toBe('date');
    fireEvent.change(screen.getByLabelText(/pages.crm.inquire.name/), { target: { value: 'Dana' } });
    fireEvent.change(screen.getByLabelText(/pages.crm.inquire.email/), { target: { value: 'dana@example.com' } });
    fireEvent.change(when, { target: { value: '2027-02-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'pages.crm.inquire.submit' }));
    await screen.findByRole('status');
    const body = (h.invoke.mock.calls[0] as unknown as [string, { body: Record<string, unknown> }])[1].body;
    expect(body.answers).toEqual({ c_when: '2027-02-01' });
  });

  it('the editor saves a hint for an own question', async () => {
    wrap(<LeadFormSettings />);
    fireEvent.click(await screen.findByRole('button', { name: 'settings.lead_form.add' }));
    fireEvent.change(screen.getByLabelText('settings.lead_form.label_en'), { target: { value: 'Any allergies?' } });
    const hints = screen.getAllByLabelText(/settings.lead_form.placeholder English/);
    fireEvent.change(hints[hints.length - 1], { target: { value: 'e.g. nuts' } });
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1));
    const saved = (h.update.mock.calls[0][0] as { lead_form: LeadFormConfig }).lead_form;
    expect(saved.custom[0].placeholder).toEqual({ en: 'e.g. nuts', he: 'e.g. nuts' });
    // Name, email and phone hints left empty are not saved.
    expect(saved.texts).toBeUndefined();
  });
});

describe('tick list, advice and easy "when" answers (owner, 24 Dec 2026)', () => {
  it('"when" fits how the studio works, with easy answers and an optional exact date', () => {
    const config = parseLeadFormConfig({ presets: { start_when: { enabled: true, required: false, exactDate: true } }, custom: [] });
    const classes = formQuestions(config, 'classes');
    expect(classes.map((q) => [q.key, q.type])).toEqual([
      ['start_when', 'select'],
      ['start_when_date', 'date'],
    ]);
    expect(classes[0].label.en).toBe('When would you like to start?');
    expect(classes[0].options.map((o) => o.label.en)).toEqual(['In the next month', 'In the next 3 months', 'Not sure yet']);
    expect(formQuestions(config, 'photography')[0].label.en).toBe('When is it?');
    expect(formQuestions(config, 'general')[0].label.en).toBe('When would you like to book?');
    // The exact date is never required.
    expect(classes[1].required).toBe(false);
  });

  it('counts the questions besides name, email and phone', () => {
    const config = parseLeadFormConfig({
      presets: { child_name: { enabled: true, required: false }, experience: { enabled: false, required: false } },
      custom: [{ id: 'a', type: 'short_text', label: { en: 'A' }, required: false }],
    });
    expect(questionCount(config, 'classes')).toBe(3);
    expect(questionCount({ ...config, builtins: { message: { enabled: false, required: false } } }, 'classes')).toBe(2);
  });

  it('only ticked ready-made questions are in the list; unticking keeps their wording', async () => {
    h.form = { presets: { child_name: { enabled: false, required: false, label: { en: 'Daughter', he: 'הבת' } } }, custom: [] };
    wrap(<LeadFormSettings />);
    const tick = await screen.findByRole('checkbox', { name: 'Daughter' });
    expect(screen.queryAllByLabelText(/Daughter English/)).toHaveLength(0);
    fireEvent.click(tick);
    expect(screen.getAllByLabelText(/Daughter English/)).toHaveLength(1);
    fireEvent.click(tick);
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1));
    const saved = (h.update.mock.calls[0][0] as { lead_form: LeadFormConfig }).lead_form;
    expect(saved.presets.child_name).toEqual({ enabled: false, required: false, label: { en: 'Daughter', he: 'הבת' } });
  });

  it('the editor offers the exact date on the "when" question and saves it', async () => {
    wrap(<LeadFormSettings />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'When would you like to start?' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'settings.lead_form.exact_date' }));
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1));
    const saved = (h.update.mock.calls[0][0] as { lead_form: LeadFormConfig }).lead_form;
    expect(saved.presets.start_when).toEqual({ enabled: true, required: false, exactDate: true });
  });
});
