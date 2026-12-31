// @vitest-environment jsdom
/**
 * The security check on "Create your studio" runs out of sight and never holds the button (owner,
 * 30 Dec 2026). A press waits for the check and the link then goes by itself: when the check is
 * slow, when Cloudflare wants a tick, and when it can't run on this network.
 * Run: pnpm -C apps/web test security-check-out-of-sight
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ session: null as unknown, rpc: vi.fn(), invoke: vi.fn(), signInWithOtp: vi.fn() }));
vi.mock('@/hooks/useAuth', () => ({ useAuthSession: () => ({ session: h.session, isLoading: false }) }));
vi.mock('@/hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ user: null, isLoading: false, isProfileChecked: true }) }));
vi.mock('@/hooks/useLanguage', () => ({ useLanguage: () => ({ language: 'en', setLanguage: vi.fn() }) }));
vi.mock('@/components/LegalFooterLinks', () => ({ LegalFooterLinks: () => null }));
vi.mock('@/legal/acceptance', () => ({ platformTermsVersion: async () => 'v-test-1' }));
vi.mock('@/lib/supabase', () => ({
  supabase: { rpc: h.rpc, functions: { invoke: h.invoke }, auth: { signInWithOtp: h.signInWithOtp } },
}));

import i18n from '@/i18n/i18n';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';
import { REAL_EMAIL_METADATA_KEY } from '@shared/studioLogin';
import CreateStudioPage from '@/pages/CreateStudioPage';
import { CHECK_WAIT_MS } from '@/components/captcha/useCaptcha';

type Callbacks = Record<'callback' | 'expired-callback' | 'error-callback' | 'before-interactive-callback' | 'after-interactive-callback', (token?: string) => void>;
/** Every check drawn on the page, oldest first; the test answers as Cloudflare would. */
let checks: Callbacks[];
const cloudflare = (event: keyof Callbacks, token?: string) => act(async () => checks.at(-1)![event](token));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubEnv('VITE_APP_ROOT_DOMAIN', 'opalswift.com');
  vi.stubEnv('VITE_ENABLE_SELF_SERVE_SIGNUP', 'true');
  vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key-1');
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...window.location, hostname: 'app.opalswift.com', origin: 'https://app.opalswift.com', search: '', hash: '' },
  });
  checks = [];
  window.turnstile = { render: (_el: unknown, o: unknown) => `w-${checks.push(o as Callbacks)}`, remove: vi.fn() } as never;
  h.session = null;
  h.rpc.mockImplementation(async (fn: string) => ({ data: fn !== 'is_takbull_launched', error: null }));
  h.signInWithOtp.mockResolvedValue({ error: null });
  h.invoke.mockResolvedValue({ data: { ok: true }, error: null });
});
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  delete window.turnstile;
  await i18n.changeLanguage('en');
});

async function open() {
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/create-studio']}><CreateStudioPage /></MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  );
  await act(async () => {});
}
const words = { en: en.self_serve, he: he.self_serve };
function type(lang: 'en' | 'he', email = 'owner@yoga.test') {
  fireEvent.change(screen.getByLabelText(words[lang].first_name), { target: { value: 'Dana' } });
  fireEvent.change(screen.getByLabelText(words[lang].email), { target: { value: email } });
}
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole('button', { name })));
/** The nth email sent for a passed check: its token and who it went to. */
async function sent(n: number) {
  // The sign-up key is made with real (not faked) crypto, so the send lands a moment later.
  await act(async () => void (await vi.waitFor(() => expect(h.signInWithOtp.mock.calls.length).toBeGreaterThanOrEqual(n))));
  expect(h.signInWithOtp).toHaveBeenCalledTimes(n);
  const { options } = h.signInWithOtp.mock.calls[n - 1][0];
  return { token: options.captchaToken, to: options.data[REAL_EMAIL_METADATA_KEY] };
}
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe.each(['en', 'he'] as const)('asking for the link (%s)', (lang) => {
  const w = words[lang];
  beforeEach(async () => { await i18n.changeLanguage(lang); });

  it('the button works at once; a slow check is waited for and the link then goes by itself', async () => {
    await open();
    type(lang);
    expect(screen.getByRole('button', { name: w.send_link })).toBeEnabled();
    expect(screen.queryByText(w.captcha_needed)).not.toBeInTheDocument();
    await press(w.send_link);
    expect(screen.getByRole('button', { name: w.sending })).toBeDisabled();
    await wait(CHECK_WAIT_MS - 1000);
    expect(h.signInWithOtp).not.toHaveBeenCalled();
    await cloudflare('callback', 'tok-1');
    expect(await sent(1)).toEqual({ token: 'tok-1', to: 'owner@yoga.test' });
    expect(await screen.findByRole('heading', { name: w.check_email_title })).toBeInTheDocument();
  });

  it('when Cloudflare wants a tick the page says so, waits as long as it takes, then sends', async () => {
    await open();
    type(lang);
    await cloudflare('before-interactive-callback');
    await press(w.send_link);
    expect(screen.getByText(w.captcha_needed)).toBeInTheDocument();
    await wait(CHECK_WAIT_MS * 6);
    expect(h.signInWithOtp).not.toHaveBeenCalled();
    expect(h.invoke).not.toHaveBeenCalled();
    await cloudflare('after-interactive-callback');
    await cloudflare('callback', 'tok-2');
    expect(await sent(1)).toMatchObject({ token: 'tok-2' });
    expect(screen.queryByText(w.captcha_needed)).not.toBeInTheDocument();
  });

  it.each([
    ['says it failed', async () => cloudflare('error-callback')],
    ['never answers (a filter let only its script in)', async () => wait(CHECK_WAIT_MS)],
  ])('when the check %s, our server sends the same email', async (_, happens) => {
    await open();
    type(lang);
    await press(w.send_link);
    await happens();
    await act(async () => void (await vi.waitFor(() => expect(h.invoke).toHaveBeenCalled())));
    expect(h.signInWithOtp).not.toHaveBeenCalled();
    expect(h.invoke).toHaveBeenCalledWith('client-sign-in', { body: expect.objectContaining({ action: 'send_code', kind: 'studio', email: 'owner@yoga.test', language: lang }) });
    expect(await screen.findByRole('heading', { name: w.check_email_title })).toBeInTheDocument();
  });
});

describe('one check, one email', () => {
  it('a check that passed while they typed is used at once', async () => {
    await open();
    await cloudflare('callback', 'tok-early');
    type('en');
    await press(words.en.send_link);
    expect(await sent(1)).toMatchObject({ token: 'tok-early' });
  });

  it('used-check-sent-again: after a failed send the next press waits for a new check, and nothing typed is lost', async () => {
    h.signInWithOtp.mockResolvedValueOnce({ error: { message: 'boom', status: 500 } });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await open();
    type('en');
    await cloudflare('callback', 'tok-1');
    await press(words.en.send_link);
    expect(await sent(1)).toMatchObject({ token: 'tok-1' });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByLabelText(words.en.email)).toHaveValue('owner@yoga.test');
    await press(words.en.send_link);
    expect(h.signInWithOtp).toHaveBeenCalledTimes(1);
    await cloudflare('callback', 'tok-2');
    expect(await sent(2)).toMatchObject({ token: 'tok-2' });
  });

  it('pressing twice sends one email, to the address as it stands when it goes', async () => {
    await open();
    type('en', 'ownr@yoga.test');
    await press(words.en.send_link);
    fireEvent.submit(screen.getByLabelText(words.en.email).closest('form')!);
    type('en', 'owner@yoga.test');
    await cloudflare('callback', 'tok-1');
    expect(await sent(1)).toMatchObject({ to: 'owner@yoga.test' });
    expect(await screen.findByText(/owner@yoga\.test/)).toBeInTheDocument();
  });

  it('an email cleared while it waits sends nothing and says what is missing', async () => {
    await open();
    type('en');
    await press(words.en.send_link);
    type('en', '');
    await cloudflare('callback', 'tok-1');
    expect(h.signInWithOtp).not.toHaveBeenCalled();
    expect(screen.getByText(words.en.need_email)).toBeInTheDocument();
  });

  it('a box that went away is no longer waited for', async () => {
    await open();
    type('en');
    await cloudflare('before-interactive-callback');
    await act(async () => void (await i18n.changeLanguage('he')));
    type('he');
    await press(words.he.send_link);
    expect(screen.queryByText(words.he.captcha_needed)).not.toBeInTheDocument();
    await wait(CHECK_WAIT_MS);
    await act(async () => void (await vi.waitFor(() => expect(h.invoke).toHaveBeenCalled())));
  });

  it('Resend has its own fresh check', async () => {
    await open();
    type('en');
    await cloudflare('callback', 'tok-1');
    await press(words.en.send_link);
    expect(await sent(1)).toMatchObject({ token: 'tok-1' });
    fireEvent.click(await screen.findByRole('button', { name: words.en.resend }));
    await wait(1000);
    expect(h.signInWithOtp).toHaveBeenCalledTimes(1);
    // The address can't change under an email that is on its way.
    expect(screen.getByRole('button', { name: words.en.use_other_email })).toBeDisabled();
    await cloudflare('callback', 'tok-2');
    expect(await sent(2)).toMatchObject({ token: 'tok-2' });
    expect(await screen.findByText('We sent it again to owner@yoga.test.')).toBeInTheDocument();
  });
});
