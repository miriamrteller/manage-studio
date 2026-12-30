/**
 * Actions start from the client (owner, 2 Dec 2026): email, special price and links are run on
 * the clients (or leads) the admin ticked, or one client from their page; nobody types an email.
 * Run: pnpm -C apps/web test client-actions
 */
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const invoke = vi.hoisted(() => vi.fn());
const rpc = vi.hoisted(() => vi.fn());
const upsert = vi.hoisted(() => vi.fn());
const from = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o && 'count' in o ? `${k}:${o.count}` : k),
    i18n: { language: 'en' },
  }),
}));
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke }, rpc, from } }));
vi.mock('@/hooks/useTenant', () => ({
  useTenant: () => ({ id: 't1', name: 'Bella Ballet', currency: 'ILS', subdomain: 'bella' }),
}));
vi.mock('@/features/classes/hooks/useClasses', () => ({
  useClasses: () => ({
    classes: [
      { id: '11111111-1111-4111-8111-111111111111', name: 'Grade 2 ballet', day_of_week: 3, start_time: '17:15:00', end_time: '18:00:00', min_age: 7, max_age: 8, season_id: '33333333-3333-4333-8333-333333333333' },
      { id: '22222222-2222-4222-8222-222222222222', name: 'Women', day_of_week: 3, start_time: '20:00:00', end_time: '21:00:00', min_age: 18, max_age: null },
    ],
    isLoading: false,
  }),
}));
vi.mock('@/hooks/useWorkModes', () => ({
  useWorkModes: () => ({ classes: true, appointments: false, projects: false, families: true }),
}));
vi.mock('@/features/crm/hooks/useNamedForms', () => ({
  useNamedForms: () => ({
    forms: [
      { id: 'f1', slug: 'trial', name: 'Free trial', active: true, ends_on: null },
      { id: 'f2', slug: 'old', name: 'Old form', active: true, ends_on: '2020-01-01' },
    ],
    counts: {},
    isLoading: false,
    error: null,
  }),
}));

import { EmailClientsDialog } from '@/features/client-actions/EmailClientsDialog';
import { ClientDiscountDialog } from '@/features/client-actions/ClientDiscountDialog';
import { SendLinkDialog, linkChoices } from '@/features/client-actions/SendLinkDialog';
import { uniqueEmails } from '@/features/client-actions/clientActionsService';
import { suggestClasses, commonSuggestions, idsInAnswers } from '@/features/client-actions/classSuggestions';
import { classLinkUrl, enrolLinkUrl, enrolReminderEmail, studioLinkEmail } from '@shared/index';
import { ClientActions } from '@/features/client-actions/ClientActions';
import { ClientDiscountsSection } from '@/features/settings/components/ClientDiscountsAndCoupons';

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

/** A query builder that resolves to `rows` however it is chained. */
function builder(rows: unknown[]) {
  const result = Promise.resolve({ data: rows, count: rows.length, error: null });
  const b: Record<string, unknown> = {};
  for (const name of ['select', 'eq', 'not', 'in', 'or', 'order', 'range', 'delete']) b[name] = () => b;
  b.upsert = upsert;
  b.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => result.then(ok, bad);
  return b;
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

beforeEach(() => {
  invoke.mockReset();
  rpc.mockReset();
  upsert.mockReset();
  from.mockReset();
});

describe('Email the ticked clients', () => {
  it('shows who it goes to, then sends to the ticked people (not a typed list)', async () => {
    rpc.mockResolvedValue({
      data: [{ recipient_email: 'mum@example.test', recipient_name: 'Mum', person_id: 'p-mum', account_member_id: null, account_name: null, class_names: null }],
      error: null,
    });
    invoke.mockResolvedValue({ data: { sent: 1, failed: 0, total: 1 }, error: null });
    wrap(<EmailClientsDialog target={{ kind: 'people', personIds: ['child-1', 'child-2'] }} onClose={() => {}} />);

    await waitFor(() => expect(screen.getByTestId('email-recipients').textContent).toContain('mum@example.test'));
    expect(rpc).toHaveBeenCalledWith('preview_people_blast_recipients', { p_person_ids: ['child-1', 'child-2'] });

    fireEvent.change(screen.getByLabelText('pages.notifications.subject_label'), { target: { value: 'No class Wednesday' } });
    const body = screen.getByLabelText('pages.notifications.body_label') as HTMLTextAreaElement;
    fireEvent.change(body, { target: { value: body.value.replace('\n\n\n\n', '\n\nThere is no class this Wednesday.\n\n') } });
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.email.send:1' }));

    await waitFor(() => expect(invoke).toHaveBeenCalledOnce());
    const [fn, { body: sent }] = invoke.mock.calls[0];
    expect(fn).toBe('send-notification');
    expect(sent).toMatchObject({ mode: 'admin_blast', tenantId: 't1', scope: 'people', personIds: ['child-1', 'child-2'], subject: 'No class Wednesday', purpose: 'service' });
  });

  it('for leads, only open leads that were ticked are sent to', async () => {
    rpc.mockResolvedValue({
      data: [
        { recipient_email: 'a@example.test', recipient_name: 'A', person_id: null },
        { recipient_email: 'b@example.test', recipient_name: 'B (not ticked)', person_id: null },
      ],
      error: null,
    });
    wrap(<EmailClientsDialog target={{ kind: 'leads', emails: ['A@example.test', 'gone@example.test'] }} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByTestId('email-recipients').textContent).toContain('a@example.test'));
    expect(screen.getByTestId('email-recipients').textContent).not.toContain('b@example.test');
    expect(screen.getByText('client_actions.email.leads_left_out:1')).toBeTruthy();
  });

  it('an advertisement to leads lists and sends only to those who agreed to news', async () => {
    rpc.mockResolvedValue({
      data: [
        { recipient_email: 'yes@example.test', recipient_name: 'Yes', person_id: null },
        { recipient_email: 'no@example.test', recipient_name: 'No', person_id: null },
      ],
      error: null,
    });
    from.mockImplementation(() => builder([{ email: 'Yes@example.test' }]));
    invoke.mockResolvedValue({ data: { sent: 1, failed: 0, total: 1 }, error: null });
    wrap(<EmailClientsDialog target={{ kind: 'leads', emails: ['yes@example.test', 'no@example.test'] }} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByTestId('email-recipients').textContent).toContain('no@example.test'));
    fireEvent.click(screen.getByRole('radio', { name: 'client_actions.email.purpose_marketing' }));
    await waitFor(() => expect(screen.getByText('client_actions.email.leads_left_out_news:1')).toBeTruthy());
    expect(screen.getByTestId('email-recipients').textContent).not.toContain('no@example.test');

    fireEvent.change(screen.getByLabelText('pages.notifications.subject_label'), { target: { value: 'January offer' } });
    const body = screen.getByLabelText('pages.notifications.body_label') as HTMLTextAreaElement;
    fireEvent.change(body, { target: { value: `${body.value} An offer.` } });
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.email.send:1' }));
    await waitFor(() => expect(invoke).toHaveBeenCalledOnce());
    expect(invoke.mock.calls[0][1].body).toMatchObject({ scope: 'leads', purpose: 'marketing', selectedRecipientEmails: ['yes@example.test'] });
  });

  it('when none of the leads agreed, it says so and cannot be sent', async () => {
    rpc.mockResolvedValue({ data: [{ recipient_email: 'no@example.test', recipient_name: 'No', person_id: null }], error: null });
    from.mockImplementation(() => builder([]));
    wrap(<EmailClientsDialog target={{ kind: 'leads', emails: ['no@example.test'] }} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('radio', { name: 'client_actions.email.purpose_marketing' }));
    expect(await screen.findByText('client_actions.email.nobody_agreed')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'client_actions.email.send:0' })).toBeDisabled();
  });
});

describe('Special price from the client', () => {
  it('saves one discount per family email, lower-cased, and lists who has no email', async () => {
    from.mockImplementation(() => builder([]));
    upsert.mockResolvedValue({ error: null });
    wrap(
      <ClientDiscountDialog
        clients={[
          { personId: 'p1', name: 'Noa', email: 'Parent@Example.test' },
          { personId: 'p2', name: 'Orla', email: 'parent@example.test' },
          { personId: 'p3', name: 'Wenna', email: null },
        ]}
        onClose={() => {}}
      />,
    );
    expect(screen.getByRole('status').textContent).toBe('client_actions.discount.no_email');
    fireEvent.change(screen.getByLabelText('settings.class_discounts.value'), { target: { value: '15' } });
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.discount.save' }));
    await waitFor(() => expect(upsert).toHaveBeenCalledOnce());
    expect(upsert).toHaveBeenCalledWith(
      [{ tenant_id: 't1', email: 'parent@example.test', unit: 'percent', value: 15, note: null }],
      { onConflict: 'tenant_id,email' },
    );
  });
});

describe('Send a form or link to the ticked people', () => {
  it('offers the class list and open forms only', () => {
    const choices = linkChoices(
      { classes: true, appointments: false },
      [
        { slug: 'trial', name: 'Free trial', active: true, ends_on: '2026-12-31' },
        { slug: 'closed', name: 'Closed', active: true, ends_on: '2026-11-01' },
        { slug: 'off', name: 'Off', active: false, ends_on: null },
      ],
      '2026-12-02',
    ).map((c) => c.value);
    expect(choices).toEqual(['class_link', 'enrol_reminder', 'form:trial', 'form:']);
  });

  it('emails each person the chosen form, greeted by first name', async () => {
    invoke.mockResolvedValue({ data: { ok: true }, error: null });
    const onSent = vi.fn();
    wrap(
      <SendLinkDialog
        recipients={[
          { personId: null, name: 'Dana Thornby', email: 'dana@example.test' },
          { personId: null, name: 'Nesy Pemberly', email: 'nesy@example.test' },
        ]}
        onClose={() => {}}
        onSent={onSent}
      />,
    );
    fireEvent.change(screen.getByLabelText('client_actions.link.what'), { target: { value: 'form:trial' } });
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.link.send:2' }));
    await waitFor(() => expect(onSent).toHaveBeenCalledWith(['dana@example.test', 'nesy@example.test']));
    expect(invoke).toHaveBeenCalledWith('send-lead-form-link', {
      body: { kind: 'form', email: 'dana@example.test', name: 'Dana', lang: 'en', formSlug: 'trial' },
    });
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('one email per address', () => {
    expect(uniqueEmails([{ email: 'A@x.test' }, { email: 'a@x.test ' }, { email: null }, { email: 'b@x.test' }])).toEqual([
      'A@x.test',
      'b@x.test',
    ]);
  });
});

describe('Class link: choose one or more classes and see the email first', () => {
  const G2 = '11111111-1111-4111-8111-111111111111';
  const WOMEN = '22222222-2222-4222-8222-222222222222';

  it('ticks the classes that fit: the one asked about, one named, ages that fit', () => {
    const classes = [
      { id: G2, name: 'Grade 2 ballet', min_age: 7, max_age: 8 },
      { id: WOMEN, name: 'Women', min_age: 18, max_age: null },
    ];
    const today = new Date(2026, 11, 2);
    expect(suggestClasses(classes, { birthDates: ['2019-03-01'] }, today)).toEqual([G2]);
    expect(suggestClasses(classes, { texts: ['Grade 2 ballet for my daughter, and women for me'] }, today)).toEqual([G2, WOMEN]);
    expect(suggestClasses(classes, { offeringIds: [WOMEN] }, today)).toEqual([WOMEN]);
    expect(idsInAnswers({ class: { value: WOMEN }, grade: { value: 'Bet' } })).toEqual([WOMEN]);
    expect(commonSuggestions([[G2, WOMEN], [WOMEN]])).toEqual([WOMEN]);
  });

  it('the link shows just the chosen classes, and the email names them', () => {
    expect(classLinkUrl('https://bella.example', [G2, WOMEN])).toBe(`https://bella.example/classes?class=${G2},${WOMEN}`);
    expect(classLinkUrl('https://bella.example', [])).toBe('https://bella.example/classes');
    const email = studioLinkEmail({ studio: 'Bella', url: 'https://bella.example/classes?class=x', kind: 'class_link', lang: 'en', classNames: ['Grade 2 ballet', 'Women'] });
    expect(email.text).toContain('We picked for you: Grade 2 ballet, Women.');
    expect(email.text).toContain('בחרנו בשבילכם: Grade 2 ballet, Women.');
  });

  it('the lead\'s class is ticked, the email is shown, and the chosen classes are sent', async () => {
    invoke.mockResolvedValue({ data: { ok: true }, error: null });
    wrap(
      <SendLinkDialog
        recipients={[{ personId: null, name: 'Dana Thornby', email: 'dana@example.test', classHints: { offeringIds: [G2] } }]}
        initialChoice="class_link"
        onClose={() => {}}
      />,
    );
    const g2 = screen.getByRole('checkbox', { name: /Grade 2 ballet/ }) as HTMLInputElement;
    const women = screen.getByRole('checkbox', { name: /Women/ }) as HTMLInputElement;
    expect(g2.checked).toBe(true);
    expect(women.checked).toBe(false);
    fireEvent.click(women);
    expect(screen.getByTitle('client_actions.link.preview_frame').getAttribute('srcdoc')).toContain('Grade 2 ballet, Women');
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.link.send:1' }));
    await waitFor(() => expect(invoke).toHaveBeenCalledOnce());
    expect(invoke).toHaveBeenCalledWith('send-lead-form-link', {
      body: { kind: 'class_link', email: 'dana@example.test', name: 'Dana', lang: 'en', offeringIds: [G2, WOMEN] },
    });
  });
});

describe('Enrol reminder: a ready email with the enrol link, one press from the clients', () => {
  const G2 = '11111111-1111-4111-8111-111111111111';
  const WOMEN = '22222222-2222-4222-8222-222222222222';
  const TERM = '33333333-3333-4333-8333-333333333333';

  it('one class opens enrolment with it picked; several show just those; none opens the enrol page', () => {
    const origin = 'https://bella.example';
    expect(enrolLinkUrl(origin, [{ id: G2, season_id: TERM }])).toBe(`${origin}/enrol?class=${G2}&term=${TERM}`);
    expect(enrolLinkUrl(origin, [{ id: G2, season_id: TERM }, { id: WOMEN, season_id: TERM }])).toBe(
      `${origin}/classes?class=${G2},${WOMEN}`,
    );
    expect(enrolLinkUrl(origin, [{ id: WOMEN, season_id: null }])).toBe(`${origin}/classes?class=${WOMEN}`);
    expect(enrolLinkUrl(origin, [])).toBe(`${origin}/enrol`);
  });

  it('the email is English then Hebrew, names the class and carries the link', () => {
    const url = `https://bella.example/enrol?class=${G2}&term=${TERM}`;
    const email = enrolReminderEmail({ studio: 'Bella', recipientName: 'Dana', url, classNames: ['Grade 2 ballet'] });
    expect(email.subject).toBe('Bella: reminder to enrol | תזכורת להרשמה לBella');
    expect(email.text.indexOf('Hello Dana,')).toBeLessThan(email.text.indexOf('שלום Dana,'));
    expect(email.text).toContain('Class: Grade 2 ballet');
    expect(email.text).toContain('החוג: Grade 2 ballet');
    expect(email.text).toContain(url);
    expect(email.html).toContain('Enrol now');
    expect(email.html).toContain('lang=he');
    const plain = enrolReminderEmail({ studio: 'Bella', url: 'https://bella.example/enrol' });
    expect(plain.text).not.toContain('Class:');
  });

  it('Send enrol reminder opens on the reminder, with the family\'s class ticked, and sends it', async () => {
    invoke.mockResolvedValue({ data: { ok: true }, error: null });
    wrap(
      <ClientActions
        clients={[{ personId: 'p1', name: 'Noa Thornby', email: 'dana@example.test', greetName: 'Dana Thornby', classHints: { offeringIds: [G2] } }]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.link.enrol_reminder_button' }));
    expect((screen.getByLabelText('client_actions.link.what') as HTMLSelectElement).value).toBe('enrol_reminder');
    expect((screen.getByRole('checkbox', { name: /Grade 2 ballet/ }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByTitle('client_actions.link.preview_frame').getAttribute('srcdoc')).toContain(
      `/enrol?class=${G2}&amp;term=${TERM}`,
    );
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.link.send:1' }));
    await waitFor(() => expect(invoke).toHaveBeenCalledOnce());
    expect(invoke).toHaveBeenCalledWith('send-lead-form-link', {
      body: { kind: 'enrol_reminder', email: 'dana@example.test', name: 'Dana', lang: 'en', offeringIds: [G2] },
    });
  });
});

describe('Settings: Discounts for particular clients', () => {
  it('lists clients by name, linked to their page, with no email box (owner removed it)', async () => {
    from.mockImplementation((table: string) =>
      table === 'class_discount_clients'
        ? builder([{ id: 'd1', email: 'parent@example.test', unit: 'percent', value: 10, note: null }])
        : builder([{ id: 'p-mum', name: 'Mum Thornby', email: 'Parent@Example.test' }]),
    );
    wrap(<ClientDiscountsSection />);
    await waitFor(() => expect(screen.getByRole('link', { name: 'Mum Thornby' }).getAttribute('href')).toContain('p-mum'));
    expect(screen.getByText('client_actions.discount.settings_how')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'settings.class_discounts.clients_add' })).toBeNull();
    expect(screen.queryByLabelText('settings.class_discounts.clients_email')).toBeNull();
  });
});
