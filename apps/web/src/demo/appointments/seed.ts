/**
 * Demo fixtures for the Appointments example studio ("Willow Skin & Beauty", a made-up
 * beauty room). Built only with VITE_DEMO_STUDIO=appointments (vite.config.ts swaps ../seed
 * for this module), so it exports the same names as the photographer seed.
 *
 * Clients book a treatment online at a free time and pay at the studio (payment_provider
 * 'offline', no tax documents). Every date is relative to page load. All people are invented.
 * Prices are ILS in agorot, near the middle of the d.co.il price list for beauty treatments
 * (https://www.d.co.il/priceList-27840/, Dec 2026): facial ₪324–648, eyebrow shaping ₪43–97,
 * brow lamination ₪200, lash lift ₪220–250, gel polish ₪65–162, spa pedicure ₪130–270,
 * full leg wax ₪87–168.
 */
import { addStudioDays, studioDate, studioDayStart } from '@shared/studioTime';
import type { Row, Tables } from '../fakeSupabase';

export const TENANT_ID = 'd2000000-0000-4000-8000-000000000001';
export const ADMIN_USER_ID = 'd2000000-0000-4000-8000-00000000a001';
export const CLIENT_USER_ID = 'd2000000-0000-4000-8000-00000000a002';
export const ADMIN_EMAIL = 'hello@willow.demo';
export const TENANT_SUBDOMAIN = 'willow';
/** Placeholder hosts shared with the photographer demo code (unused here). */
export const DEMO_GALLERY_HOST = 'https://gallery.willow.demo';
export const DEMO_INVOICE_HOST = 'https://invoices.willow.demo';
export const DEMO_CONTRACT_HOST = 'https://contracts.willow.demo';

/** Where the demo opens, and where the view switch lands: the Diary, and the client's own page. */
/** Which example studio this is (VITE_DEMO_STUDIO; the tour in tour/tours.ts goes by it). */
export const DEMO_STUDIO_ID = 'appointments';

export const DEMO_HOME = { admin: '#/admin/bookings/diary', client: '#/dashboard' } as const;

/** Labels for the demo bar's view switch. */
export const DEMO_VIEWS = {
  en: { admin: 'Studio', client: 'Client' },
  he: { admin: 'סטודיו', client: 'לקוחה' },
} as const;

const id = (n: number) => `d2000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** An instant `days` from today at hour:minute, local time of the visitor's browser. */
function at(days: number, hour = 10, minute = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

/**
 * A booking `days` from today at hour:minute studio (Israel) time, moved onto a working day:
 * Saturday goes to Sunday, and a Friday time after the 13:30 close goes to Thursday.
 */
function bookingAt(days: number, hour: number, minute: number): string {
  let date = addStudioDays(studioDate(), days);
  const dow = () => new Date(`${date}T12:00:00Z`).getUTCDay();
  if (dow() === 6) date = addStudioDays(date, 1);
  if (dow() === 5 && hour * 60 + minute > 12 * 60) date = addStudioDays(date, -1);
  return new Date(Date.parse(studioDayStart(date)) + (hour * 60 + minute) * 60_000).toISOString();
}

function addMinutes(iso: string, mins: number): string {
  return new Date(Date.parse(iso) + mins * 60_000).toISOString();
}

/** Treatment (offering) ids. */
export const SERVICE = {
  facial: id(301),
  deepFacial: id(302),
  antiAgeing: id(303),
  brows: id(304),
  browsLip: id(305),
  lamination: id(306),
  lashLift: id(307),
  gel: id(308),
  pedicure: id(309),
  legWax: id(310),
} as const;

/** [id, name, minutes, price ₪] */
const SERVICES: [string, string, number, number][] = [
  [SERVICE.facial, 'Classic facial', 60, 380],
  [SERVICE.deepFacial, 'Deep-cleansing facial', 75, 420],
  [SERVICE.antiAgeing, 'Anti-ageing facial', 75, 480],
  [SERVICE.brows, 'Eyebrow shaping', 20, 70],
  [SERVICE.browsLip, 'Eyebrows and upper lip', 30, 85],
  [SERVICE.lamination, 'Brow lamination', 45, 200],
  [SERVICE.lashLift, 'Lash lift', 60, 230],
  [SERVICE.gel, 'Gel polish (natural nails)', 45, 120],
  [SERVICE.pedicure, 'Spa pedicure', 60, 190],
  [SERVICE.legWax, 'Full leg wax', 45, 130],
];

interface ClientSpec {
  n: number;
  name: string;
  email: string;
  phone: string;
}

const CLIENTS: ClientSpec[] = [
  { n: 1, name: 'Noa Shalev', email: 'noa.shalev@example.com', phone: '052-640-1182' },
  { n: 2, name: 'Liron Azulay', email: 'liron.azulay@example.com', phone: '054-219-7730' },
  { n: 3, name: 'Shani Biton', email: 'shani.biton@example.com', phone: '050-377-5604' },
  { n: 4, name: 'Tal Mor', email: 'tal.mor@example.com', phone: '053-812-4419' },
  { n: 5, name: 'Keren Dahan', email: 'keren.dahan@example.com', phone: '058-205-3367' },
  { n: 6, name: 'Inbar Golan', email: 'inbar.golan@example.com', phone: '052-993-0821' },
  { n: 7, name: 'Hadas Levy', email: 'hadas.levy@example.com', phone: '054-460-2258' },
  { n: 8, name: 'Rotem Sasson', email: 'rotem.sasson@example.com', phone: '050-731-6640' },
];

/** The client the "Client" view signs in as. */
export const DEMO_CLIENT = CLIENTS[0];
export const personId = (n: number) => id(500 + n);
export const accountId = (n: number) => id(400 + n);
export const engagementId = (n: number) => id(700 + n);
const billingId = (n: number) => id(550 + n);

/**
 * [client, service, days from today, hour, minute, paid by]. Past bookings were paid at the
 * studio; upcoming ones are booked and paid on the day, except two paid ahead by Bit/transfer.
 * Two past ones were never paid, so "Owed to you" has something in it.
 */
const BOOKINGS: [number, string, number, number, number, 'cash' | 'bit' | 'bank_transfer' | null][] = [
  [2, SERVICE.facial, -34, 10, 0, 'cash'],
  [3, SERVICE.gel, -30, 16, 30, 'bit'],
  [4, SERVICE.lashLift, -27, 12, 0, 'cash'],
  [1, SERVICE.browsLip, -24, 18, 0, 'bit'],
  [5, SERVICE.pedicure, -20, 11, 0, 'cash'],
  [6, SERVICE.deepFacial, -16, 9, 30, 'bank_transfer'],
  [3, SERVICE.gel, -13, 17, 0, null],
  [7, SERVICE.legWax, -10, 14, 0, 'cash'],
  [8, SERVICE.antiAgeing, -6, 10, 30, 'bit'],
  [2, SERVICE.brows, -4, 18, 30, null],
  [4, SERVICE.lamination, -2, 13, 0, 'cash'],
  [1, SERVICE.facial, 2, 10, 0, null],
  [5, SERVICE.gel, 2, 16, 0, null],
  [6, SERVICE.brows, 3, 9, 0, 'bit'],
  [7, SERVICE.pedicure, 4, 12, 0, null],
  [8, SERVICE.lashLift, 6, 17, 30, 'bank_transfer'],
];

export function buildSeed(): Tables {
  const tenant: Row = {
    id: TENANT_ID,
    name: 'Willow Skin & Beauty',
    subdomain: TENANT_SUBDOMAIN,
    skin: 'beautician',
    business_preset: 'services',
    // Appointments only: clients pick a time and pay; no classes, families or projects.
    payment_flow: 'recurring',
    teaches_classes: false,
    family_accounts: false,
    client_booking: true,
    plan: 'essential',
    // Deep rose with a warm nude: the soft, warm look most beauty rooms use.
    primary_color: '#8A4F5E',
    accent_color: '#E9C9B5',
    language_default: 'en',
    // A running studio: its legal pages are filled in and published.
    legal_pages_published: true,
    lead_form: {
      presets: {
        service_interest: { enabled: true, required: false },
        preferred_date: { enabled: true, required: false },
      },
      custom: [],
    },
    country: 'IL',
    currency: 'ILS',
    phone_region: 'IL',
    font_pair: 'classic',
    logo_url: null,
    logo_dark_url: null,
    chrome_style: 'soft',
    logo_tone: null,
    logo_dark_tone: null,
    logo_autofix: true,
    labels: {},
    contact_email: ADMIN_EMAIL,
    waiver_require_otp: false,
    // Pays at the studio, no tax documents (like the dance example).
    payment_provider: 'offline',
    payment_provider_public_key: null,
    payment_provider_secret_configured: false,
    payment_provider_webhook_configured: false,
    payment_provider_updated_at: null,
    invoicing_provider: 'none',
    offline_payment_instructions:
      'Pay at the studio after your treatment (cash, Bit or bank transfer).\nאפשר לשלם בסטודיו אחרי הטיפול (מזומן, ביט או העברה בנקאית).',
    enabled_features: [
      'scheduling:calendar.view',
      'scheduling:booking.client',
      'scheduling:booking.admin',
      'finance:expenses.basic',
      'finance:reports.realtime',
      'comms:reminders.email',
      'ui:theme.beautician',
      // Ask OpalSwift, with example answers and no AI (demo/assistant.ts).
      'platform:assistant.help',
    ],
    // Questions about the studio's records are on, so its example answers show them.
    assistant_studio_data: true,
    created_at: at(-300),
  };

  const offerings: Row[] = SERVICES.map(([sid, name, mins, ils]) => ({
    id: sid, tenant_id: TENANT_ID, season_id: null, category_id: null, staff_id: null, name,
    offering_type: 'appointment', duration_mins: mins, day_of_week: null, start_time: null, end_time: null,
    min_age: null, max_age: null, max_capacity: 1, price_minor: ils * 100, setup_fee_minor: 0, currency: 'ILS',
    delivery_mode: 'scheduled', billing_mode: 'one_time', billing_interval: null, renewal_policy: 'none',
    is_public: true, status: 'active', waiver_required: false, location: 'Room 2, 5 Demo Street, Ramat Gan',
    online_booking: true, price_display: 'show', quote_request: null, cover_image_path: null,
    created_at: at(-280), updated_at: at(-280),
  }));

  const people: Row[] = [];
  const accounts: Row[] = [];
  const accountMembers: Row[] = [];
  const contactPreferences: Row[] = [];
  for (const c of CLIENTS) {
    const isDemo = c.n === DEMO_CLIENT.n;
    people.push({
      id: personId(c.n), tenant_id: TENANT_ID, account_id: accountId(c.n), name: c.name, email: c.email,
      date_of_birth: null, status: 'active', medical_notes: null,
      allergies: c.n === 6 ? 'Sensitive skin: patch test before new products.' : null,
      emergency_contact_name: null, emergency_contact_phone: c.phone, photo_consent: false, media_consent: false,
      waiver_accepted_at: null, waiver_version: null, user_profile_id: isDemo ? CLIENT_USER_ID : null,
      created_at: at(-200 + c.n * 12), updated_at: at(-200 + c.n * 12),
    });
    accounts.push({ id: accountId(c.n), tenant_id: TENANT_ID, name: c.name, person_id: personId(c.n), created_at: at(-200 + c.n * 12) });
    accountMembers.push({
      id: id(450 + c.n), tenant_id: TENANT_ID, account_id: accountId(c.n), person_id: personId(c.n),
      role: 'account_holder', user_profile_id: isDemo ? CLIENT_USER_ID : null, created_at: at(-200 + c.n * 12),
    });
    contactPreferences.push({
      id: id(600 + c.n), tenant_id: TENANT_ID, person_id: personId(c.n), account_member_id: null,
      email_opted_in: true, whatsapp_number: c.phone, whatsapp_opted_in: false, whatsapp_verified: false,
      voice_number: null, voice_opted_in: false, preferred_channel: 'email', language: c.n % 2 ? 'he' : 'en',
      created_at: at(-200), updated_at: at(-200),
    });
  }

  const billingAccounts: Row[] = CLIENTS.map((c) => ({
    id: billingId(c.n), tenant_id: TENANT_ID, account_id: accountId(c.n), person_id: null,
    business_tax_id: null, business_name: null, status: 'active', created_at: at(-200), updated_at: at(-200),
  }));

  const engagements: Row[] = [];
  const payments: Row[] = [];
  BOOKINGS.forEach(([client, serviceId, days, hour, minute, paidBy], i) => {
    const eid = engagementId(i + 1);
    const service = offerings.find((o) => o.id === serviceId)!;
    const startsAt = bookingAt(days, hour, minute);
    const endsAt = addMinutes(startsAt, Number(service.duration_mins));
    const bookedAt = at(days - 5 - (i % 4), 20);
    const paidAt = paidBy ? (days < 0 ? addMinutes(endsAt, 5) : at(-1, 19)) : null;
    engagements.push({
      id: eid, tenant_id: TENANT_ID, person_id: personId(client), offering_id: serviceId, season_id: null,
      billing_account_id: billingId(client), waiver_evidence_id: null,
      status: paidBy ? 'active' : 'pending_payment', billing_status: paidBy ? 'current' : null,
      payment_received_at: paidAt, booked_starts_at: startsAt, booked_ends_at: endsAt, scheduling_hold_id: null,
      age_review_note: null, age_at_season_start: null, waiver_deadline: null, payment_dunning_attempt_count: 0,
      created_at: bookedAt, updated_at: paidAt ?? bookedAt,
    });
    if (paidBy && paidAt) {
      const total = Number(service.price_minor);
      payments.push({
        id: id(2000 + i + 1), tenant_id: TENANT_ID, engagement_id: eid, person_id: personId(client),
        account_id: accountId(client), offering_id: serviceId, billing_account_id: billingId(client),
        total_amount_minor: total, pretax_amount_minor: total, vat_amount_minor: 0, vat_rate: 0, currency: 'ILS',
        status: 'succeeded', charge_type: 'initial', provider: 'manual', payment_method: paidBy,
        description: String(service.name), paid_at: paidAt, created_at: paidAt,
        external_document_number: null, invoice_url: null, refunded_at: null, refund_note: null,
        created_by: ADMIN_USER_ID, updated_at: paidAt,
      });
    }
  });
  // One payment from earlier today, so Finance "This month" is never empty on the 1st.
  const latest = [...payments].filter((p) => Date.parse(String(p.paid_at)) <= Date.now()).sort((a, b) => String(b.paid_at).localeCompare(String(a.paid_at)))[0];
  if (latest) {
    const midnight = new Date();
    midnight.setHours(0, 1, 0, 0);
    latest.paid_at = new Date(Math.max(midnight.getTime(), Date.now() - 2 * 3_600_000)).toISOString();
    latest.created_at = latest.paid_at;
  }

  // Sunday to Thursday 09:00–19:00, Friday 08:30–13:30 (studio time). 0 = Sunday.
  const hours: Row[] = [
    ...[0, 1, 2, 3, 4].map((d) => ({ id: id(820 + d), tenant_id: TENANT_ID, day_of_week: d, start_time: '09:00:00', end_time: '19:00:00', is_active: true })),
    { id: id(825), tenant_id: TENANT_ID, day_of_week: 5, start_time: '08:30:00', end_time: '13:30:00', is_active: true },
  ];

  return {
    tenants: [tenant],
    user_profiles: [
      {
        id: ADMIN_USER_ID, tenant_id: TENANT_ID, email: ADMIN_EMAIL, role: ['tenant_admin'], person_id: null,
        language: 'en', country: 'IL', created_at: at(-300), updated_at: at(-300),
      },
      {
        id: CLIENT_USER_ID, tenant_id: TENANT_ID, email: DEMO_CLIENT.email, role: ['account_holder'],
        person_id: personId(DEMO_CLIENT.n), language: 'en', country: 'IL', created_at: at(-150), updated_at: at(-150),
      },
    ],
    seasons: [],
    categories: [],
    staff: [],
    offerings,
    consent_templates: [],
    people,
    accounts,
    billing_accounts: billingAccounts,
    account_members: accountMembers,
    contact_preferences: contactPreferences,
    engagements,
    waiver_evidence: [],
    waiver_events: [],
    payments,
    job_payment_requests: [],
    job_details: [],
    quotes: [],
    quote_lines: [],
    leads: [],
    waitlist: [],
    expenses: [],
    expense_categories: [],
    audit_log: [],
    notification_log: [],
    tenant_automatic_emails: [],
    automatic_email_log: [],
    scheduling_holds: [],
    scheduling_blocks: [],
    tenant_scheduling_settings: [
      {
        id: id(810), tenant_id: TENANT_ID, is_booking_enabled: true, slot_duration_mins: 30, buffer_mins: 10,
        max_per_day: null, advance_notice_hrs: 12, booking_window_days: 30, hold_expiry_mins: 15,
        expiry_reminder_mins: null, late_cancel_hours: 24, retain_payment_on_penalty: false,
        created_at: at(-280), updated_at: at(-280),
      },
    ],
    tenant_scheduling_hours: hours,
  };
}
