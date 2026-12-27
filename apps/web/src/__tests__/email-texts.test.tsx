/**
 * The studio's own words in the emails it sends (owner, 16 and 17 Dec 2026): "all emails need to
 * be editable on send", only the message is editable (names, classes, buttons and links stay
 * locked), the studio writes one language and the other is written for it, and a check on save
 * that warns but never blocks unless critical.
 * Run: pnpm -C apps/web test email-texts
 */
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const invoke = vi.hoisted(() => vi.fn());
const from = vi.hoisted(() => vi.fn());
const update = vi.hoisted(() => vi.fn());
const order = vi.hoisted(() => [] as string[]);
const db = vi.hoisted(() => ({ row: {} as Record<string, unknown> }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o && 'count' in o ? `${k}:${o.count}` : k),
    i18n: { language: 'en' },
  }),
}));
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke }, from } }));
vi.mock('@/hooks/useTenant', () => ({
  useTenant: () => ({ id: 't1', name: 'Bella Ballet', subdomain: 'bella' }),
}));
vi.mock('@/features/classes/hooks/useClasses', () => ({
  useClasses: () => ({
    classes: [
      { id: '11111111-1111-4111-8111-111111111111', name: 'Grade 2 ballet', day_of_week: 3, start_time: '17:15:00', end_time: '18:00:00', min_age: 7, max_age: 8, season_id: '33333333-3333-4333-8333-333333333333' },
    ],
    isLoading: false,
  }),
}));
vi.mock('@/hooks/useWorkModes', () => ({
  useWorkModes: () => ({ classes: true, appointments: true, projects: false, families: true }),
}));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));
vi.mock('@/features/crm/hooks/useNamedForms', () => ({
  useNamedForms: () => ({ forms: [], counts: {}, isLoading: false, error: null }),
}));

import {
  checkEmailWords,
  cleanEmailText,
  EMAIL_MESSAGE_MAX,
  enrolReminderEmail,
  formLinkEmail,
  mergeEmailTexts,
  parseEmailTexts,
  standardEmailWords,
  studioLinkEmail,
} from '@shared/index';
import { emailTextsForEditing, emailTextsToSave } from '@/features/email-texts/useEditableEmail';
import { SendLinkDialog } from '@/features/client-actions/SendLinkDialog';
import { ClassRemindersSetting } from '@/features/notifications-admin/components/ClassRemindersSetting';
import { CardLinkButton } from '@/features/finance/components/CardLinkButton';

const URL = 'https://bella.example/classes?class=1';

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

/** tenants: reads return the row; update() records what was written and keeps it. */
function tenantsTable(row: Record<string, unknown>, updateError: unknown = null) {
  db.row = { class_reminders: {}, email_texts: {}, ...row };
  from.mockImplementation(() => {
    const b: Record<string, unknown> = {};
    b.select = () => b;
    b.eq = () => b;
    b.single = () => Promise.resolve({ data: { ...db.row }, error: null });
    b.update = (patch: Record<string, unknown>) => {
      update(patch);
      order.push('update');
      if (!updateError) db.row = { ...db.row, ...patch };
      return { eq: () => Promise.resolve({ error: updateError }) };
    };
    return b;
  });
}

/** translate-email-text answers `translated`; every other function answers ok. */
function functions(translated: string | null = 'מתורגם') {
  invoke.mockImplementation((name: string, opts: { body: Record<string, unknown> }) => {
    if (name === 'translate-email-text') {
      order.push(`translate:${String(opts.body.from)}`);
      return Promise.resolve(translated === null ? { data: null, error: new Error('down') } : { data: { text: translated }, error: null });
    }
    order.push(name === 'send-lead-form-link' ? 'send' : name);
    return Promise.resolve({ data: { ok: true, emailSent: true }, error: null });
  });
}

const sends = () => invoke.mock.calls.filter((c) => c[0] === 'send-lead-form-link');
const preview = () => screen.getByTitle('client_actions.link.preview_frame').getAttribute('srcdoc') ?? '';
const box = () => screen.getByLabelText('email_texts.label_message') as HTMLTextAreaElement;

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
  from.mockReset();
  update.mockReset();
  order.length = 0;
  functions();
});

describe('the emails with the studio’s own words (locked parts stay)', () => {
  it('without own words every email is exactly as before', () => {
    const base = { studio: 'Bella', recipientName: 'Dana', url: URL, kind: 'class_link' as const, lang: 'en' as const, classNames: ['Kita 1-2'] };
    expect(studioLinkEmail({ ...base, words: { message: { en: '', he: '' }, signoff: { en: '', he: '' } } })).toEqual(studioLinkEmail(base));
    expect(studioLinkEmail(base).html).toContain('We picked for you: Kita 1-2.');
    const enrol = enrolReminderEmail({ studio: 'Bella', url: URL });
    expect(enrol.text).toContain('A friendly reminder to enrol at Bella. It only takes a few minutes.');
    const form = formLinkEmail({ studio: 'Bella', formUrl: URL, lang: 'en' });
    expect(form.text).toBe(`Hello,\n\nBella sent you their enquiry form. Fill it in and they will get back to you.\n\n${URL}\n\nYou can also reply to this email.\n`);
  });

  it('class list: own message and sign-off; greeting, classes, button and link stay', () => {
    const e = studioLinkEmail({
      studio: 'Bella', recipientName: 'Dana', url: URL, kind: 'class_link', lang: 'en', classNames: ['Kita 1-2', 'Kita 3-5'],
      words: { message: { en: 'Lovely to hear from you!\n\nHave a look.', he: 'כיף לשמוע!' }, signoff: { en: 'See you in the studio!', he: 'נתראה בסטודיו!' } },
    });
    expect(e.html).toContain('<p>Lovely to hear from you!</p><p>Have a look.</p>');
    expect(e.html).toContain('<b>Classes: Kita 1-2, Kita 3-5</b>');
    expect(e.html).toContain('<b>החוגים: Kita 1-2, Kita 3-5</b>');
    expect(e.html).not.toContain('We picked for you');
    for (const kept of ['Hello Dana,', 'שלום Dana,', 'See the classes', 'לצפייה בחוגים', URL]) expect(e.html).toContain(kept);
    // Sign-off goes under the button and link.
    expect(e.html.indexOf(URL)).toBeLessThan(e.html.indexOf('See you in the studio!'));
    expect(e.text).toContain('See you in the studio!');
  });

  it('enrol reminder and form link take the words too; booking link ignores the classes line', () => {
    const enrol = enrolReminderEmail({
      studio: 'Bella', recipientName: 'Dana', url: URL, classNames: ['Grade 2 ballet'], stopUrl: 'https://bella.example/stop',
      words: { message: { en: 'Places are filling up!', he: 'נשארו מעט מקומות!' }, signoff: { en: 'Love, Bella', he: '' } },
    });
    for (const kept of ['Hello Dana,', 'Class: Grade 2 ballet', 'Places are filling up!', 'Love, Bella', 'https://bella.example/stop']) {
      expect(enrol.text).toContain(kept);
    }
    expect(enrol.text).not.toContain('A friendly reminder');
    const form = formLinkEmail({ studio: 'Bella', formUrl: URL, lang: 'he', words: { message: { en: 'x', he: 'מלאו בבקשה' } } });
    expect(form.html).toContain('מלאו בבקשה');
    expect(form.html).toContain('פתיחת הטופס');
    const booking = studioLinkEmail({ studio: 'Bella', url: URL, kind: 'booking_link', lang: 'en', words: { message: { en: 'Pick a slot', he: '' } } });
    expect(booking.html).toContain('Pick a slot');
    expect(booking.html).not.toContain('<b>');
  });

  it('typed text is plain text: HTML is shown, never run', () => {
    const e = enrolReminderEmail({ studio: 'Bella', url: URL, words: { message: { en: '<script>x</script>', he: '' } } });
    expect(e.html).not.toContain('<script>');
    expect(e.html).toContain('&lt;script&gt;');
  });
});

describe('saved words', () => {
  it('parse, clean and merge tenants.email_texts', () => {
    const saved = { class_link: { message: { en: ' Hi ', he: 'שלום' }, signoff: { en: 'Bye' } }, enrol_reminder: { message: { en: 'E' } } };
    expect(parseEmailTexts(saved, 'class_link')).toEqual({ message: { en: 'Hi', he: 'שלום' }, signoff: { en: 'Bye', he: '' } });
    expect(parseEmailTexts(null, 'form_link')).toEqual({ message: { en: '', he: '' }, signoff: { en: '', he: '' } });
    expect(parseEmailTexts({ class_link: ['x'] }, 'class_link').message).toEqual({ en: '', he: '' });
    const merged = mergeEmailTexts(saved, 'form_link', { message: { en: 'F', he: '' }, signoff: { en: '', he: '' } });
    expect(merged.enrol_reminder).toEqual(saved.enrol_reminder);
    expect(cleanEmailText('  Hi\r\nthere\u0007\n\n\n\nBye  ')).toBe('Hi\nthere\n\nBye');
    expect(cleanEmailText('x'.repeat(EMAIL_MESSAGE_MAX + 5))).toHaveLength(EMAIL_MESSAGE_MAX);
  });

  it('boxes start with saved words or ours; ours left as they are save as empty; an emptied message keeps the last words', () => {
    const standard = standardEmailWords('class_link', 'Bella');
    const saved = { message: { en: 'Mine', he: '' }, signoff: { en: '', he: '' } };
    expect(emailTextsForEditing(saved, standard).message).toEqual({ en: 'Mine', he: standard.message.he });
    const shown = { message: { en: '  ', he: `${standard.message.he} ` }, signoff: { en: 'Bye', he: 'ביי' } };
    expect(emailTextsToSave(shown, saved, standard)).toEqual({ message: { en: 'Mine', he: '' }, signoff: { en: 'Bye', he: 'ביי' } });
  });
});

describe('check on save (warns, only an empty message is critical)', () => {
  it('flags what the email already fills in, and the wrong language', () => {
    expect(checkEmailWords('', 'en')).toEqual(['empty']);
    expect(checkEmailWords('', 'en', 'signoff')).toEqual([]);
    expect(checkEmailWords('Fine words.', 'en')).toEqual([]);
    expect(checkEmailWords('See www.bella.com', 'en')).toContain('link');
    expect(checkEmailWords('Write to me@bella.example', 'en')).toContain('email');
    expect(checkEmailWords('Call 054-123-4567', 'en')).toContain('phone');
    expect(checkEmailWords('Only ₪250 a term', 'en')).toContain('price');
    expect(checkEmailWords('Starts on 6.1 at 17:15', 'en')).toContain('date');
    expect(checkEmailWords('Hello Dana, welcome', 'en')).toContain('greeting');
    expect(checkEmailWords('שלום, ברוכים הבאים', 'he')).toContain('greeting');
    expect(checkEmailWords('Dear {name}', 'en')).toContain('placeholder');
    expect(checkEmailWords('ברוכים הבאים לסטודיו', 'en')).toContain('wrong_language');
    expect(checkEmailWords('Welcome to our lovely studio', 'he')).toContain('wrong_language');
    expect(checkEmailWords('x '.repeat(400), 'en')).toContain('long');
  });
});

describe('Send a form or link: Edit email text', () => {
  const recipients = [{ personId: 'p1', name: 'Dana Thornby', email: 'dana@example.test' }];

  it('class list: types in English, the Hebrew is written for her, saved, then sent', async () => {
    tenantsTable({ class_reminders: { enrol: true }, email_texts: { enrol_reminder: { message: { en: 'Enrol words', he: '' } } } });
    wrap(<SendLinkDialog recipients={recipients} onClose={() => {}} initialChoice="class_link" />);
    fireEvent.click(screen.getByRole('button', { name: 'email_texts.edit' }));
    await waitFor(() => expect(box().value).toBe(standardEmailWords('class_link', 'Bella Ballet').message.en));
    expect(screen.getByText('email_texts.hint_class_link')).toBeTruthy();

    fireEvent.change(box(), { target: { value: 'Our new term starts soon!' } });
    expect(preview()).toContain('Our new term starts soon!');
    fireEvent.blur(box());
    await waitFor(() => expect(screen.getByText('מתורגם')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'client_actions.link.send:1' }));
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(order).toEqual(['translate:en', 'update', 'send']);
    expect(update).toHaveBeenCalledWith({
      email_texts: {
        enrol_reminder: { message: { en: 'Enrol words', he: '' } },
        class_link: { message: { en: 'Our new term starts soon!', he: 'מתורגם' }, signoff: { en: '', he: '' } },
      },
    });
  });

  it('Send writes the other language if she did not leave the box first', async () => {
    tenantsTable({});
    wrap(<SendLinkDialog recipients={recipients} onClose={() => {}} initialChoice="booking_link" />);
    fireEvent.click(screen.getByRole('button', { name: 'email_texts.edit' }));
    fireEvent.change(await screen.findByLabelText('email_texts.label_signoff'), { target: { value: 'See you soon!' } });
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.link.send:1' }));
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(order).toEqual(['translate:en', 'update', 'send']);
    expect(update.mock.calls[0][0].email_texts.booking_link).toEqual({ message: { en: '', he: '' }, signoff: { en: 'See you soon!', he: 'מתורגם' } });
  });

  it('she can change the Hebrew herself; it is then kept as she wrote it', async () => {
    tenantsTable({});
    wrap(<SendLinkDialog recipients={recipients} onClose={() => {}} initialChoice="form:" />);
    fireEvent.click(screen.getByRole('button', { name: 'email_texts.edit' }));
    fireEvent.change(await screen.findByLabelText('email_texts.label_message'), { target: { value: 'Please fill it in.' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'email_texts.change_other' })[0]);
    const boxes = screen.getAllByLabelText('email_texts.label_message') as HTMLTextAreaElement[];
    fireEvent.change(boxes[1], { target: { value: 'מלאו בבקשה.' } });
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.link.send:1' }));
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(order).toEqual(['update', 'send']);
    expect(update.mock.calls[0][0].email_texts.form_link.message).toEqual({ en: 'Please fill it in.', he: 'מלאו בבקשה.' });
  });

  it('if the other language cannot be written, it says so and still sends', async () => {
    functions(null);
    tenantsTable({});
    wrap(<SendLinkDialog recipients={recipients} onClose={() => {}} initialChoice="class_link" />);
    fireEvent.click(screen.getByRole('button', { name: 'email_texts.edit' }));
    fireEvent.change(await screen.findByLabelText('email_texts.label_message'), { target: { value: 'New words' } });
    fireEvent.blur(box());
    expect(await screen.findByText('email_texts.write_failed')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.link.send:1' }));
    await waitFor(() => expect(sends()).toHaveLength(1));
  });

  it('notes after leaving the box never block, and an emptied message keeps the last words', async () => {
    tenantsTable({ email_texts: { class_link: { message: { en: 'Saved words.', he: 'מילים' } } } });
    wrap(<SendLinkDialog recipients={recipients} onClose={() => {}} initialChoice="class_link" />);
    await waitFor(() => expect(preview()).toContain('Saved words.'));
    fireEvent.click(screen.getByRole('button', { name: 'email_texts.edit' }));
    await waitFor(() => expect(box().value).toBe('Saved words.'));
    fireEvent.change(box(), { target: { value: '' } });
    fireEvent.blur(box());
    expect(await screen.findByText('email_texts.warn.empty')).toBeTruthy();
    expect(preview()).toContain('Saved words.');
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.link.send:1' }));
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(update).not.toHaveBeenCalled();
  });

  it('not edited: our usual email, nothing saved, it just sends', async () => {
    tenantsTable({});
    wrap(<SendLinkDialog recipients={recipients} onClose={() => {}} initialChoice="class_link" />);
    await waitFor(() => expect(preview()).toContain('Thank you for contacting Bella Ballet.'));
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.link.send:1' }));
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(update).not.toHaveBeenCalled();
  });

  it('Use our standard text puts our words back', async () => {
    tenantsTable({ email_texts: { enrol_reminder: { message: { en: 'Saved words.', he: 'מילים' } } } });
    wrap(<SendLinkDialog recipients={recipients} onClose={() => {}} initialChoice="enrol_reminder" />);
    fireEvent.click(screen.getByRole('button', { name: 'email_texts.edit' }));
    await waitFor(() => expect(box().value).toBe('Saved words.'));
    fireEvent.click(screen.getByRole('button', { name: 'email_texts.use_standard' }));
    expect(box().value).toBe(standardEmailWords('enrol_reminder', 'Bella Ballet').message.en);
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.link.send:1' }));
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(update.mock.calls[0][0].email_texts.enrol_reminder).toEqual({ message: { en: '', he: '' }, signoff: { en: '', he: '' } });
  });

  it('if her words could not be saved, it says so and does not send the old words', async () => {
    tenantsTable({}, { message: 'denied' });
    wrap(<SendLinkDialog recipients={recipients} onClose={() => {}} initialChoice="enrol_reminder" />);
    fireEvent.click(screen.getByRole('button', { name: 'email_texts.edit' }));
    fireEvent.change(await screen.findByLabelText('email_texts.label_message'), { target: { value: 'New words' } });
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.link.send:1' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('email_texts.save_error');
    expect(sends()).toHaveLength(0);
  });
});

describe('Automatic emails: Reminders to enrol, Edit email text', () => {
  it('edits the same saved words with Save and keeps the other settings', async () => {
    tenantsTable({ class_reminders: { enrol: true, morning: true, trial: { days: ['2027-01-06'] } } });
    wrap(<ClassRemindersSetting />);
    // The morning reminder has its own Edit words above (owner, 23 Dec 2026); the enrol reminder's is the last.
    fireEvent.click((await screen.findAllByRole('button', { name: 'email_texts.edit' })).at(-1)!);
    fireEvent.change(await screen.findByLabelText('email_texts.label_message'), { target: { value: 'We miss you!' } });
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    const reminders = update.mock.calls[0][0].class_reminders;
    expect(reminders.trial).toEqual({ days: ['2027-01-06'] });
    expect(reminders.morning).toBe(true);
    expect(update.mock.calls[1][0].email_texts.enrol_reminder.message).toEqual({ en: 'We miss you!', he: 'מתורגם' });
  });
});

describe('Other send windows: the same Edit email text', () => {
  it('card link: her words are saved (card_link), then the link is sent', async () => {
    tenantsTable({});
    wrap(<CardLinkButton engagementId="e1" paymentProvider="grow" />);
    fireEvent.click(screen.getByRole('button', { name: 'email_texts.edit' }));
    expect(screen.getByText('email_texts.hint_card_link')).toBeTruthy();
    fireEvent.change(await screen.findByLabelText('email_texts.label_message'), { target: { value: 'Thanks for staying with us!' } });
    fireEvent.click(screen.getByRole('button', { name: 'finance.card_link.send' }));
    await waitFor(() => expect(order).toContain('send-card-link'));
    expect(order).toEqual(['translate:en', 'update', 'send-card-link']);
    expect(update.mock.calls[0][0].email_texts.card_link.message).toEqual({ en: 'Thanks for staying with us!', he: 'מתורגם' });
  });
});
