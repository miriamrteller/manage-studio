/**
 * The email box beside "Try it free" (29 Dec 2026): every email left on opalswift.com, or typed
 * for the sign-up link, is one lead in HQ that moves on (left an email, asked for the link, on
 * free trial, won), and only a tick for news lets OpalSwift write later.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { addTrialLead, markTrialLeadWon, recordSignupLead, SIGNUP_LEADS_PER_HOUR, type SignupLeadInput } from '../../../../supabase/functions/_shared/platform-hq-leads';
import { leadsWhoAgreedToNews } from '../../../../supabase/functions/_shared/crm-contract/lead-marketing-consent';
import { leadInterestText } from '@shared/leadForm';
import { campaignText, FOUNDER_NEWS_CONSENT_VERSION, FOUNDER_NEWS_CONSENT_WORDING, NEWS_CONSENT_VERSION, NEWS_CONSENT_WORDING, newsConsentInUrl, signupLeadAnswer, signupLeadMovesOn, siteCampaign } from '@shared/signupLead';

const HQ = '00000000-0000-4000-8000-0000000000f0';
const STUDIO = '00000000-0000-4000-8000-0000000000aa';
type Rows = Array<Record<string, unknown>>;

let alerts: Array<{ to: string; subject: string }>;
let lastAlert = '';
beforeEach(() => {
  alerts = [];
  const env: Record<string, string> = { RESEND_API_KEY: 'k', NOTIFICATION_FROM_EMAIL: 'OpalSwift <no-reply@opalswift.com>', APP_ROOT_DOMAIN: 'opalswift.com', PLATFORM_EMAIL_DOMAIN: 'opalswift.com' };
  vi.stubGlobal('Deno', { env: { get: (k: string) => env[k] } });
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body) as { to: string[]; subject: string; html: string };
    lastAlert = body.html;
    alerts.push({ to: body.to[0], subject: body.subject });
    return new Response('{"id":"m"}');
  });
});
afterEach(() => vi.unstubAllGlobals());

function seed(leads: Rows = []) {
  const fake = makeFakeSupabase({
    tenants: [{ id: HQ, subdomain: 'hq', name: 'OpalSwift', language_default: 'en', contact_email: 'hello@opalswift.com', from_email: null }],
    leads,
    platform_hq_leads: [],
    consent_records: [],
    notification_log: [],
  } as Record<string, Rows>);
  // The team's own staff lists (enquiryUsesStudioEmail): nobody in them.
  const nobody = { select: () => nobody, eq: () => nobody, not: () => nobody, overlaps: () => nobody, then: (r: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(r) };
  const { from } = fake.client;
  (fake.client as { from: unknown }).from = (table: string) => (table === 'user_profiles' || table === 'staff' ? nobody : from(table));
  return fake;
}
const visitor: SignupLeadInput = { email: 'Maya@Example.com', step: 'email', page: 'home', language: 'en', consent: null };
const ticked = { language: 'en' as const, ip: '203.0.113.7', userAgent: 'Phone' };
const trial = { studioTenantId: STUDIO, studioName: 'Maya Dance', subdomain: 'maya', ownerName: 'Maya Marlow', email: 'maya@example.com', trialEndsAt: '2027-01-12T10:00:00.000Z' };
const interest = (row: Record<string, unknown>, lang: 'en' | 'he' = 'en') => leadInterestText(row as never, lang);

describe('one person is one lead', () => {
  it('left an email, asked for the link, opened a studio, paid: the same lead moves on', async () => {
    const { client, db } = seed();
    expect(await recordSignupLead(client as never, visitor)).toBe('created');
    const row = db.tables.leads[0];
    expect(row).toMatchObject({ tenant_id: HQ, email: 'maya@example.com', name: 'maya', stage: 'new', channel: 'website', campaign: 'site:home', language: 'en', marketing_consent: false });
    expect(interest(row)).toBe('Free trial: left an email');
    expect(interest(row, 'he')).toBe('ניסיון חינם: השאירו אימייל');
    expect(campaignText(row.campaign as string, 'he')).toBe('דף הבית');

    expect(await recordSignupLead(client as never, { ...visitor, step: 'link', name: 'Maya Marlow', page: 'signup' })).toBe('updated');
    expect(row).toMatchObject({ name: 'Maya Marlow', campaign: 'site:home' });
    expect(interest(row)).toBe('Free trial: asked for the sign-up link');

    await addTrialLead(client as never, trial);
    expect(row).toMatchObject({ stage: 'trial_booked', company: 'Maya Dance' });
    expect(interest(row)).toBe('Free trial: studio open until 12 January');
    expect(interest(row, 'he')).toBe('ניסיון חינם: הסטודיו פתוח עד 12 בינואר');
    expect(db.tables.platform_hq_leads).toEqual([expect.objectContaining({ tenant_id: STUDIO, lead_id: row.id })]);

    await markTrialLeadWon(client as never, STUDIO);
    expect(row.stage).toBe('won');
    expect(db.tables.leads).toHaveLength(1);
    // HQ hears about a new person, and again when their studio opens (#1219), not at every step:
    // the box and the link are one visit.
    expect(alerts).toEqual([
      { to: 'hello@opalswift.com', subject: 'New lead: maya' },
      { to: 'hello@opalswift.com', subject: 'Studio opened: Maya Marlow' },
    ]);
  });

  it('never goes backwards, and never swaps a real name for one guessed from the address', async () => {
    const { client, db } = seed();
    await recordSignupLead(client as never, { ...visitor, step: 'link', name: 'Maya Marlow' });
    await recordSignupLead(client as never, visitor);
    expect(db.tables.leads[0].name).toBe('Maya Marlow');
    expect(interest(db.tables.leads[0])).toBe('Free trial: asked for the sign-up link');
  });

  it('hq-contact-then-signup-two-leads: a contact-form enquiry that opens a studio stays one lead, with its message and note', async () => {
    const { client, db } = seed([
      { id: 'l1', tenant_id: HQ, email: 'Maya@example.com', name: 'Maya', stage: 'contacted', note: 'Called on Monday', last_communication_note: 'Do you do dance?', marketing_consent: true, answers: { goal: { value: 'x' } }, next_follow_up_at: '2027-01-02' },
    ]);
    await addTrialLead(client as never, trial);
    await addTrialLead(client as never, trial);
    expect(db.tables.leads).toHaveLength(1);
    expect(db.tables.leads[0]).toMatchObject({
      name: 'Maya Marlow', stage: 'trial_booked', last_communication_note: 'Do you do dance?', marketing_consent: true, next_follow_up_at: '2027-01-02',
      note: 'Called on Monday\nFree trial: maya.opalswift.com, ends 2027-01-12',
    });
    expect((db.tables.leads[0].answers as Record<string, unknown>).goal).toBeTruthy();
    expect(alerts).toEqual([{ to: 'hello@opalswift.com', subject: 'Studio opened: Maya Marlow' }]);
    expect(lastAlert).toContain('opened their studio and started the free trial');
    expect(lastAlert).toContain('maya.opalswift.com');
  });

  it("a second studio of the same person is its own lead: the first studio's lead is left alone", async () => {
    const { client, db } = seed();
    await addTrialLead(client as never, trial);
    await addTrialLead(client as never, { ...trial, studioTenantId: 'other', studioName: 'Maya Yoga' });
    expect(db.tables.leads.map((l) => l.company)).toEqual(['Maya Dance', 'Maya Yoga']);
  });
});

describe('HQ hears about everyone who presses Try it free', () => {
  const known = { id: 'l1', tenant_id: HQ, email: 'maya@example.com', name: 'Maya Marlow', stage: 'contacted', answers: null, created_at: '2026-12-01' };
  const subjects = () => alerts.map((a) => a.subject);
  afterEach(() => vi.useRealTimers());

  it('a brand new address: "New lead", to HQ, written in its Notifications', async () => {
    const { client, db } = seed();
    await recordSignupLead(client as never, visitor);
    expect(alerts).toEqual([{ to: 'hello@opalswift.com', subject: 'New lead: maya' }]);
    expect(db.tables.notification_log).toEqual([expect.objectContaining({ tenant_id: HQ, template_name: 'crm_new_lead', recipient_email: 'hello@opalswift.com', status: 'sent', external_msg_id: 'm' })]);
  });

  it('known-lead-came-back-no-alert: someone HQ already has, once a day however often they press', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T08:00:00Z') });
    const { client } = seed([{ ...known }]);
    await recordSignupLead(client as never, visitor);
    await recordSignupLead(client as never, visitor);
    await recordSignupLead(client as never, { ...visitor, step: 'link', name: 'Maya Marlow' });
    expect(subjects()).toEqual(['Lead came back: Maya Marlow']);
    expect(lastAlert).toContain('Someone already in your leads came back about the free trial (OpalSwift).');
    // Still 31 December in London, already the next day in Israel.
    vi.setSystemTime(new Date('2026-12-31T22:30:00Z'));
    await recordSignupLead(client as never, visitor);
    expect(subjects()).toEqual(['Lead came back: Maya Marlow', 'Lead came back: Maya Marlow']);
  });

  it('in Hebrew when HQ works in Hebrew', async () => {
    const { client, db } = seed([{ ...known }]);
    db.tables.tenants[0].language_default = 'he';
    await recordSignupLead(client as never, visitor);
    expect(subjects()).toEqual(['ליד חזר: Maya Marlow']);
    expect(lastAlert).toContain('ליד שכבר נמצא ברשימה חזר בעניין הניסיון החינם (OpalSwift).');
  });

  it('an alert that could not go shows as failed, and the next press tries again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { client, db } = seed([{ ...known }]);
    const works = globalThis.fetch;
    vi.stubGlobal('fetch', async () => new Response('{"message":"no such key"}', { status: 401 }));
    expect(await recordSignupLead(client as never, visitor)).toBe('updated');
    expect(db.tables.notification_log).toEqual([expect.objectContaining({ status: 'failed', failure_reason: expect.stringContaining('401') })]);
    vi.stubGlobal('fetch', works);
    await recordSignupLead(client as never, visitor);
    expect(subjects()).toEqual(['Lead came back: Maya Marlow']);
    expect(db.tables.notification_log.map((r) => r.status)).toEqual(['failed', 'sent']);
  });

  it('when the mail service gives no answer the alert may have gone, so it is not sent twice', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { client, db } = seed([{ ...known }]);
    const works = globalThis.fetch;
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 503 }));
    await recordSignupLead(client as never, visitor);
    vi.stubGlobal('fetch', works);
    await recordSignupLead(client as never, visitor);
    expect(alerts).toEqual([]);
    expect(db.tables.notification_log).toEqual([expect.objectContaining({ status: 'pending', failure_reason: expect.any(String) })]);
  });
});

describe('the tick for news', () => {
  it('keeps the exact words, their version and where they came from, once', async () => {
    const { client, db } = seed();
    await recordSignupLead(client as never, { ...visitor, consent: ticked });
    await recordSignupLead(client as never, { ...visitor, step: 'link', consent: { language: 'he', ip: null, userAgent: null } });
    expect(db.tables.consent_records).toEqual([
      expect.objectContaining({ lead_id: db.tables.leads[0].id, kind: 'marketing_email', granted: true, source: 'signup', wording: NEWS_CONSENT_WORDING.en, wording_version: NEWS_CONSENT_VERSION, ip_address: '203.0.113.7' }),
    ]);
    expect(db.tables.leads[0].marketing_consent).toBe(true);
  });

  it('no tick records nothing: it is neither a yes nor a no', async () => {
    const { client, db } = seed();
    await recordSignupLead(client as never, visitor);
    expect(db.tables.consent_records).toEqual([]);
    expect(db.tables.leads[0].marketing_consent).toBe(false);
  });

  it("a tick typed on the website never undoes a person's own stop", async () => {
    const { client, db } = seed();
    await recordSignupLead(client as never, { ...visitor, consent: ticked });
    db.tables.consent_records.push({ id: 'z', tenant_id: HQ, lead_id: db.tables.leads[0].id, kind: 'marketing_email', granted: false, source: 'unsubscribe', created_at: '2099-01-01' });
    await recordSignupLead(client as never, { ...visitor, consent: ticked });
    expect(db.tables.consent_records).toHaveLength(2);
    expect((await leadsWhoAgreedToNews(client as never, HQ, [visitor.email])).size).toBe(0);
  });

  it("a later stop wins over the tick, also when the same email has another lead", async () => {
    const { client } = makeFakeSupabase({
      leads: [
        { id: 'a', tenant_id: HQ, email: 'yes@example.com' },
        { id: 'b', tenant_id: HQ, email: 'stopped@example.com' },
        { id: 'c', tenant_id: HQ, email: 'Twice@example.com' },
        { id: 'd', tenant_id: HQ, email: 'twice@example.com' },
        { id: 'e', tenant_id: HQ, email: 'never@example.com' },
      ],
      consent_records: [
        { tenant_id: HQ, lead_id: 'a', kind: 'marketing_email', granted: true, created_at: '2026-12-29' },
        { tenant_id: HQ, lead_id: 'b', kind: 'marketing_email', granted: true, created_at: '2026-12-29' },
        { tenant_id: HQ, lead_id: 'b', kind: 'marketing_email', granted: false, created_at: '2026-12-30' },
        { tenant_id: HQ, lead_id: 'c', kind: 'marketing_email', granted: false, created_at: '2026-12-29' },
        { tenant_id: HQ, lead_id: 'd', kind: 'marketing_email', granted: true, created_at: '2026-12-30' },
      ],
    });
    const agreed = await leadsWhoAgreedToNews(client as never, HQ, ['Yes@Example.com', 'stopped@example.com', 'Twice@example.com', 'never@example.com']);
    expect([...agreed]).toEqual([['yes@example.com', 'a']]);
  });
});

describe('the founders page', () => {
  const typed: SignupLeadInput = { ...visitor, page: 'founders', founder: { phone: null, finished: false } };
  const finished: SignupLeadInput = { ...typed, name: 'Maya Marlow', founder: { phone: '050-0000000', finished: true } };

  it('the typed email is saved at once; finishing adds the name and phone to the same lead and tells HQ', async () => {
    const { client, db } = seed();
    await recordSignupLead(client as never, typed);
    const row = db.tables.leads[0];
    expect(row).toMatchObject({ name: 'maya', phone: null, campaign: 'site:founders', marketing_consent: false });
    expect(interest(row)).toBe("Founders page: left an email, didn't finish");
    expect(db.tables.consent_records).toEqual([]);

    await recordSignupLead(client as never, { ...finished, consent: ticked });
    expect(db.tables.leads).toHaveLength(1);
    expect(row).toMatchObject({ name: 'Maya Marlow', phone: '050-0000000' });
    expect(interest(row)).toBe('Founders page: signed up and agreed to the privacy policy');
    expect(db.tables.consent_records).toEqual([expect.objectContaining({ wording: FOUNDER_NEWS_CONSENT_WORDING.en, wording_version: FOUNDER_NEWS_CONSENT_VERSION })]);
    expect(alerts.map((a) => a.subject)).toEqual(['New lead: maya', 'New lead: Maya Marlow']);
    expect(lastAlert).toContain('050-0000000');
  });

  it('a second press, or typing the email again, changes nothing and sends no more alerts', async () => {
    const { client, db } = seed();
    await recordSignupLead(client as never, typed);
    await recordSignupLead(client as never, finished);
    await recordSignupLead(client as never, finished);
    await recordSignupLead(client as never, typed);
    expect(db.tables.leads).toHaveLength(1);
    expect(interest(db.tables.leads[0])).toContain('signed up');
    expect(db.tables.leads[0].phone).toBe('050-0000000');
    expect(alerts).toHaveLength(2);
  });
});

describe('what never becomes a lead', () => {
  it("the team's own address, and spam", async () => {
    const { client, db } = seed();
    expect(await recordSignupLead(client as never, { ...visitor, email: 'someone@opalswift.com' })).toBe('own_email');
    expect(await recordSignupLead(client as never, { ...visitor, email: 'x@search-opalswift.com' })).toBe('spam');
    expect(await recordSignupLead(client as never, { ...visitor, name: 'www.cheap-links.com' })).toBe('spam');
    expect(db.tables.leads).toEqual([]);
  });

  it('a flood stops at the hourly limit; someone already known still moves on', async () => {
    const now = new Date().toISOString();
    const many = Array.from({ length: SIGNUP_LEADS_PER_HOUR }, (_, i) => ({ id: `s${i}`, tenant_id: HQ, email: `p${i}@example.com`, name: 'p', source_ref: `signup:${i}`, created_at: now }));
    const { client, db } = seed(many);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await recordSignupLead(client as never, visitor)).toBe('busy');
    expect(await recordSignupLead(client as never, { ...visitor, email: 'p3@example.com', step: 'link' })).toBe('updated');
    expect(db.tables.leads).toHaveLength(SIGNUP_LEADS_PER_HOUR);
  });
});

describe('shared words', () => {
  it('steps only move forward', () => {
    const at = (step: 'email' | 'link' | 'studio') => ({ opalswift_trial: signupLeadAnswer(step) });
    expect(signupLeadMovesOn(null, 'email')).toBe(true);
    expect(signupLeadMovesOn(at('email'), 'link')).toBe(true);
    expect(signupLeadMovesOn(at('link'), 'link')).toBe(false);
    expect(signupLeadMovesOn(at('studio'), 'email')).toBe(false);
  });
  it('pages are named; anything else is left as typed or left out', () => {
    expect(siteCampaign('Dance-Teacher')).toBe('site:dance-teacher');
    expect(siteCampaign('constructor')).toBeNull();
    expect(siteCampaign('<b>')).toBeNull();
    expect(campaignText('site:dance-teacher', 'en')).toBe('Dance teachers page');
    expect(campaignText('site:gone', 'en')).toBe('site:gone');
    expect(campaignText('january-flyer', 'en')).toBe('january-flyer');
  });
  it('the tick on a link is read only when it is a real language', () => {
    expect(newsConsentInUrl('https://app.opalswift.com/create-studio?news=he')).toBe('he');
    expect(newsConsentInUrl('https://app.opalswift.com/create-studio?news=1')).toBeNull();
    expect(newsConsentInUrl('https://app.opalswift.com/create-studio')).toBeNull();
    expect(newsConsentInUrl('nonsense')).toBeNull();
  });
});
