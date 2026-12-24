// @vitest-environment jsdom
/**
 * Bug 24 Dec 2026: a guest signed up for a class, the payment page was slow, they reloaded and
 * tried again, and were told "we found an account with this email, sign in" instead of being
 * let through to payment. Owner rule: nothing may block a client from paying.
 *
 * - The same browser carries on with the record it made: on to payment, no sign-in.
 * - Any other browser gets "Email me my payment link" (the link goes to that email only, so
 *   nothing about the studio's records reaches whoever typed it). "Sign in" stays too.
 * Run: pnpm -C apps/web test known-email-never-blocks-payment
 * All names and addresses are made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Tenant } from '@shared/schemas';
import { matchExistingChild } from '../../../../supabase/functions/_shared/known-email-match.ts';

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  invoke: vi.fn(),
}));
vi.mock('@/lib/supabase', () => ({
  supabase: { rpc: h.rpc, functions: { invoke: h.invoke } },
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));

import { EnrolmentIntakeService, ExistingEmailError } from '@/features/enrolment/intakeService';
import { GuestExistingAccountPrompt } from '@/features/enrolment/components/GuestExistingAccountPrompt';
import { localStore } from '@/lib/browserStorage';

const tenant = { id: 'tenant-1', subdomain: 'demo' } as Tenant;
const family = {
  guardian: { name: 'Dana Parent', email: 'Dana@Example.test' },
  student: { name: 'Noa', dateOfBirth: '2018-03-04' },
};
const created = {
  accountId: 'acc-1',
  guardianPersonId: 'g-1',
  studentPersonId: 's-1',
  guardianEmail: 'dana@example.test',
};
const existingEmail = { data: null, error: { message: 'EXISTING_EMAIL' } };

beforeEach(() => {
  h.rpc.mockReset();
  h.invoke.mockReset();
  for (const k of localStore.keys()) localStore.removeItem(k);
});
afterEach(cleanup);

describe('a returning guest is never stopped before payment', () => {
  it('a second try from the same browser carries on with the same family', async () => {
    h.rpc.mockResolvedValueOnce({ data: created, error: null });
    await expect(EnrolmentIntakeService.createGuestFamily(tenant, family)).resolves.toEqual(created);

    h.rpc.mockResolvedValueOnce(existingEmail);
    const again = await EnrolmentIntakeService.createGuestFamily(tenant, {
      ...family,
      student: { name: ' noa ', dateOfBirth: '2018-03-04' },
    });
    expect(again.studentPersonId).toBe('s-1');
    expect(again.accountId).toBe('acc-1');
  });

  it('the email check lets that browser through instead of asking it to sign in', async () => {
    h.rpc.mockResolvedValueOnce({ data: created, error: null });
    await EnrolmentIntakeService.createGuestFamily(tenant, family);

    h.rpc.mockResolvedValueOnce({ data: { registered: true }, error: null });
    await expect(EnrolmentIntakeService.checkGuestEmailRegistered(tenant, 'dana@example.test')).resolves.toBe(false);
  });

  it('a browser that did not make the record learns nothing and is offered the emailed link', async () => {
    h.rpc.mockResolvedValueOnce({ data: { registered: true }, error: null });
    await expect(EnrolmentIntakeService.checkGuestEmailRegistered(tenant, 'dana@example.test')).resolves.toBe(true);

    h.rpc.mockResolvedValueOnce(existingEmail);
    await expect(EnrolmentIntakeService.createGuestFamily(tenant, family)).rejects.toBeInstanceOf(ExistingEmailError);
  });

  it('a different child from the same browser is not merged into the saved one', async () => {
    h.rpc.mockResolvedValueOnce({ data: created, error: null });
    await EnrolmentIntakeService.createGuestFamily(tenant, family);
    h.rpc.mockResolvedValueOnce(existingEmail);
    await expect(
      EnrolmentIntakeService.createGuestFamily(tenant, { ...family, student: { name: 'Ari', dateOfBirth: '2016-01-01' } }),
    ).rejects.toBeInstanceOf(ExistingEmailError);
  });

  it('an adult who tries again from the same browser carries on too', async () => {
    const adult = { name: 'Sam Adult', email: 'sam@example.test' };
    h.rpc.mockResolvedValueOnce({ data: { personId: 'p-9', email: 'sam@example.test' }, error: null });
    await EnrolmentIntakeService.createGuestAdult(tenant, adult);
    h.rpc.mockResolvedValueOnce(existingEmail);
    await expect(EnrolmentIntakeService.createGuestAdult(tenant, adult)).resolves.toEqual({
      personId: 'p-9',
      email: 'sam@example.test',
    });
  });

  it('"Email me my payment link" asks the server for the link, for this class, and shows nothing else', async () => {
    h.invoke.mockResolvedValueOnce({ data: { ok: true }, error: null });
    await EnrolmentIntakeService.emailPayLinkToKnownEmail(tenant, {
      email: ' Dana@Example.test ',
      student: family.student,
      offeringId: 'class-1',
      seasonId: 'term-1',
    });
    expect(h.invoke).toHaveBeenCalledWith('create-enrolment-intake', {
      body: expect.objectContaining({
        action: 'continue_known_email',
        tenantSubdomain: 'demo',
        email: 'dana@example.test',
        offeringId: 'class-1',
        seasonId: 'term-1',
        student: family.student,
      }),
    });
  });

  it('the prompt offers the emailed link first and keeps Sign in', async () => {
    const onEmailLink = vi.fn().mockResolvedValue(undefined);
    const onSignIn = vi.fn();
    render(<GuestExistingAccountPrompt onSignIn={onSignIn} onEmailLink={onEmailLink} email="dana@example.test" />);

    expect(screen.getByText('pages.enrolment.guest_sign_in_action')).toBeTruthy();
    fireEvent.click(screen.getByText('pages.enrolment.known_email_send'));
    await waitFor(() => expect(screen.getByTestId('known-email-link-sent')).toBeTruthy());
    expect(onEmailLink).toHaveBeenCalledTimes(1);
    expect(onSignIn).not.toHaveBeenCalled();
  });

  it('the server finds the same child again by name and date of birth, never a different one', () => {
    const kids = [
      { id: 'c-1', name: 'Noa  Levi', date_of_birth: '2018-03-04', account_id: 'a' },
      { id: 'c-2', name: 'Ari', date_of_birth: '2016-01-01', account_id: 'a' },
    ];
    expect(matchExistingChild(kids, { name: ' noa levi', dateOfBirth: '2018-03-04' })?.id).toBe('c-1');
    expect(matchExistingChild(kids, { name: 'Noa Levi', dateOfBirth: '2019-03-04' })).toBeNull();
    expect(matchExistingChild(kids, { name: '', dateOfBirth: '2016-01-01' })).toBeNull();
  });
});
