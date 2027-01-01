// @vitest-environment jsdom
/**
 * Self-serve studio signup (free beta) on app.opalswift.com/create-studio:
 * email link first, then the setup wizard in self-serve mode, then "Go to your studio".
 * Run: pnpm -C apps/web test self-serve-signup.test.tsx
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { signupLoginKey } from '@shared/studioLogin';

const h = vi.hoisted(() => ({
  session: null as unknown,
  user: null as unknown,
  rpc: vi.fn(),
  invoke: vi.fn(),
  signInWithOtp: vi.fn(),
  getSession: vi.fn(),
  signOut: vi.fn(),
  stopAutoRefresh: vi.fn(async () => {}),
  assign: vi.fn(),
  devSite: true,
  studios: [] as unknown[],
}));
vi.mock('@/features/platform-shell/useMyStudios', () => ({
  useMyStudios: () => ({ data: h.studios, isSuccess: true, isError: false, isLoading: false }),
}));

// Sign-up is open in code since the opening (SELF_SERVE_SIGNUP_OPEN); these tests cover the
// settings that still switch it on and off on their own.
vi.mock('@shared/platformPlan', async (orig) => ({ ...(await orig<typeof import('@shared/platformPlan')>()), SELF_SERVE_SIGNUP_OPEN: false }));
vi.mock('@/lib/devStudioPicker', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/devStudioPicker')>()),
  isDevSite: () => h.devSite,
}));

vi.mock('@/hooks/useAuth', () => ({ useAuthSession: () => ({ session: h.session, isLoading: false }) }));
vi.mock('@/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ user: h.user, isLoading: false, isProfileChecked: true }),
}));
vi.mock('@/hooks/useLanguage', () => ({ useLanguage: () => ({ language: 'en', setLanguage: vi.fn() }) }));
vi.mock('@/components/LegalFooterLinks', () => ({ LegalFooterLinks: () => <nav aria-label="Legal" /> }));
vi.mock('@/legal/acceptance', () => ({ platformTermsVersion: async () => 'v-test-1' }));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: h.rpc,
    functions: { invoke: h.invoke },
    auth: { signInWithOtp: h.signInWithOtp, getSession: h.getSession, signOut: h.signOut, stopAutoRefresh: h.stopAutoRefresh },
  },
}));

import i18n from '@/i18n/i18n';
import CreateStudioPage from '@/pages/CreateStudioPage';
import { forgetPrivateCode, rememberedPrivateCode, rememberPrivateCode } from '@/features/self-serve/privateOfferCode';

function setLocation(hostname: string, search = '') {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...window.location, hostname, origin: `https://${hostname}`, search, hash: '', assign: h.assign },
  });
}

function renderPage() {
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/create-studio']}>
          <Routes>
            <Route path="/create-studio" element={<CreateStudioPage />} />
            <Route path="/login" element={<p>login page</p>} />
            <Route path="/" element={<p>welcome page</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next' }));
const confirmedSession = { user: { id: 'u-new', email: 'owner@yoga.test' }, access_token: 'at-1', refresh_token: 'rt-1' };

/** Studio → Type → Payments → Colours → Address, ending on the Review step. */
async function fillWizard(address = 'harbour-yoga') {
  fireEvent.change(screen.getByLabelText('Studio name'), { target: { value: 'Harbour Yoga' } });
  expect(screen.queryByLabelText('Web address')).not.toBeInTheDocument();
  next();
  await screen.findByText('What kind of business is it?');
  next();
  next();
  next();
  fireEvent.change(screen.getByLabelText('Web address'), { target: { value: address } });
  await screen.findByText('This address is available.');
  next();
  await screen.findByText('Check the details');
}

function functionRefusal(code: string) {
  return {
    data: null,
    error: Object.assign(new Error('Edge Function returned a non-2xx status code'), {
      context: { json: async () => ({ error: code }) },
    }),
  };
}

beforeEach(() => {
  vi.stubEnv('VITE_APP_ROOT_DOMAIN', 'opalswift.com');
  vi.stubEnv('VITE_ENABLE_SELF_SERVE_SIGNUP', 'true');
  setLocation('app.opalswift.com');
  h.session = null;
  h.user = null;
  // Takbull is not launched for new studios unless a test says so.
  h.rpc.mockImplementation(async () => ({ data: true, error: null }));
  h.signInWithOtp.mockResolvedValue({ error: null });
  h.getSession.mockResolvedValue({ data: { session: confirmedSession }, error: null });
  h.signOut.mockResolvedValue({ error: null });
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  await i18n.changeLanguage('en');
});

describe('self-serve signup: start', () => {
  it('is off without VITE_ENABLE_SELF_SERVE_SIGNUP', () => {
    vi.stubEnv('VITE_ENABLE_SELF_SERVE_SIGNUP', 'false');
    renderPage();
    expect(screen.getByText('login page')).toBeInTheDocument();
  });

  it('while it is off, the private link opens the page and its email link comes back to it', async () => {
    vi.stubEnv('VITE_ENABLE_SELF_SERVE_SIGNUP', 'false');
    setLocation('app.opalswift.com', '?private=1');
    renderPage();
    expect(screen.getByRole('heading', { name: 'Create your studio' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('First name'), { target: { value: 'Dana' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'owner+test1@yoga.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Email me a link' }));
    await screen.findByRole('heading', { name: 'Check your email' });
    expect(h.signInWithOtp.mock.calls[0][0].options.emailRedirectTo).toBe('https://app.opalswift.com/create-studio?private=1');
    window.sessionStorage.clear();
  });

  // The email box on opalswift.com (29 Dec 2026): apps/marketing/public/start-box.js opens
  // /signup#email=…&news=en, and /signup brings it here.
  describe('coming from the email box on the website', () => {
    const tickName = 'Email me a reminder, tips and offers from OpalSwift. I can stop at any time.';
    const arrive = (hash: string) => {
      setLocation('app.opalswift.com');
      Object.assign(window.location, { hash, pathname: '/create-studio' });
      renderPage();
    };
    const send = async () => {
      fireEvent.change(screen.getByLabelText('First name'), { target: { value: 'Maya' } });
      fireEvent.click(screen.getByRole('button', { name: 'Email me a link' }));
      await screen.findByRole('heading', { name: 'Check your email' });
      return h.signInWithOtp.mock.calls[0][0].options.emailRedirectTo as string;
    };
    afterEach(() => window.sessionStorage.clear());

    it('fills the email in, says so, leaves the address bar clean, and passes the tick on', async () => {
      const replaceState = vi.spyOn(window.history, 'replaceState');
      arrive('#email=maya%2Bx%40example.com&news=he');
      expect(screen.getByLabelText('Email')).toHaveValue('maya+x@example.com');
      expect(screen.getByLabelText('Email')).toHaveAccessibleDescription('Filled in from the website. You can change it.');
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
      expect(replaceState).toHaveBeenCalledWith(null, '', '/create-studio');
      expect(await send()).toBe('https://app.opalswift.com/create-studio?news=he');
      expect(window.sessionStorage.getItem('website-start')).toBeNull();
      replaceState.mockRestore();
    });

    it('is still filled in after a reload', () => {
      window.sessionStorage.setItem('website-start', JSON.stringify({ email: 'maya@example.com', news: null }));
      renderPage();
      expect(screen.getByLabelText('Email')).toHaveValue('maya@example.com');
    });

    it('without the tick there, nothing is passed on', async () => {
      arrive('#email=maya%40example.com');
      expect(await send()).toBe('https://app.opalswift.com/create-studio');
    });

    it('for another email the tick is asked again, and starts empty', async () => {
      arrive('#email=maya%40example.com&news=en');
      fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'other@example.com' } });
      expect(screen.queryByText('Filled in from the website. You can change it.')).not.toBeInTheDocument();
      expect(screen.getByRole('checkbox', { name: tickName })).not.toBeChecked();
      expect(await send()).toBe('https://app.opalswift.com/create-studio');
    });

    it('a broken or hostile address after the # is ignored', () => {
      arrive('#email=%3Cscript%3E&news=en');
      expect(screen.getByLabelText('Email')).toHaveValue('');
      expect(screen.getByRole('checkbox', { name: tickName })).not.toBeChecked();
    });

    it('coming any other way: the optional tick is on this page', async () => {
      renderPage();
      fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'maya@example.com' } });
      fireEvent.click(screen.getByRole('checkbox', { name: tickName }));
      expect(await send()).toBe('https://app.opalswift.com/create-studio?news=en');
    });

    it('in Hebrew: the same tick in Hebrew words', async () => {
      await i18n.changeLanguage('he');
      renderPage();
      expect(screen.getByRole('checkbox', { name: 'שלחו לי במייל תזכורת, טיפים והצעות מ־OpalSwift. אפשר להפסיק בכל עת.' })).not.toBeChecked();
    });
  });

  it('is only on the platform host, never on a studio host', () => {
    setLocation('creativeballet.opalswift.com');
    renderPage();
    expect(screen.getByText('login page')).toBeInTheDocument();
  });

  it('emails a confirmation link that comes back here; no studio is created yet', async () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'Create your studio' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('First name'), { target: { value: 'Dana' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'Owner@Yoga.test ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Email me a link' }));

    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('We sent a link to owner@yoga.test');
    // Separate logins per studio: the new owner signs up under their own sign-up key, and the
    // real email rides along (the confirmation goes to it).
    expect(h.signInWithOtp).toHaveBeenCalledWith({
      email: await signupLoginKey('owner@yoga.test'),
      options: {
        shouldCreateUser: true,
        emailRedirectTo: 'https://app.opalswift.com/create-studio',
        data: { signup: 'self_serve_studio', first_name: 'Dana', last_name: '', language: 'en', login_email: 'owner@yoga.test' },
      },
    });
    expect(h.invoke).not.toHaveBeenCalled();
  });

  it('keeps the ?from= tag on the account so it survives the email link', async () => {
    setLocation('app.opalswift.com', '?from=status');
    renderPage();
    fireEvent.change(screen.getByLabelText('First name'), { target: { value: 'Dana' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'owner@yoga.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Email me a link' }));
    await screen.findByRole('heading', { name: 'Check your email' });
    expect(h.signInWithOtp.mock.calls[0][0].options.data).toMatchObject({ signup_from: 'status' });
    localStorage.clear();
  });


  it('the check-email screen has a spam hint and a working Resend', async () => {
    renderPage();
    fireEvent.change(screen.getByLabelText('First name'), { target: { value: 'Dana' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'owner@yoga.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Email me a link' }));
    await screen.findByRole('heading', { name: 'Check your email' });
    expect(screen.getByText(/spam or junk folder/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Resend the email' }));
    await waitFor(() => expect(h.signInWithOtp).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('We sent it again to owner@yoga.test.')).toBeInTheDocument();
  });

});

describe('self-serve signup: wizard', () => {
  beforeEach(() => {
    h.session = confirmedSession;
    // The live website.
    h.devSite = false;
  });

  it('"Create studio" waits for the security check out of sight; a refused check needs a fresh one', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key-1');
    const checks: Array<{ callback(token: string): void }> = [];
    window.turnstile = { render: (_el: unknown, o: unknown) => `w-${checks.push(o as (typeof checks)[number])}`, remove: vi.fn() } as never;
    h.invoke.mockResolvedValueOnce(functionRefusal('captcha_failed'));
    try {
      renderPage();
      await fillWizard();
      fireEvent.click(screen.getByRole('checkbox'));
      fireEvent.click(screen.getByRole('button', { name: 'Create studio' }));
      expect(await screen.findByRole('button', { name: 'Creating…' })).toBeDisabled();
      // What they agreed to can't change while it waits.
      expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
      expect(screen.getByRole('checkbox')).toBeDisabled();
      await waitFor(() => expect(checks).toHaveLength(1));
      expect(h.invoke).not.toHaveBeenCalled();
      act(() => checks[0].callback('tok-1'));
      await screen.findByRole('alert');
      expect(h.invoke.mock.calls[0][1].body).toMatchObject({ captchaToken: 'tok-1' });

      h.invoke.mockResolvedValue({ data: { tenantId: 't-new', subdomain: 'harbour-yoga' }, error: null });
      fireEvent.click(screen.getByRole('button', { name: 'Create studio' }));
      await waitFor(() => expect(checks).toHaveLength(2));
      act(() => checks[1].callback('tok-2'));
      expect(await screen.findByRole('heading', { name: 'Harbour Yoga is ready' })).toBeInTheDocument();
      expect(h.invoke.mock.calls[1][1].body).toMatchObject({ captchaToken: 'tok-2' });
    } finally {
      delete window.turnstile;
    }
  });

  it('full path: creates the studio, stores the terms version, then signs the owner in on the studio', async () => {
    h.invoke.mockResolvedValue({ data: { tenantId: 't-new', subdomain: 'harbour-yoga' }, error: null });
    renderPage();
    expect(screen.getByText('Signed in as owner@yoga.test')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Set up your studio' })).toBeInTheDocument();
    await fillWizard();
    expect(screen.queryByText("Owner's email")).not.toBeInTheDocument();

    const create = screen.getByRole('button', { name: 'Create studio' });
    expect(create).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', '/legal/platform-terms');
    fireEvent.click(create);

    expect(await screen.findByRole('heading', { name: 'Harbour Yoga is ready' })).toBeInTheDocument();
    const body = h.invoke.mock.calls[0][1].body;
    expect(h.invoke.mock.calls[0][0]).toBe('provision-studio');
    expect(body).toMatchObject({
      action: 'self_serve',
      name: 'Harbour Yoga',
      subdomain: 'harbour-yoga',
      paymentProvider: 'offline',
      invoicingProvider: 'none',
      primaryColor: '#5B6CFF',
      termsVersion: 'v-test-1',
      termsLanguage: 'en',
    });
    expect(body).not.toHaveProperty('ownerEmail');
    expect(body.signupFrom ?? null).toBeNull();
    expect(screen.getByText('A checklist is waiting for you')).toBeInTheDocument();
    expect(screen.getByText('harbour-yoga.opalswift.com')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Go to your studio' }));
    await waitFor(() => expect(h.assign).toHaveBeenCalled());
    expect(h.assign).toHaveBeenCalledWith(
      'https://harbour-yoga.opalswift.com/auth/session-handoff#access_token=at-1&refresh_token=rt-1&token_type=bearer',
    );
    // The studio address takes over this session: it must not be ended on the server.
    expect(h.signOut).not.toHaveBeenCalled();
    expect(h.stopAutoRefresh).toHaveBeenCalled();
  });

  it('business email (clients see this): starts as the account email; a different one is sent with the studio', async () => {
    h.invoke.mockResolvedValue({ data: { tenantId: 't-new', subdomain: 'harbour-yoga' }, error: null });
    renderPage();
    const business = await screen.findByLabelText('Business email');
    await waitFor(() => expect(business).toHaveValue('owner@yoga.test'));
    fireEvent.change(business, { target: { value: 'hello@harbouryoga.co.il' } });
    await fillWizard();
    expect(screen.getByText('hello@harbouryoga.co.il')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Create studio' }));
    await screen.findByRole('heading', { name: 'Harbour Yoga is ready' });
    expect(h.invoke.mock.calls[0][1].body.contact).toEqual({ email: 'hello@harbouryoga.co.il' });
  });

  it('sends the remembered ?from= tag when the studio is created', async () => {
    localStorage.setItem('opalswift.signup_from', 'swap');
    h.invoke.mockResolvedValue({ data: { tenantId: 't-new', subdomain: 'harbour-yoga' }, error: null });
    renderPage();
    await fillWizard();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Create studio' }));
    await screen.findByRole('heading', { name: 'Harbour Yoga is ready' });
    expect(h.invoke.mock.calls[0][1].body.signupFrom).toBe('swap');
    localStorage.clear();
  });

  it('a taken or reserved address is refused as you type', async () => {
    h.rpc.mockResolvedValue({ data: false, error: null });
    renderPage();
    fireEvent.change(screen.getByLabelText('Studio name'), { target: { value: 'Harbour Yoga' } });
    next();
    await screen.findByText('What kind of business is it?');
    next();
    next();
    next();
    fireEvent.change(screen.getByLabelText('Web address'), { target: { value: 'billing' } });
    expect(await screen.findByText("This address isn't available. Please try another one.")).toBeInTheDocument();
    expect(h.rpc).toHaveBeenCalledWith('check_subdomain_available', { p_subdomain: 'billing' });
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  it('a second studio for the same account is refused in plain words', async () => {
    h.invoke.mockResolvedValue(functionRefusal('account_has_studio'));
    renderPage();
    await fillWizard();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Create studio' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("We can't set up a studio with this email address");
  });

  it('an unconfirmed email is refused in plain words', async () => {
    h.invoke.mockResolvedValue(functionRefusal('email_not_confirmed'));
    renderPage();
    await fillWizard();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Create studio' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Please confirm your email first');
  });

  it('an account that already has a studio is not shown the wizard', () => {
    h.user = { id: 'u-new', role: ['tenant_admin'], tenant_id: 't-1' };
    renderPage();
    expect(screen.getByRole('heading', { name: 'You already have a studio' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Studio name')).not.toBeInTheDocument();
  });

  // founder-link-trial-studio (1 Jan 2027): the founder link opened by someone whose studio is open.
  it('a founder link opened by a studio owner opens their own plan page with the code, never a second studio', async () => {
    h.user = { id: 'u-new', role: ['tenant_admin'], tenant_id: 't-1' };
    h.session = confirmedSession;
    h.studios = [{ id: 't-1', name: 'Harbour Yoga', subdomain: 'harbour-yoga', url: 'https://harbour-yoga.opalswift.com' }];
    rememberPrivateCode('?offer=founder-ab12');
    renderPage();
    await waitFor(() =>
      expect(h.assign).toHaveBeenCalledWith(
        'https://harbour-yoga.opalswift.com/auth/session-handoff?next=%2Fadmin%2Fsettings%3Ftab%3Dplan%26offer%3DFOUNDER-AB12#access_token=at-1&refresh_token=rt-1&token_type=bearer',
      ),
    );
    expect(h.assign).toHaveBeenCalledTimes(1);
    expect(rememberedPrivateCode()).toBeNull();
    expect(screen.queryByLabelText('Studio name')).not.toBeInTheDocument();
    h.studios = [];
  });

  it('without a founder code, a studio owner still just sees their studio button', () => {
    h.user = { id: 'u-new', role: ['tenant_admin'], tenant_id: 't-1' };
    forgetPrivateCode();
    renderPage();
    expect(screen.getByRole('heading', { name: 'You already have a studio' })).toBeInTheDocument();
    expect(h.assign).not.toHaveBeenCalled();
  });

  it('works in Hebrew', async () => {
    await i18n.changeLanguage('he');
    renderPage();
    expect(screen.getByRole('heading', { name: 'הקמת הסטודיו שלכם' })).toBeInTheDocument();
  });
});

describe('self-serve signup: payments step', () => {
  beforeEach(() => {
    h.session = confirmedSession;
    h.devSite = true;
    h.rpc.mockImplementation(async () => ({ data: true, error: null }));
  });

  async function toPayments() {
    fireEvent.change(screen.getByLabelText('Studio name'), { target: { value: 'Harbour Yoga' } });
    next();
    await screen.findByText('What kind of business is it?');
    next();
    await screen.findByText('How will clients pay you?');
  }

  async function finish(onReview?: () => void) {
    next();
    next();
    fireEvent.change(screen.getByLabelText('Web address'), { target: { value: 'harbour-yoga' } });
    await screen.findByText('This address is available.');
    next();
    await screen.findByText('Check the details');
    onReview?.();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Create studio' }));
    await screen.findByRole('heading', { name: 'Harbour Yoga is ready' });
  }

  it('cash, cheque, Bit and bank transfer are always included; the studio starts paying at the studio', async () => {
    h.invoke.mockResolvedValue({ data: { tenantId: 't-new', subdomain: 'harbour-yoga' }, error: null });
    renderPage();
    await toPayments();
    expect(screen.getByText('Always included')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'I also want to take card payments' })).not.toBeChecked();
    expect(screen.queryByText('Tax documents (receipts and invoices)')).not.toBeInTheDocument();
    // Text only, with the card steps (owner, 23 Dec 2026).
    expect(screen.getByText('Card payments and receipts powered by Takbull')).toBeInTheDocument();
    await finish();
    expect(h.invoke.mock.calls[0][1].body).toMatchObject({
      paymentProvider: 'offline', invoicingProvider: 'none', payments: { cardsWanted: false, invoicingElsewhere: false },
    });
  });

  it('the card tick and the invoicing answer are saved with the new studio, in one go', async () => {
    h.invoke.mockResolvedValue({ data: { tenantId: 't-new', subdomain: 'harbour-yoga' }, error: null });
    renderPage();
    await toPayments();
    fireEvent.click(screen.getByRole('checkbox', { name: 'I also want to take card payments' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Yes, YPay' }));
    await finish(() => {
      expect(screen.getByText('Cash, cheque, Bit and bank transfer, plus card payments')).toBeInTheDocument();
      expect(screen.getByText('Yes, YPay')).toBeInTheDocument();
    });
    expect(h.invoke.mock.calls[0][1].body).toMatchObject({
      paymentProvider: 'offline', invoicingProvider: 'ypay', payments: { cardsWanted: true, invoicingElsewhere: false },
    });
  });

  it('a business number ticks card payments, and YPay or an untick of one\'s own wins', async () => {
    h.invoke.mockResolvedValue({ data: { tenantId: 't-new', subdomain: 'harbour-yoga' }, error: null });
    renderPage();
    await toPayments();
    const number = screen.getByLabelText('Business number (optional)');
    const cards = screen.getByRole('checkbox', { name: 'I also want to take card payments' });
    fireEvent.change(number, { target: { value: '12345' } });
    expect(cards).not.toBeChecked();
    expect(screen.getByText('Check the business number: it has 8 or 9 digits.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    fireEvent.change(number, { target: { value: '512345678' } });
    expect(cards).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Yes, YPay' }));
    expect(cards).not.toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'No' }));
    expect(cards).toBeChecked();
    fireEvent.click(cards);
    expect(cards).not.toBeChecked();
    fireEvent.click(cards);
    await finish(() => expect(screen.getByText('512345678')).toBeInTheDocument());
    expect(h.invoke.mock.calls[0][1].body).toMatchObject({
      paymentProvider: 'offline', invoicingProvider: 'none', payments: { cardsWanted: true, cardsDeclined: false }, contact: { businessNumber: '512345678' },
    });
  });

  it('the business number is never kept on the device: after a reload the page asks for it again', async () => {
    const first = renderPage();
    await toPayments();
    fireEvent.change(screen.getByLabelText('Business number (optional)'), { target: { value: '512345678' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(JSON.stringify({ ...sessionStorage })).toContain('numberTyped'));
    expect(JSON.stringify({ ...sessionStorage, ...localStorage })).not.toContain('512345678');
    first.unmount();
    renderPage();
    expect(await screen.findByLabelText('Business number (optional)')).toHaveValue('');
    expect(screen.getByText(/Please type your business number again/)).toBeInTheDocument();
  });
});
