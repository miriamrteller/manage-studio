// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const svc = vi.hoisted(() => ({ fetch: vi.fn(), setStatus: vi.fn(), url: vi.fn(), save: vi.fn(), send: vi.fn() }));
vi.mock('@/features/platform/services/feedbackAdminService', async (orig) => ({
  ...(await orig<typeof import('@/features/platform/services/feedbackAdminService')>()),
  fetchFeedback: () => svc.fetch(),
  setFeedbackStatus: (id: string, s: string) => svc.setStatus(id, s),
  screenshotUrl: (p: string) => svc.url(p),
  saveHelpAnswer: (id: string, a: string) => svc.save(id, a),
  sendHelpAnswer: (id: string) => svc.send(id),
}));
vi.mock('@/lib/supabase', () => ({ supabase: {} }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) => (vars?.count !== undefined ? `${key}:${vars.count}` : key),
    i18n: { language: 'en' },
  }),
}));

import { FeedbackInbox } from '../features/platform/components/FeedbackInbox';

const base = {
  route: '/admin/classes',
  screenshot_path: null,
  status: 'new',
  created_at: '2026-11-10T09:00:00Z',
  studio_name: 'Test Studio',
  subdomain: 'teststudio',
  industry: 'Dance studio',
  sender_email: 'owner@studio.test',
};
const ITEMS = [
  { ...base, id: 'a', kind: 'bug', message: 'Save does nothing' },
  { ...base, id: 'b', kind: 'idea', message: 'Let clients swap a class', screenshot_path: 't/x.png' },
];

function renderInbox() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <FeedbackInbox />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Platform > Feedback', () => {
  it('shows one tab per kind, ideas first, each with what waits for the owner', async () => {
    svc.fetch.mockResolvedValue(ITEMS);
    renderInbox();
    expect(await screen.findByText('Let clients swap a class')).toBeTruthy();
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent?.replace(/\d|platform_feedback\.waiting:\d+/g, ''))).toEqual([
      'platform_feedback.tabs.idea',
      'platform_feedback.tabs.bug',
      'platform_feedback.tabs.help',
    ]);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    // The new idea waits for the owner; a new bug is fixed by itself, so it doesn't.
    expect(within(tabs[0]).getByText('platform_feedback.waiting:1')).toBeTruthy();
    expect(within(tabs[1]).queryByText(/platform_feedback.waiting/)).toBeNull();
    expect(screen.queryByText('Save does nothing')).toBeNull();
    expect(screen.getByText('Test Studio (teststudio)')).toBeTruthy();
    expect(screen.getByText('owner@studio.test')).toBeTruthy();
    expect(screen.getByText('platform_feedback.count:1')).toBeTruthy();
  });

  it('Help: answers ready for you first; Send answer sends only when the owner presses it (24 and 27 Dec 2026)', async () => {
    const now = new Date().toISOString();
    svc.fetch.mockResolvedValue([
      { ...base, id: 'h1', kind: 'help', created_at: now, message: '[Ask OpalSwift: no guide yet] How do I edit the wording of the email?', help_answer: 'Press Edit email text.', help_fixed_note: 'new guide', help_sent_at: null },
      { ...base, id: 'h2', kind: 'help', created_at: now, message: 'How do I move a pupil?', help_answer: null, help_fixed_note: null, help_sent_at: null },
      { ...base, id: 'h3', kind: 'help', status: 'done', message: 'Where do I see who has not paid?', help_answer: 'Owed to you.', help_fixed_note: null, help_sent_at: '2026-12-22T10:00:00Z' },
    ]);
    svc.setStatus.mockResolvedValue(undefined);
    svc.save.mockResolvedValue(undefined);
    renderInbox();
    const helpTab = await screen.findByRole('tab', { name: /platform_feedback\.tabs\.help/ });
    // Only the ready answer waits for the owner; the one being answered (asked just now) doesn't.
    await waitFor(() => expect(helpTab.textContent).toContain('platform_feedback.waiting:1'));
    fireEvent.click(helpTab);
    const ready = await screen.findByRole('list', { name: 'platform_feedback.help.sections.ready' });
    expect(within(ready).getByText('How do I edit the wording of the email?')).toBeTruthy();
    expect(within(ready).queryByText(/\[Ask OpalSwift/)).toBeNull();
    expect(within(screen.getByRole('list', { name: 'platform_feedback.help.sections.answering' })).getByText('How do I move a pupil?')).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'platform_feedback.help.sections.answered' })).getByText('platform_feedback.help.sent_on')).toBeTruthy();

    const sendButton = within(ready).getByRole('button', { name: 'platform_feedback.help.send' }) as HTMLButtonElement;
    expect(sendButton.disabled).toBe(false);
    expect(within(ready).getByText('platform_feedback.help.send_note')).toBeTruthy();
    expect(within(ready).getByRole('link', { name: 'platform_feedback.help.reply' }).getAttribute('href')).toMatch(/^mailto:owner@studio\.test\?/);

    fireEvent.click(within(ready).getByRole('button', { name: 'platform_feedback.help.edit' }));
    fireEvent.change(within(ready).getByLabelText('platform_feedback.help.answer'), { target: { value: 'Press Edit email text, then Save.' } });
    fireEvent.click(within(ready).getByRole('button', { name: 'platform_feedback.help.save' }));
    await waitFor(() => expect(svc.save).toHaveBeenCalledWith('h1', 'Press Edit email text, then Save.'));

    fireEvent.click(within(ready).getByRole('button', { name: 'platform_feedback.help.close' }));
    await waitFor(() => expect(svc.setStatus).toHaveBeenCalledWith('h1', 'done'));
    expect(svc.send).not.toHaveBeenCalled();

    svc.send.mockResolvedValue(undefined);
    fireEvent.click(sendButton);
    await waitFor(() => expect(svc.send).toHaveBeenCalledWith('h1'));
  });

  it('shows on a bug what the studio was emailed about it (owner, 27 Dec 2026)', async () => {
    svc.fetch.mockResolvedValue([
      { ...ITEMS[0], bug_emails: { issue: 1, confirmed_sent_at: '2026-12-28T08:00:00Z', fixed_sent_at: '2026-12-28T12:00:00Z' } },
      { ...base, id: 'c', kind: 'bug', message: 'Pay link missing', bug_emails: null },
    ]);
    renderInbox();
    fireEvent.mouseDown(await screen.findByRole('tab', { name: /platform_feedback\.tabs\.bug/ }));
    fireEvent.click(screen.getByRole('tab', { name: /platform_feedback\.tabs\.bug/ }));
    const told = await screen.findByText('platform_feedback.bug_emails.found · platform_feedback.bug_emails.fixed');
    expect(told.closest('li')?.textContent).toContain('Save does nothing');
    expect(screen.getAllByText('platform_feedback.studio_emailed')).toHaveLength(1);
  });

  it('a tab shows only its kind', async () => {
    svc.fetch.mockResolvedValue(ITEMS);
    renderInbox();
    await screen.findByText('Let clients swap a class');
    fireEvent.click(screen.getAllByRole('tab')[1]);
    expect(screen.getByText('Save does nothing')).toBeTruthy();
    expect(screen.queryByText('Let clients swap a class')).toBeNull();
    expect(screen.getByText('Dance studio')).toBeTruthy();
  });

  it('keeps the Type filter, with All, as the same choice as the tabs', async () => {
    svc.fetch.mockResolvedValue(ITEMS);
    renderInbox();
    await screen.findByText('Let clients swap a class');
    const type = screen.getByLabelText('platform_feedback.filter_kind') as HTMLSelectElement;
    expect(type.value).toBe('idea');
    fireEvent.change(type, { target: { value: '' } });
    expect(screen.getByText('Save does nothing')).toBeTruthy();
    expect(screen.getByText('Let clients swap a class')).toBeTruthy();
    expect(screen.getAllByRole('tab').every((tab) => tab.getAttribute('aria-selected') === 'false')).toBe(true);
    fireEvent.click(screen.getAllByRole('tab')[1]);
    expect(type.value).toBe('bug');
  });

  it('changes the status of one message', async () => {
    svc.fetch.mockResolvedValue(ITEMS);
    svc.setStatus.mockResolvedValue(undefined);
    renderInbox();
    await screen.findByText('Let clients swap a class');
    fireEvent.click(screen.getAllByRole('tab')[1]);
    const card = (await screen.findByText('Save does nothing')).closest('li')!;
    fireEvent.change(within(card).getByLabelText('platform_feedback.status_for'), { target: { value: 'planned' } });
    await waitFor(() => expect(svc.setStatus).toHaveBeenCalledWith('a', 'planned'));
  });

  it('offers the screenshot only when there is one', async () => {
    svc.fetch.mockResolvedValue(ITEMS);
    renderInbox();
    await screen.findByText('Let clients swap a class');
    expect(screen.getAllByRole('button', { name: 'platform_feedback.screenshot' })).toHaveLength(1);
    fireEvent.click(screen.getAllByRole('tab')[1]);
    await screen.findByText('Save does nothing');
    expect(screen.queryByRole('button', { name: 'platform_feedback.screenshot' })).toBeNull();
  });
});
