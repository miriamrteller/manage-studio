/**
 * English-only server messages are shown in the person's language (EN + HE).
 * Run: pnpm -C apps/web test server-messages-hebrew
 */
import { describe, it, expect } from 'vitest';
import { friendlyError } from '@/lib/userError';
import { SERVER_MESSAGES } from '@/lib/serverMessages';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';

const t = (key: string) => key;

describe('server messages', () => {
  it.each([
    ['Job is cancelled', 'errors.server.shoot_cancelled'],
    ['Contract already signed', 'errors.server.contract_already_signed'],
    ['Person already enrolled in this class for this term', 'errors.server.already_enrolled'],
    ['Please wait before sending another card link for this enrolment.', 'errors.server.wait_before_resend'],
    ['Too many waiver links sent recently. Please try again shortly.', 'errors.server.wait_before_resend'],
    ['Template version mismatch — please reload and re-sign', 'errors.server.form_updated'],
    ['Hold expired', 'errors.server.reservation_expired'],
    ['Shoot not found', 'errors.server.not_found'],
    ['Payment not found for document', 'errors.server.not_found'],
    ['Could not cancel the shoot', 'errors.server.cancel_shoot_failed'],
    ['Failed to send', 'errors.server.send_failed'],
  ])('%s -> %s', (raw, key) => {
    expect(friendlyError(new Error(raw), t)).toBe(key);
  });

  it('maps access and sign-in problems to the shared messages', () => {
    expect(friendlyError(new Error('Unauthorized'), t)).toBe('errors.forbidden');
    expect(friendlyError(new Error('Admin access required'), t)).toBe('errors.forbidden');
    expect(friendlyError(new Error('Missing authorization'), t)).toBe('errors.signed_out');
    expect(friendlyError(new Error('Too many verification attempts. Try again later.'), t)).toBe('errors.rate_limited_generic');
  });

  it('never shows developer wording from the server', () => {
    for (const raw of ['Tenant mismatch', 'Engagement is not payable', 'Invalid request body', 'Method not allowed', 'APP_URL is not configured on the server', 'Internal error', 'Token email mismatch']) {
      expect(friendlyError(new Error(raw), t, 'fallback')).toBe('fallback');
    }
  });

  it('has every server message in English and Hebrew', () => {
    const enServer = (en.errors as unknown as { server: Record<string, string> }).server;
    const heServer = (he.errors as unknown as { server: Record<string, string> }).server;
    for (const [, key] of SERVER_MESSAGES) {
      const name = key.replace('errors.server.', '');
      expect(enServer[name], key).toBeTruthy();
      expect(heServer[name], key).toMatch(/[֐-׿]/);
    }
  });
});
