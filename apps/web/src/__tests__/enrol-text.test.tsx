/**
 * The studio's own words for the enrol reminder (owner, 16 Dec 2026): one saved wording in EN and HE,
 * used by every enrol reminder (sent by hand and automatic). Greeting, class line, Enrol now button,
 * link and stop line stay automatic around it.
 * Run: pnpm -C apps/web test enrol-text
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
  useWorkModes: () => ({ classes: true, appointments: false, projects: false, families: true }),
}));
vi.mock('@/features/crm/hooks/useNamedForms', () => ({
  useNamedForms: () => ({ forms: [], counts: {}, isLoading: false, error: null }),
}));

import {
  cleanEnrolText,
  enrolReminderEmail,
  enrolStandardText,
  ENROL_TEXT_MAX,
  parseEnrolText,
} from '@shared/index';
import { enrolTextForEditing, enrolTextToSave } from '@/features/enrol-text/enrolTextService';
import { SendLinkDialog } from '@/features/client-actions/SendLinkDialog';
import { ClassRemindersSetting } from '@/features/notifications-admin/components/ClassRemindersSetting';

const URL = 'https://bella.example/enrol';

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

/** tenants: reads return `saved` as class_reminders; update() records what was written. */
function tenantsTable(saved: unknown, updateError: unknown = null) {
  from.mockImplementation(() => {
    const b: Record<string, unknown> = {};
    b.select = () => b;
    b.eq = () => b;
    b.single = () => Promise.resolve({ data: { class_reminders: saved }, error: null });
    b.update = (row: unknown) => {
      update(row);
      order.push('update');
      return { eq: () => Promise.resolve({ error: updateError }) };
    };
    return b;
  });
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
  from.mockReset();
  update.mockReset();
  order.length = 0;
  invoke.mockImplementation(() => {
    order.push('send');
    return Promise.resolve({ data: { ok: true }, error: null });
  });
});

describe('the email with the studio\'s own words', () => {
  it('without own words: our standard paragraph, exactly as before', () => {
    const email = enrolReminderEmail({ studio: 'Bella', recipientName: 'Dana', url: URL });
    expect(email.text).toContain('A friendly reminder to enrol at Bella. It only takes a few minutes.');
    expect(email.text).toContain('רצינו להזכיר לכם להירשם לBella. ההרשמה לוקחת רק כמה דקות.');
    const blank = enrolReminderEmail({ studio: 'Bella', recipientName: 'Dana', url: URL, text: { en: '  ', he: '' } });
    expect(blank.html).toBe(email.html);
  });

  it('own words replace only the paragraph; name, class, button, link and stop line stay', () => {
    const email = enrolReminderEmail({
      studio: 'Bella',
      recipientName: 'Dana',
      url: URL,
      classNames: ['Grade 2 ballet'],
      stopUrl: 'https://bella.example/stop',
      text: { en: 'Places are filling up!\nBook this week.\n\nSee you soon.', he: 'נשארו מעט מקומות!' },
    });
    expect(email.text).not.toContain('A friendly reminder');
    expect(email.text).not.toContain('רצינו להזכיר');
    for (const kept of ['Hello Dana,', 'שלום Dana,', 'Class: Grade 2 ballet', 'החוג: Grade 2 ballet', URL, 'https://bella.example/stop']) {
      expect(email.text).toContain(kept);
    }
    expect(email.html).toContain('Enrol now');
    expect(email.html).toContain('להרשמה');
    expect(email.html).toContain('<p>Places are filling up!<br>Book this week.</p><p>See you soon.</p>');
    expect(email.html).toContain('<p>נשארו מעט מקומות!</p>');
    expect(email.html.indexOf('Hello Dana,')).toBeLessThan(email.html.indexOf('Places are filling up!'));
    expect(email.html.indexOf('Places are filling up!')).toBeLessThan(email.html.indexOf('Class: Grade 2 ballet'));
  });

  it('one language left empty uses our standard words for that language', () => {
    const email = enrolReminderEmail({ studio: 'Bella', url: URL, text: { en: 'Our own words.', he: '' } });
    expect(email.text).toContain('Our own words.');
    expect(email.text).toContain('רצינו להזכיר לכם להירשם לBella');
  });

  it('typed text is plain text: HTML is shown, never run', () => {
    const email = enrolReminderEmail({ studio: 'Bella', url: URL, text: { en: '<a href="https://evil.example">Click</a> & <script>x</script>' } });
    expect(email.html).not.toContain('<script>');
    expect(email.html).not.toContain('<a href="https://evil.example">');
    expect(email.html).toContain('&lt;script&gt;');
  });

  it('cleans what is saved: control characters out, line ends made plain, capped', () => {
    expect(cleanEnrolText('  Hi\r\nthere\u0007\n\n\n\nBye  ')).toBe('Hi\nthere\n\nBye');
    expect(cleanEnrolText('x'.repeat(ENROL_TEXT_MAX + 50))).toHaveLength(ENROL_TEXT_MAX);
    expect(cleanEnrolText(42)).toBe('');
  });

  it('reads the saved words from class_reminders.enrol_text', () => {
    expect(parseEnrolText({ enrol: true, enrol_text: { en: ' Hi ', he: 'שלום' } })).toEqual({ en: 'Hi', he: 'שלום' });
    expect(parseEnrolText({ enrol: true })).toEqual({ en: '', he: '' });
    expect(parseEnrolText(null)).toEqual({ en: '', he: '' });
    expect(parseEnrolText({ enrol_text: ['x'] })).toEqual({ en: '', he: '' });
  });

  it('boxes start with saved words or ours; our words left as they are save as empty', () => {
    const standard = enrolStandardText('Bella');
    expect(enrolTextForEditing({ en: '', he: '' }, 'Bella')).toEqual(standard);
    expect(enrolTextForEditing({ en: 'Mine', he: '' }, 'Bella')).toEqual({ en: 'Mine', he: standard.he });
    expect(enrolTextToSave({ en: `${standard.en} `, he: 'שלי' }, 'Bella')).toEqual({ en: '', he: 'שלי' });
  });
});

describe('Send enrol reminder: Edit email text', () => {
  const recipients = [{ personId: 'p1', name: 'Dana Levi', email: 'dana@example.test' }];

  it('opens with our words, updates the preview, saves her words, then sends', async () => {
    tenantsTable({ enrol: true, closed_dates: ['2027-01-06'] });
    wrap(<SendLinkDialog recipients={recipients} onClose={() => {}} initialChoice="enrol_reminder" />);
    fireEvent.click(screen.getByRole('button', { name: 'enrol_text.edit' }));
    const en = (await screen.findByLabelText('enrol_text.label_en')) as HTMLTextAreaElement;
    await waitFor(() => expect(en.value).toBe(enrolStandardText('Bella Ballet').en));
    expect((screen.getByLabelText('enrol_text.label_he') as HTMLTextAreaElement).value).toBe(enrolStandardText('Bella Ballet').he);

    fireEvent.change(en, { target: { value: 'Classes start Wednesday!' } });
    expect(screen.getByTitle('client_actions.link.preview_frame').getAttribute('srcdoc')).toContain('Classes start Wednesday!');
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.link.send:1' }));

    await waitFor(() => expect(invoke).toHaveBeenCalledOnce());
    expect(order).toEqual(['update', 'send']);
    // Other automatic email settings are kept; the Hebrew left as ours saves as empty (= standard).
    expect(update).toHaveBeenCalledWith({
      class_reminders: { enrol: true, closed_dates: ['2027-01-06'], enrol_text: { en: 'Classes start Wednesday!', he: '' } },
    });
  });

  it('starts with the saved words', async () => {
    tenantsTable({ enrol_text: { en: 'Saved words.', he: '' } });
    wrap(<SendLinkDialog recipients={recipients} onClose={() => {}} initialChoice="enrol_reminder" />);
    await waitFor(() =>
      expect(screen.getByTitle('client_actions.link.preview_frame').getAttribute('srcdoc')).toContain('Saved words.'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'enrol_text.edit' }));
    expect(((await screen.findByLabelText('enrol_text.label_en')) as HTMLTextAreaElement).value).toBe('Saved words.');
  });

  it('not edited: nothing is saved, it just sends', async () => {
    tenantsTable({ enrol: true });
    wrap(<SendLinkDialog recipients={recipients} onClose={() => {}} initialChoice="enrol_reminder" />);
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.link.send:1' }));
    await waitFor(() => expect(invoke).toHaveBeenCalledOnce());
    expect(update).not.toHaveBeenCalled();
  });

  it('Use our standard text puts our words back', async () => {
    tenantsTable({ enrol_text: { en: 'Saved words.', he: 'מילים' } });
    wrap(<SendLinkDialog recipients={recipients} onClose={() => {}} initialChoice="enrol_reminder" />);
    fireEvent.click(screen.getByRole('button', { name: 'enrol_text.edit' }));
    await waitFor(() => expect((screen.getByLabelText('enrol_text.label_en') as HTMLTextAreaElement).value).toBe('Saved words.'));
    // Typing makes it her draft; then "Use our standard text".
    fireEvent.change(screen.getByLabelText('enrol_text.label_en'), { target: { value: 'Saved words!' } });
    fireEvent.click(screen.getByRole('button', { name: 'enrol_text.use_standard' }));
    expect((screen.getByLabelText('enrol_text.label_en') as HTMLTextAreaElement).value).toBe(enrolStandardText('Bella Ballet').en);
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.link.send:1' }));
    await waitFor(() => expect(invoke).toHaveBeenCalledOnce());
    expect(update).toHaveBeenCalledWith({ class_reminders: { enrol_text: { en: '', he: '' } } });
  });

  it('if her words could not be saved, it says so and does not send the old words', async () => {
    tenantsTable({ enrol: true }, { message: 'denied' });
    wrap(<SendLinkDialog recipients={recipients} onClose={() => {}} initialChoice="enrol_reminder" />);
    fireEvent.click(screen.getByRole('button', { name: 'enrol_text.edit' }));
    fireEvent.change(await screen.findByLabelText('enrol_text.label_en'), { target: { value: 'New words' } });
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.link.send:1' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('enrol_text.save_error');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('other links have no Edit email text', () => {
    tenantsTable({});
    wrap(<SendLinkDialog recipients={recipients} onClose={() => {}} initialChoice="class_link" />);
    expect(screen.queryByRole('button', { name: 'enrol_text.edit' })).toBeNull();
  });
});

describe('Automatic emails: Reminders to enrol, Edit email text', () => {
  it('edits the same saved words and keeps the other settings', async () => {
    tenantsTable({ enrol: true, morning: true, trial: { days: ['2027-01-06'] } });
    wrap(<ClassRemindersSetting />);
    fireEvent.click(await screen.findByRole('button', { name: 'enrol_text.edit' }));
    const he = screen.getByLabelText('enrol_text.label_he') as HTMLTextAreaElement;
    expect(he.value).toBe(enrolStandardText('Bella Ballet').he);
    fireEvent.change(he, { target: { value: '' } });
    expect(he.value).toBe('');
    fireEvent.change(he, { target: { value: 'מחכים לכם!' } });
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() => expect(update).toHaveBeenCalledOnce());
    const written = update.mock.calls[0][0].class_reminders;
    expect(written.enrol_text).toEqual({ en: '', he: 'מחכים לכם!' });
    expect(written.trial).toEqual({ days: ['2027-01-06'] });
    expect(written.morning).toBe(true);
  });
});
