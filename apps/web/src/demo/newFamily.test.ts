/**
 * Bug, 28 Dec 2026: in the website's dance example, adding a new child ended in "Something went
 * wrong", signed in as the example parent and signed out. Two causes, each tested here with the
 * app's own services on the example studio's in-browser database:
 *  - it kept only the columns the app sent, so the saved child failed the app's own check
 *    (PersonSchema: medical_notes, allergies… were missing, not null), and so did every later
 *    read of the family;
 *  - signing up without an account was never built for the example studios.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./seed', async () => import('./ballet/seed'));
vi.mock('@/lib/supabase', async () => import('./supabase'));

// First, as main.tsx does: the handlers it loads import app services that need it.
import { demoClient, signInAs } from './demoClient';
import { PersonSchema, type Tenant } from '@shared/schemas';
import { EnrolmentOnboardingService } from '@/features/enrolment/onboardingService';
import { EnrolmentIntakeService, ExistingEmailError } from '@/features/enrolment/intakeService';
import { completeRow, FakeSupabaseClient } from './fakeSupabase';
import { getOutbox } from './outbox';
import { NOW_COLUMNS, TABLE_DEFAULTS } from './tableDefaults.generated';
import { CLASS, CLIENT_USER_ID, DEMO_CLIENT, SEASON_ID } from './ballet/seed';

const tenant = () => demoClient.db.tenants[0] as unknown as Tenant;
const born = (years: number) => `${new Date().getFullYear() - years}-01-15`;
const place = (personId: string) => demoClient.db.engagements.find((e) => e.person_id === personId)!;
const guest = (email: string) => ({ guardian: { name: 'Dana Cohen', email, phone: '050-123-4567' }, student: { name: 'Lior Cohen', dateOfBirth: born(7) } });
const classPlace = { offeringId: CLASS.grade1Sun, seasonId: SEASON_ID };

beforeEach(() => localStorage.clear());

describe('a new child in the dance example, signed in as the parent', () => {
  it('is added to the family, and the family still loads', async () => {
    signInAs('client');
    const accountId = await EnrolmentOnboardingService.getParentAccountId(CLIENT_USER_ID);
    const child = await EnrolmentOnboardingService.createChildForAccount(tenant(), accountId, {
      student_name: 'Lior Levi',
      student_date_of_birth: born(7),
    });
    expect(child).toMatchObject({ name: 'Lior Levi', account_id: accountId, status: 'active', medical_notes: null, allergies: null });

    const { data } = await demoClient.from('people').select('*').eq('account_id', accountId);
    const family = (data as unknown[]).map((p) => PersonSchema.parse(p).name);
    expect(family).toContain('Lior Levi');
  });
});

describe('a new family in the dance example, not signed in', () => {
  beforeEach(() => signInAs('signed-out'));

  it('signs up, pays with the pretend card, and the studio sees the paid place', async () => {
    const family = await EnrolmentIntakeService.createGuestFamily(tenant(), guest('Dana@Example.com'));
    expect(family.guardianEmail).toBe('dana@example.com');
    const { engagementId, enrolmentToken } = await EnrolmentIntakeService.createGuestEngagement(tenant(), {
      studentPersonId: family.studentPersonId, ...classPlace,
    });
    const paid = await demoClient.functions.invoke('confirm-mock-payment', {
      body: { engagement_id: engagementId, enrolment_token: enrolmentToken, mock_card_number: '4580458045804580' },
    });
    expect(paid.error).toBeNull();
    expect(place(family.studentPersonId).payment_received_at).toBeTruthy();

    signInAs('admin');
    const { data } = await demoClient.from('people').select('*').in('id', [family.guardianPersonId, family.studentPersonId]);
    expect((data as unknown[]).map((p) => PersonSchema.parse(p).name).sort()).toEqual(['Dana Cohen', 'Lior Cohen']);
  });

  it('trying again finds the same place, never a second one', async () => {
    const family = await EnrolmentIntakeService.createGuestFamily(tenant(), guest('again@example.com'));
    const first = await EnrolmentIntakeService.createGuestEngagement(tenant(), { studentPersonId: family.studentPersonId, ...classPlace });
    const second = await EnrolmentIntakeService.createGuestEngagement(tenant(), { studentPersonId: family.studentPersonId, ...classPlace });
    expect(second.engagementId).toBe(first.engagementId);
  });

  it('an email the studio already has gets the payment link by (pretend) email', async () => {
    expect(await EnrolmentIntakeService.checkGuestEmailRegistered(tenant(), DEMO_CLIENT.email)).toBe(true);
    await expect(EnrolmentIntakeService.createGuestFamily(tenant(), guest(DEMO_CLIENT.email))).rejects.toBeInstanceOf(ExistingEmailError);
    const student = { name: 'Gali Levi', dateOfBirth: born(6) };
    await EnrolmentIntakeService.emailPayLinkToKnownEmail(tenant(), { email: DEMO_CLIENT.email, student, ...classPlace });
    const child = demoClient.db.people.find((p) => p.name === 'Gali Levi')!;
    const mail = getOutbox().find((m) => m.link?.href.includes(String(place(String(child.id)).id)));
    expect(mail?.to).toBe(DEMO_CLIENT.email);
  });

  it('an adult signs up for themselves', async () => {
    const adult = await EnrolmentIntakeService.createGuestAdult(tenant(), { name: 'Rina Katz', email: 'rina@example.com', dateOfBirth: born(35) });
    const { engagementId } = await EnrolmentIntakeService.createGuestEngagement(tenant(), { studentPersonId: adult.personId, ...classPlace });
    expect(place(adult.personId)).toMatchObject({ id: engagementId, status: 'pending_payment' });
  });

  it('a child outside the class ages can be sent to the studio to decide', async () => {
    const family = await EnrolmentIntakeService.createGuestFamily(tenant(), guest('ages@example.com'));
    const ask = (offeringId: string) =>
      EnrolmentIntakeService.requestGuestAgeReview(tenant(), {
        studentPersonId: family.studentPersonId, offeringId, seasonId: SEASON_ID, note: 'She has danced for four years already.',
      });
    await expect(ask(CLASS.grade1Sun)).rejects.toThrow('AGE_ELIGIBLE');
    await ask(CLASS.grade3Sun);
    expect(place(family.studentPersonId)).toMatchObject({ status: 'admin_review', offering_id: CLASS.grade3Sun });
  });
});

describe('the in-browser database keeps whole rows, as the real one does', () => {
  it('for every table, a saved row comes back with every column', async () => {
    const c = new FakeSupabaseClient({ tables: {}, rpcs: {}, functions: {} });
    const missing = await Promise.all(
      Object.entries(TABLE_DEFAULTS).map(async ([table, defaults]) => {
        const { data } = await c.from(table).insert({}).select('*').single();
        const columns = [...Object.keys(defaults), ...(NOW_COLUMNS[table] ?? [])];
        return columns.filter((column) => (data as Record<string, unknown>)[column] === undefined).map((column) => `${table}.${column}`);
      }),
    );
    expect(missing.flat()).toEqual([]);
  });

  it('a row the example data left incomplete reads as null, and keeps its own values', () => {
    const row = completeRow('people', { name: 'Noa', email: undefined, status: 'inactive' });
    expect(row).toMatchObject({ name: 'Noa', email: null, medical_notes: null, status: 'inactive' });
    expect('photo_consent' in row).toBe(false); // a default is for new rows only
  });
});
