// @vitest-environment jsdom
/**
 * Platform → Emails to studios, "Saved emails" (owner, 1 Jan 2027): add one, see it, copy it with its
 * layout, and send it. Nothing is sent before the owner's Send. All names and addresses are made up.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';

const h = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn(), write: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: h.rpc, functions: { invoke: h.invoke } } }));

import i18n from '@/i18n/i18n';
import { SavedEmails } from '@/features/platform/components/SavedEmails';

const NONE = { sent: 0, waiting: 0, not_sent: 0, unsure: 0 };
const EMAILS = [
  { id: 'a', name: 'Blank', words: { en: { subject: 'Hi', html: '<p>One</p><p>Two</p>' } }, sends: NONE },
  { id: 'b', name: 'News', words: { en: { subject: 'Hello', html: '<p>Hi</p>' }, he: { subject: 'שלום', html: '<p>היי</p>' } }, sends: { sent: 4, waiting: 2, not_sent: 1, unsure: 0 } },
];
const PEOPLE = {
  people: [
    { address: 'yes@x.test', name: null, state: 'agreed' },
    { address: 'had@x.test', name: null, state: 'already' },
    { address: 'no@x.test', name: null, state: 'stopped' },
    { address: 'new@x.test', name: 'New', state: 'new' },
  ],
  sender: { address: '1 Test Street', phone: null },
  a_day: 50,
};
/** What each database call answers; a test changes one. */
let answers: Record<string, { data: unknown; error: { message: string } | null }>;
const calls = (name: string) => h.rpc.mock.calls.filter(([n]) => n === name).map(([, args]) => args);
const show = () =>
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SavedEmails />
      </QueryClientProvider>
    </I18nextProvider>,
  );
beforeEach(async () => {
  await i18n.changeLanguage('en');
  localStorage.clear();
  answers = {
    platform_saved_emails: { data: EMAILS, error: null },
    platform_saved_email_people: { data: PEOPLE, error: null },
    platform_send_saved_email: { data: 1, error: null },
    platform_stop_saved_email: { data: 2, error: null },
    platform_save_saved_email: { data: 'c', error: null },
  };
  h.rpc.mockReset().mockImplementation(async (name: string) => answers[name]);
  h.invoke.mockReset().mockResolvedValue({ data: { sent: 1, failed: 0 }, error: null });
  h.write.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal('ClipboardItem', class { constructor(public parts: Record<string, Blob>) {} });
  Object.defineProperty(navigator, 'clipboard', { value: { write: h.write }, configurable: true });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('shows each email, how far it got, and both languages', async () => {
  show();
  expect(await screen.findByText('Sent: 4. Waiting: 2. Not delivered: 1.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'See email: News' }));
  expect(screen.getByText('Hello')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'עברית' }));
  expect(screen.getByText('שלום')).toBeTruthy();
});

it('copies the layout and the plain words, as often as it is pressed, and says so when it cannot', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'See email: Blank' }));
  const copy = screen.getByRole('button', { name: 'Copy email' });
  fireEvent.click(copy);
  expect(await screen.findByText('Copied. Paste it into a new message.')).toBeTruthy();
  const { parts } = h.write.mock.calls[0][0][0] as { parts: Record<string, Blob> };
  expect([parts['text/html'].size, parts['text/plain'].size]).toEqual(['<p>One</p><p>Two</p>'.length, 'One\n\nTwo'.length]);
  h.write.mockRejectedValue(new Error('no'));
  fireEvent.click(copy);
  expect(await screen.findByText(/didn't let us copy/)).toBeTruthy();
});

it('none yet, and a load that failed', async () => {
  answers.platform_saved_emails = { data: [], error: null };
  show();
  expect(await screen.findByText('No saved emails yet.')).toBeTruthy();
  cleanup();
  answers.platform_saved_emails = { data: null, error: { message: 'down' } };
  show();
  expect(await screen.findByRole('alert')).toBeTruthy();
});

const openSend = async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Send: Blank' }));
};
const check = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Check the list' }));
  await screen.findByText(/Will get it/);
};

it('Leads: says who gets it and who is left out, and sends nothing before Send', async () => {
  await openSend();
  expect(screen.getByText('פרסומת: Hi')).toBeTruthy();
  await check();
  expect(calls('platform_saved_email_people')).toEqual([{ p_email_id: 'a', p_people: undefined }]);
  for (const line of ['Will get it: 1', 'Left out, already sent or waiting: 1', 'Left out, said no to emails or cancelled: 1', "Left out, haven't agreed to emails: 1"]) {
    expect(screen.getByText(line)).toBeTruthy();
  }
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(calls('platform_send_saved_email')).toEqual([]);
  expect(h.invoke).not.toHaveBeenCalled();
  const send = screen.getByRole('button', { name: 'Send to 1' });
  fireEvent.click(send);
  fireEvent.click(send);
  expect(await screen.findByText(/On their way: 1/)).toBeTruthy();
  expect(calls('platform_send_saved_email')).toEqual([{ p_email_id: 'a', p_lang: 'en', p_people: undefined, p_agreed: undefined }]);
  expect(h.invoke.mock.calls).toEqual([['send-notification', { body: { mode: 'saved_emails' } }]]);
});

it('a pasted list: people never asked get it only once the owner ticks that they agreed', async () => {
  await openSend();
  fireEvent.click(screen.getByRole('radio', { name: 'People I paste in' }));
  fireEvent.change(screen.getByLabelText('Email addresses'), { target: { value: 'yes@x.test, New <new@x.test>, oops' } });
  expect(screen.getByText('Not an email address: oops')).toBeTruthy();
  await check();
  expect(screen.getByRole('button', { name: 'Send to 1' })).toBeTruthy();
  const tick = screen.getByRole('checkbox', { name: 'Everyone on this list agreed to get news and offers from OpalSwift by email.' });
  fireEvent.click(tick);
  fireEvent.click(screen.getByRole('button', { name: 'Send to 2' }));
  await screen.findByText(/On their way/);
  expect(calls('platform_send_saved_email')).toEqual([{
    p_email_id: 'a', p_lang: 'en',
    p_people: [{ email: 'yes@x.test', name: null }, { email: 'new@x.test', name: 'New' }],
    p_agreed: 'Everyone on this list agreed to get news and offers from OpalSwift by email.',
  }]);
});

it('a changed list is checked again, and a send that failed says nothing went', async () => {
  await openSend();
  await check();
  answers.platform_send_saved_email = { data: null, error: { message: 'down' } };
  fireEvent.click(screen.getByRole('button', { name: 'Send to 1' }));
  expect(await screen.findByText('Nothing was sent. Please try again.')).toBeTruthy();
  expect(h.invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('radio', { name: 'People I paste in' }));
  expect(screen.queryByRole('button', { name: /^Send to/ })).toBeNull();
});

it('a test goes through the test sender, and says where', async () => {
  h.invoke.mockResolvedValue({ data: { ok: true, to: 'owner@x.test' }, error: null });
  await openSend();
  fireEvent.click(screen.getByRole('button', { name: 'Send me a test' }));
  expect(await screen.findByText(/owner@x.test/)).toBeTruthy();
  expect(h.invoke.mock.calls).toEqual([['send-auto-email-test', { body: { saved_email: 'a', lang: 'en' } }]]);
  expect(calls('platform_send_saved_email')).toEqual([]);
});

it('stops what still waits', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Stop the rest' }));
  expect(await screen.findByText("Stopped. Won't be sent: 2.")).toBeTruthy();
  expect(calls('platform_stop_saved_email')).toEqual([{ p_email_id: 'b' }]);
});

it('adds an email from a paste, with its layout and without anything that could run', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Add an email' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByText('Fill in the name, the subject and the email.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Name (only you see it)'), { target: { value: 'New one' } });
  fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Hey' } });
  const html = '<p style="color:red" onclick="x()">Hi <a href="https://x.test">go</a><a href="javascript:x()">no</a></p><script>x()</script><img src="x" onerror="x()">';
  fireEvent.paste(screen.getByRole('textbox', { name: 'The email' }), { clipboardData: { getData: () => html } });
  answers.platform_save_saved_email = { data: null, error: { message: 'saved_email_name_taken' } };
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText(/has this name/)).toBeTruthy();
  answers.platform_save_saved_email = { data: 'c', error: null };
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(calls('platform_save_saved_email')[1]).toEqual({
    p_id: null, p_name: 'New one', p_lang: 'en', p_subject: 'Hey',
    p_html: '<p style="color:red">Hi <a href="https://x.test">go</a><a>no</a></p><img>',
  });
});
