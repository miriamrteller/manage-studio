// @vitest-environment jsdom
/** Platform → Emails to studios, "Saved emails" (owner, 1 Jan 2027): see one, copy it with its layout. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';

const h = vi.hoisted(() => ({ rpc: vi.fn(), write: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: h.rpc } }));

import i18n from '@/i18n/i18n';
import { SavedEmails } from '@/features/platform/components/SavedEmails';

const EMAILS = [
  { id: 'a', name: 'Blank', words: { en: { subject: 'Hi', html: '<p>One</p><p>Two</p>' } }, welcome: null },
  { id: 'b', name: 'Welcome', words: { en: { subject: 'Hello', html: '<p>Hi</p>' }, he: { subject: 'שלום', html: '<p>היי</p>' } }, welcome: { enabled: true, places: 4, given: 1 } },
];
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
  h.rpc.mockReset().mockResolvedValue({ data: EMAILS, error: null });
  h.write.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal('ClipboardItem', class { constructor(public parts: Record<string, Blob>) {} });
  Object.defineProperty(navigator, 'clipboard', { value: { write: h.write }, configurable: true });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('shows each email, where the welcome email stands, and both languages', async () => {
  show();
  expect(await screen.findByText(/1 of 4 places given/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'See email: Welcome' }));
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
  h.rpc.mockResolvedValue({ data: [], error: null });
  show();
  expect(await screen.findByText('No saved emails yet.')).toBeTruthy();
  cleanup();
  h.rpc.mockResolvedValue({ data: null, error: { message: 'down' } });
  show();
  expect(await screen.findByRole('alert')).toBeTruthy();
});
