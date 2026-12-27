// @vitest-environment jsdom
/**
 * Bug (23 Dec 2026): a paid place kept past its form deadline (owner rule: a paid place is kept)
 * was switched to active. From then on the family's link said "already signed" or had expired,
 * and the studio could no longer see that the form was missing.
 * Now: engagements.form_missing_since marks it; the link still opens the form for that one place;
 * the studio sees "Form not signed yet" with a fresh-link button. Keep this test.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import {
  signWaiverToken,
  verifyWaiverToken,
  verifyWaiverTokenForForm,
} from '../../../../supabase/functions/_shared/waiver-token.ts';
import { EnrolmentRowActions } from '@/features/students/components/EnrolmentRowActions';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());

const ENG = '11111111-1111-4111-8111-111111111111';
const TID = '22222222-2222-4222-8222-222222222222';

function fakeService(engagement: { status: string; form_missing_since: string | null } | null) {
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => ({ data: engagement, error: null }),
  };
  return {
    rpc: async () => ({ data: 'test-secret-for-waiver-links-0123456789', error: null }),
    from: () => query,
  } as never;
}

async function expiredToken(service: never) {
  return signWaiverToken(service, { eid: ENG, tid: TID, em: 'parent@example.test', exp: Math.floor(Date.now() / 1000) - 3600 });
}

describe('the link of a kept place with the form still owed', () => {
  it('an expired link still works while the form is owed', async () => {
    const service = fakeService({ status: 'active', form_missing_since: '2026-12-23T18:00:00Z' });
    const token = await expiredToken(service);
    expect(await verifyWaiverToken(service, token)).toBeNull();
    expect((await verifyWaiverTokenForForm(service, token))?.eid).toBe(ENG);
  });

  it('an expired link stays expired once the form is signed, or for any other place', async () => {
    for (const eng of [
      { status: 'active', form_missing_since: null },
      { status: 'cancelled', form_missing_since: '2026-12-23T18:00:00Z' },
      null,
    ]) {
      const service = fakeService(eng);
      expect(await verifyWaiverTokenForForm(service, await expiredToken(service))).toBeNull();
    }
  });

  it('a forged link never works', async () => {
    const service = fakeService({ status: 'active', form_missing_since: '2026-12-23T18:00:00Z' });
    const token = await expiredToken(service);
    const [body] = token.split('.');
    expect(await verifyWaiverTokenForForm(service, `${body}.forged`)).toBeNull();
  });
});

describe('the studio sees the form is still owed', () => {
  beforeEach(async () => {
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
    await setLanguage('en');
    setTenant('dance');
  });

  const row = (formMissing: boolean) =>
    renderInApp(
      <ul>
        <EnrolmentRowActions
          className="Kita 3-5"
          status="active"
          engagementId={ENG}
          formMissing={formMissing}
          linkContext={{ studentName: 'Child Example', className: 'Kita 3-5', guardianEmail: 'parent@example.test' }}
        />
      </ul>,
    );

  it('shows "Form not signed yet" and a button to send the form', () => {
    row(true);
    expect(screen.getByText('Form not signed yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /send/i })).toBeInTheDocument();
  });

  it('shows nothing extra once the form is signed', () => {
    row(false);
    expect(screen.queryByText('Form not signed yet')).toBeNull();
  });
});
