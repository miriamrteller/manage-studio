/**
 * A new family or adult signing up for a class in the example studios, signed in or not:
 * the visitor adds a child, pays with the pretend card, and the studio sees them. Each
 * handler follows the server code it stands in for (named on it).
 */
import { fitsAgeBand, parseLocalDate } from '@shared/age';
import { DemoRpcError, insertRow, type DemoContext, type FunctionHandler, type Row, type RpcHandler } from './fakeSupabase';
import { ensureBillingAccount } from './dance';
import { contractToken } from './functions';
import { sendToOutbox } from './outbox';
import { canRead } from './rls';

function rows(ctx: DemoContext, table: string): Row[] {
  return ctx.db[table] ?? (ctx.db[table] = []);
}

const text = (value: unknown) => String(value ?? '').trim();
const emailOf = (value: unknown) => text(value).toLowerCase();

function studio(ctx: DemoContext, subdomain: unknown): Row {
  const tenant = rows(ctx, 'tenants').find((t) => t.subdomain === text(subdomain));
  if (!tenant) throw new DemoRpcError('Tenant not found');
  return tenant;
}

function personByEmail(ctx: DemoContext, tenant: Row, email: string): Row | undefined {
  return email ? rows(ctx, 'people').find((p) => p.tenant_id === tenant.id && emailOf(p.email) === email) : undefined;
}

function personIn(ctx: DemoContext, tenant: Row, personId: unknown): Row {
  const person = rows(ctx, 'people').find((p) => p.id === personId && p.tenant_id === tenant.id);
  if (!person) throw new DemoRpcError('Person not found');
  return person;
}

function required(value: unknown, message: string): string {
  const v = text(value);
  if (!v) throw new DemoRpcError(message);
  return v;
}

/** The family a grown-up pays for: their account, with them as its account holder. */
function newFamily(ctx: DemoContext, tenant: Row, guardian: Row): Row {
  const account = insertRow(ctx, 'accounts', { tenant_id: tenant.id, name: `${text(guardian.name)} family`, person_id: guardian.id });
  insertRow(ctx, 'account_members', { tenant_id: tenant.id, account_id: account.id, person_id: guardian.id, role: 'account_holder' });
  return account;
}

/** _shared/known-email-enrolment.ts findOrCreatePendingPlace: one place per child, class and term. */
function findOrCreatePlace(ctx: DemoContext, tenant: Row, input: { personId: unknown; offeringId: unknown; seasonId: unknown }): Row {
  const existing = rows(ctx, 'engagements').find(
    (e) => e.person_id === input.personId && e.offering_id === input.offeringId && e.season_id === input.seasonId,
  );
  if (existing) return existing;
  return insertRow(ctx, 'engagements', {
    tenant_id: tenant.id, person_id: input.personId, offering_id: input.offeringId, season_id: input.seasonId,
    billing_account_id: ensureBillingAccount(ctx, String(input.personId)), status: 'pending_payment',
  });
}

/** Where a family's emails go: the account holder's address, else the person's own. */
function emailFor(ctx: DemoContext, person: Row): string {
  const holderId = person.account_id
    ? rows(ctx, 'account_members').find((m) => m.account_id === person.account_id && m.role === 'account_holder')?.person_id
    : undefined;
  return emailOf(rows(ctx, 'people').find((p) => p.id === holderId)?.email) || emailOf(person.email);
}

/** 20260608002200_admin_enrolment_rpcs.sql: a place outside the class's ages, for the studio to decide. */
function askForAgeReview(ctx: DemoContext, tenant: Row, person: Row, args: Row): Row {
  const note = text(args.p_note);
  if (note.length < 10 || note.length > 1000) throw new DemoRpcError('INVALID_NOTE');
  const offering = rows(ctx, 'offerings').find((o) => o.id === args.p_offering_id && o.tenant_id === tenant.id);
  if (!offering) throw new DemoRpcError('Offering not found');
  const season = rows(ctx, 'seasons').find((s) => s.id === offering.season_id);
  const start = season?.start_date ? parseLocalDate(String(season.start_date)) : null;
  const band = { min_age: offering.min_age as number | null, max_age: offering.max_age as number | null };
  if (!start || fitsAgeBand(person.date_of_birth as string | null, band, start) !== false) throw new DemoRpcError('AGE_ELIGIBLE');
  const taken = rows(ctx, 'engagements').some(
    (e) => e.person_id === person.id && e.offering_id === offering.id && e.season_id === args.p_season_id &&
      !['cancelled', 'withdrawn'].includes(String(e.status)),
  );
  if (taken) throw new DemoRpcError('Duplicate engagement');
  const place = insertRow(ctx, 'engagements', {
    tenant_id: tenant.id, person_id: person.id, offering_id: offering.id, season_id: args.p_season_id,
    billing_account_id: ensureBillingAccount(ctx, String(person.id)), status: 'admin_review', age_review_note: note,
  });
  return { engagementId: place.id };
}

export const guestEnrolmentRpcs: Record<string, RpcHandler> = {
  /** The four below: 20261222090330_guest_enrolment_limits.sql (its hourly limits don't apply here). */
  guest_enrolment_check_email: (args, ctx) => ({
    registered: Boolean(personByEmail(ctx, studio(ctx, args.p_subdomain), emailOf(args.p_email))),
  }),

  guest_enrolment_create_family: (args, ctx) => {
    const tenant = studio(ctx, args.p_subdomain);
    const guardianName = required(args.p_guardian_name, 'Guardian name is required');
    const email = emailOf(required(args.p_guardian_email, 'Guardian email is required'));
    const studentName = required(args.p_student_name, 'Student name is required');
    const dob = required(args.p_student_dob, 'Student date of birth is required');
    if (personByEmail(ctx, tenant, email)) throw new DemoRpcError('EXISTING_EMAIL');
    const guardian = insertRow(ctx, 'people', {
      tenant_id: tenant.id, name: guardianName, email, emergency_contact_phone: text(args.p_guardian_phone) || null,
    });
    const account = newFamily(ctx, tenant, guardian);
    const student = insertRow(ctx, 'people', { tenant_id: tenant.id, name: studentName, date_of_birth: dob, account_id: account.id });
    return { accountId: account.id, guardianPersonId: guardian.id, studentPersonId: student.id, guardianEmail: email };
  },

  guest_enrolment_create_adult: (args, ctx) => {
    const tenant = studio(ctx, args.p_subdomain);
    const name = required(args.p_name, 'Name is required');
    const email = emailOf(required(args.p_email, 'Email is required'));
    if (personByEmail(ctx, tenant, email)) throw new DemoRpcError('EXISTING_EMAIL');
    const person = insertRow(ctx, 'people', {
      tenant_id: tenant.id, name, email, emergency_contact_phone: text(args.p_phone) || null, date_of_birth: args.p_date_of_birth ?? null,
    });
    return { personId: person.id, email };
  },

  guest_enrolment_request_age_review: (args, ctx) => {
    const tenant = studio(ctx, args.p_subdomain);
    return askForAgeReview(ctx, tenant, personIn(ctx, tenant, args.p_student_person_id), args);
  },

  request_age_review_engagement: (args, ctx) => {
    if (!ctx.user) throw new DemoRpcError('Authentication required');
    const tenant = rows(ctx, 'tenants')[0];
    const person = personIn(ctx, tenant, args.p_person_id);
    if (!canRead('people', person, ctx)) throw new DemoRpcError('Not allowed to enrol this person');
    return askForAgeReview(ctx, tenant, person, args);
  },
};

export const guestEnrolmentFunctions: Record<string, FunctionHandler> = {
  /** functions/create-enrolment-intake, the two actions the app uses. */
  'create-enrolment-intake': (body, ctx) => {
    const tenant = studio(ctx, body.tenantSubdomain);
    if (body.action === 'create_engagement') {
      const person = personIn(ctx, tenant, body.studentPersonId);
      if (!emailFor(ctx, person)) throw new DemoRpcError('No email available for enrolment token');
      const place = findOrCreatePlace(ctx, tenant, { personId: person.id, offeringId: body.offeringId, seasonId: body.seasonId });
      return { engagementId: place.id, enrolmentToken: contractToken(String(place.id)) };
    }
    if (body.action === 'continue_known_email') {
      emailPayLink(ctx, tenant, body);
      return { ok: true }; // Always the same answer: whoever typed the email learns nothing.
    }
    throw new DemoRpcError('Invalid action');
  },
};

/** _shared/known-email-enrolment.ts continueWithKnownEmail: the payment link goes to that email. */
function emailPayLink(ctx: DemoContext, tenant: Row, body: Row): void {
  const holder = personByEmail(ctx, tenant, emailOf(body.email));
  const offering = rows(ctx, 'offerings').find((o) => o.id === body.offeringId);
  if (!holder || !offering) return;
  let person = holder;
  const student = body.student as { name: string; dateOfBirth: string } | null | undefined;
  if (student) {
    const owned = rows(ctx, 'account_members').find((m) => m.person_id === holder.id && m.role === 'account_holder');
    const accountId = owned?.account_id ?? newFamily(ctx, tenant, holder).id;
    const same = (p: Row) => text(p.name).toLowerCase() === text(student.name).toLowerCase() && p.date_of_birth === student.dateOfBirth;
    person =
      rows(ctx, 'people').find((p) => p.account_id === accountId && p.id !== holder.id && same(p)) ??
      insertRow(ctx, 'people', { tenant_id: tenant.id, name: text(student.name), date_of_birth: student.dateOfBirth, account_id: accountId });
  }
  const place = findOrCreatePlace(ctx, tenant, { personId: person.id, offeringId: offering.id, seasonId: body.seasonId });
  if (place.status !== 'pending_payment') return;
  const id = String(place.id);
  sendToOutbox({
    to: String(holder.email),
    subject: `Complete enrolment: ${String(offering.name)}`,
    body: `Hi ${String(holder.name)}, here is the link to pay for ${String(person.name)}'s place in ${String(offering.name)}.`,
    link: { label: 'Complete enrolment', href: `#/enrol/pay/${encodeURIComponent(id)}?t=${encodeURIComponent(contractToken(id))}` },
  });
}
