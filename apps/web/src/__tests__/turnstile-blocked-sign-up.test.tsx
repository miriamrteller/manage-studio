// @vitest-environment jsdom
/**
 * Bug 27 Dec 2026 (sign-up side): on a network that blocks Cloudflare's security check,
 * sign-up and the other public forms waited for a check that never came. Now each one
 * says so and still goes through: sign-up emails by our server (client-sign-in
 * "send_code"), forms with checkUnavailable for their own per-network limit.
 * Run: pnpm -C apps/web test turnstile-blocked-sign-up
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const h = vi.hoisted(() => ({
  signInWithOtp: vi.fn(async () => ({ error: null })),
  invoke: vi.fn(async () => ({ data: { ok: true }, error: null })),
}));
vi.mock('@/lib/supabase', () => ({
  supabase: { auth: { signInWithOtp: h.signInWithOtp }, functions: { invoke: h.invoke } },
}));

import { sendSelfServeConfirmation } from '@/features/self-serve/selfServeSignup';

beforeEach(() => {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...window.location, hostname: 'app.opalswift.com', origin: 'https://app.opalswift.com', search: '' },
  });
});
afterEach(() => vi.clearAllMocks());

describe('starting a studio when the check is blocked', () => {
  it('the confirmation email goes by our server as a studio sign-up', async () => {
    await sendSelfServeConfirmation({ email: 'New@B.test', firstName: 'Dana', lastName: '', language: 'he', checkUnavailable: true });
    expect(h.signInWithOtp).not.toHaveBeenCalled();
    expect(h.invoke).toHaveBeenCalledWith('client-sign-in', {
      body: expect.objectContaining({ action: 'send_code', kind: 'studio', email: 'new@b.test', first_name: 'Dana', language: 'he' }),
    });
  });

  it('with a passed check nothing changes', async () => {
    await sendSelfServeConfirmation({ email: 'n@b.test', firstName: 'D', lastName: '', language: 'en', captchaToken: 'tok', checkUnavailable: true });
    expect(h.invoke).not.toHaveBeenCalled();
    expect(h.signInWithOtp).toHaveBeenCalled();
  });
});

/**
 * Every page that shows the check must also handle it not loading. Catches the kind of
 * bug, not only this case: a new form that waits on `captcha.ready` (or a raw
 * TurnstileWidget) without an unavailable path fails here.
 */
describe('every form with the check has a way through when it is blocked', () => {
  const root = resolve(__dirname, '..');
  const files = [
    'components/shared/LoginForm.tsx',
    'pages/SignupPage.tsx',
    'pages/CreateStudioPage.tsx',
    'features/platform/components/OperatorOnboardingWizard.tsx',
    'pages/EnrolCompletePage.tsx',
    'pages/PublicShopPage.tsx',
    'features/crm/components/InquiryForm.tsx',
    'features/scheduling/components/ShootRequestForm.tsx',
    'components/shared/SetPasswordDialog.tsx',
  ];
  it.each(files)('%s', (file) => {
    const src = readFileSync(resolve(root, file), 'utf8');
    // captcha.pass() waits for the check and answers "it can't run here" by itself.
    expect(src).toMatch(/captcha\??\.unavailable|captcha\.pass\(/);
  });
});
