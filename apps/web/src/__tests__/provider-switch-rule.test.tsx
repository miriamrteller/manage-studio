/**
 * Beta provider-switch rule (owner decision): a studio may only move from paying at the studio
 * with no tax documents to Grow, YPay or Invoice4U. The database enforces it
 * (supabase/tests/provider-switch); this checks the web copy of the rule.
 * Run: pnpm -C apps/web test provider-switch-rule.test.tsx
 */
import { describe, it, expect } from 'vitest';
import {
  canChoosePaymentProvider,
  isProviderSwitchBlockedError,
  paymentProviderSwitchAllowed,
} from '@shared/providerPairing';

const offlineNone = { payment: 'offline', invoicing: 'none' };

describe('paymentProviderSwitchAllowed', () => {
  it('allows only pay at the studio (no documents) to Grow, YPay or Invoice4U', () => {
    for (const to of ['grow', 'ypay', 'invoice4u']) {
      expect(paymentProviderSwitchAllowed(offlineNone, { payment: to })).toBe(true);
      expect(paymentProviderSwitchAllowed(offlineNone, { payment: to, invoicing: to })).toBe(true);
      expect(paymentProviderSwitchAllowed(offlineNone, { payment: to, invoicing: 'green_invoice' })).toBe(false);
    }
    expect(paymentProviderSwitchAllowed(offlineNone, { payment: 'icount' })).toBe(false);
    expect(paymentProviderSwitchAllowed(offlineNone, { payment: 'tranzila' })).toBe(false);
    expect(paymentProviderSwitchAllowed({ payment: 'offline', invoicing: 'ypay' }, { payment: 'grow' })).toBe(false);
  });

  it('blocks online to online and online to pay at the studio', () => {
    expect(paymentProviderSwitchAllowed({ payment: 'grow', invoicing: 'grow' }, { payment: 'ypay' })).toBe(false);
    expect(paymentProviderSwitchAllowed({ payment: 'ypay', invoicing: 'ypay' }, { payment: 'grow' })).toBe(false);
    expect(paymentProviderSwitchAllowed({ payment: 'grow', invoicing: 'none' }, { payment: 'offline' })).toBe(false);
    // Keeping the same provider is not a switch.
    expect(paymentProviderSwitchAllowed({ payment: 'grow', invoicing: 'grow' }, { payment: 'grow' })).toBe(true);
  });

  it('canChoosePaymentProvider is true only for pay at the studio with no documents', () => {
    expect(canChoosePaymentProvider({ payment_provider: 'offline', invoicing_provider: 'none' })).toBe(true);
    expect(canChoosePaymentProvider({ payment_provider: 'offline', invoicing_provider: null })).toBe(true);
    expect(canChoosePaymentProvider({ payment_provider: 'offline', invoicing_provider: 'ypay' })).toBe(false);
    expect(canChoosePaymentProvider({ payment_provider: 'grow', invoicing_provider: 'none' })).toBe(false);
  });

  it('recognises the database refusal', () => {
    expect(isProviderSwitchBlockedError({ message: 'payment_provider_switch_blocked' })).toBe(true);
    expect(isProviderSwitchBlockedError(new Error('tenant_admin role required'))).toBe(false);
    expect(isProviderSwitchBlockedError(null)).toBe(false);
  });
});
