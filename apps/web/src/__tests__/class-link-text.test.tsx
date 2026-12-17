/**
 * The studio's own words for the class list email sent to a lead (owner, 17 Dec 2026): one saved
 * wording in EN and HE (tenants.class_reminders.class_link_text), used every time. Greeting, the
 * classes it picked, See the classes button and link stay automatic around it.
 * Run: pnpm -C apps/web test class-link-text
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

import { classLinkStandardText, parseStudioText, studioLinkEmail } from '@shared/index';
import { SendLinkDialog } from '@/features/client-actions/SendLinkDialog';

const URL = 'https://bella.example/classes?class=1';

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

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

describe('studioLinkEmail with the studio’s own words', () => {
  const base = { studio: 'Bella', recipientName: 'Dana', url: URL, kind: 'class_link' as const, lang: 'en' as const, classNames: ['Kita 1-2', 'Kita 3-5'] };

  it('without own words: exactly as before', () => {
    const before = studioLinkEmail(base);
    expect(studioLinkEmail({ ...base, text: { en: '', he: '' } })).toEqual(before);
    expect(before.html).toContain('We picked for you: Kita 1-2, Kita 3-5.');
  });

  it('own words replace only the paragraph; the classes it picked are added in their own line', () => {
    const e = studioLinkEmail({ ...base, text: { en: 'Lovely to hear from you!\n\nSee you soon.', he: 'כיף לשמוע!' } });
    expect(e.html).toContain('<p>Lovely to hear from you!</p><p>See you soon.</p>');
    expect(e.html).toContain('<b>Classes: Kita 1-2, Kita 3-5</b>');
    expect(e.html).toContain('<b>החוגים: Kita 1-2, Kita 3-5</b>');
    expect(e.html).toContain('כיף לשמוע!');
    expect(e.html).not.toContain('We picked for you');
    expect(e.html).toContain('Hello Dana,');
    expect(e.html).toContain('See the classes');
    expect(e.text).toContain('Classes: Kita 1-2, Kita 3-5');
  });

  it('typed text is plain text, and the booking link ignores it', () => {
    expect(studioLinkEmail({ ...base, text: { en: '<b>hi</b>' } }).html).toContain('&lt;b&gt;hi&lt;/b&gt;');
    const booking = { ...base, kind: 'booking_link' as const, classNames: [] };
    expect(studioLinkEmail({ ...booking, text: { en: 'Mine' } })).toEqual(studioLinkEmail(booking));
  });

  it('reads class_link_text, separate from the enrol reminder words', () => {
    const saved = { enrol_text: { en: 'Enrol', he: '' }, class_link_text: { en: 'Classes', he: 'חוגים' } };
    expect(parseStudioText(saved, 'class_link_text')).toEqual({ en: 'Classes', he: 'חוגים' });
    expect(parseStudioText(saved, 'enrol_text')).toEqual({ en: 'Enrol', he: '' });
    expect(parseStudioText(null, 'class_link_text')).toEqual({ en: '', he: '' });
  });
});

describe('Send class list: Edit email text', () => {
  const recipients = [{ personId: 'p1', name: 'Dana Levi', email: 'dana@example.test' }];

  it('opens with our words, updates the preview, saves her words, then sends', async () => {
    tenantsTable({ enrol: true, enrol_text: { en: 'Enrol words', he: '' } });
    wrap(<SendLinkDialog recipients={recipients} onClose={() => {}} initialChoice="class_link" />);
    fireEvent.click(screen.getByRole('button', { name: 'enrol_text.edit' }));
    const en = (await screen.findByLabelText('enrol_text.label_en')) as HTMLTextAreaElement;
    await waitFor(() => expect(en.value).toBe(classLinkStandardText('Bella Ballet').en));
    expect(screen.getByText('enrol_text.hint_class_link')).toBeTruthy();
    expect(screen.getByText('enrol_text.send_note_class_link')).toBeTruthy();

    fireEvent.change(en, { target: { value: 'Our new term starts soon!' } });
    expect(screen.getByTitle('client_actions.link.preview_frame').getAttribute('srcdoc')).toContain('Our new term starts soon!');
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.link.send:1' }));

    await waitFor(() => expect(invoke).toHaveBeenCalledOnce());
    expect(order).toEqual(['update', 'send']);
    expect(update).toHaveBeenCalledWith({
      class_reminders: {
        enrol: true,
        enrol_text: { en: 'Enrol words', he: '' },
        class_link_text: { en: 'Our new term starts soon!', he: '' },
      },
    });
  });

  it('not edited: the preview is our usual email, nothing is saved, it just sends', async () => {
    tenantsTable({});
    wrap(<SendLinkDialog recipients={recipients} onClose={() => {}} initialChoice="class_link" />);
    await waitFor(() =>
      expect(screen.getByTitle('client_actions.link.preview_frame').getAttribute('srcdoc')).toContain('Thank you for contacting Bella Ballet. Here you can see the classes'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.link.send:1' }));
    await waitFor(() => expect(invoke).toHaveBeenCalledOnce());
    expect(update).not.toHaveBeenCalled();
  });

  it('starts with the saved words', async () => {
    tenantsTable({ class_link_text: { en: 'Saved class words.', he: '' } });
    wrap(<SendLinkDialog recipients={recipients} onClose={() => {}} initialChoice="class_link" />);
    await waitFor(() =>
      expect(screen.getByTitle('client_actions.link.preview_frame').getAttribute('srcdoc')).toContain('Saved class words.'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'enrol_text.edit' }));
    expect(((await screen.findByLabelText('enrol_text.label_en')) as HTMLTextAreaElement).value).toBe('Saved class words.');
  });
});
