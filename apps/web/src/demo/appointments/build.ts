/**
 * Builds the example studios that work by appointment: clients book online at a free time and
 * pay at the studio (payment_provider 'offline', no tax documents). The beauty room, the
 * therapist and the personal trainer each describe themselves in their own seed.ts; everything
 * they share is here. Every date is relative to page load. All people are invented.
 */
import { addStudioDays, studioDate, studioDayStart } from '@shared/studioTime';
import { pickText, type Language } from '@shared/i18n/languages';
import { readLangParam } from '@/lib/resolve-language';
import type { Row, Tables } from '../fakeSupabase';

/** Example text: the same in every language, or in the language the website opened the example in (?lang=). */
export type SeedText = string | Record<Language, string>;

export interface ServiceSpec {
  name: SeedText;
  mins: number;
  /** Price in whole shekels. */
  ils: number;
  /** Where it takes place, when not at the studio's own address. */
  location?: SeedText;
}

export interface ClientSpec {
  n: number;
  name: SeedText;
  email: string;
  phone: string;
  allergies?: string;
}

/** One day's opening hours, "HH:MM". */
export interface DayHours {
  open: string;
  close: string;
}

/**
 * [client, service, days from today, hour, minute, paid by]. A booking paid ahead has a method
 * and a day to come; one with no method is still owed (past) or will be paid on the day.
 */
export type BookingSpec<S extends string> = [number, S, number, number, number, 'cash' | 'bit' | 'bank_transfer' | null];

export interface AppointmentsSpec<S extends string> {
  /** Which example studio this is (VITE_DEMO_STUDIO). */
  id: string;
  /** First block of every made-up id: 8 hex digits, different for each example studio. */
  idPrefix: string;
  subdomain: string;
  name: string;
  skin: string;
  colours: { primary: string; accent: string };
  /** Features this studio switches on on top of the shared ones (its theme). */
  features?: string[];
  location: SeedText;
  paymentInstructions: string;
  services: Record<S, ServiceSpec>;
  clients: ClientSpec[];
  bookings: BookingSpec<S>[];
  weekdays: DayHours;
  /** null: closed on Fridays. */
  friday: DayHours | null;
}

function text(value: SeedText): string {
  if (typeof value === 'string') return value;
  return pickText(value, readLangParam(window.location.href).lang ?? 'en');
}

const minutesOf = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

/** An instant `days` from today at hour:minute, local time of the visitor's browser. */
function at(days: number, hour = 10, minute = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

/**
 * A booking `days` from today at hour:minute studio (Israel) time, moved onto a working day:
 * Saturday goes to Sunday, and a Friday time that wouldn't end by closing goes to Thursday.
 */
function bookingAt(days: number, hour: number, minute: number, mins: number, friday: DayHours | null): string {
  let date = addStudioDays(studioDate(), days);
  const dow = () => new Date(`${date}T12:00:00Z`).getUTCDay();
  if (dow() === 6) date = addStudioDays(date, 1);
  if (dow() === 5 && (!friday || hour * 60 + minute + mins > minutesOf(friday.close))) date = addStudioDays(date, -1);
  return new Date(Date.parse(studioDayStart(date)) + (hour * 60 + minute) * 60_000).toISOString();
}

function addMinutes(iso: string, mins: number): string {
  return new Date(Date.parse(iso) + mins * 60_000).toISOString();
}

export function appointmentsStudio<S extends string>(spec: AppointmentsSpec<S>) {
  const id = (n: number) => `${spec.idPrefix}-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const TENANT_ID = id(1);
  const ADMIN_USER_ID = `${spec.idPrefix}-0000-4000-8000-00000000a001`;
  const CLIENT_USER_ID = `${spec.idPrefix}-0000-4000-8000-00000000a002`;
  const ADMIN_EMAIL = `hello@${spec.subdomain}.demo`;
  const CLIENTS = spec.clients.map((c) => ({ ...c, name: text(c.name) }));
  /** The client the "Client" view signs in as. */
  const DEMO_CLIENT = CLIENTS[0];
  const personId = (n: number) => id(500 + n);
  const accountId = (n: number) => id(400 + n);
  const billingId = (n: number) => id(550 + n);
  const engagementId = (n: number) => id(700 + n);
  const serviceKeys = Object.keys(spec.services) as S[];
  const serviceId = (key: S) => id(301 + serviceKeys.indexOf(key));

  function buildSeed(): Tables {
    const tenant: Row = {
      id: TENANT_ID,
      name: spec.name,
      subdomain: spec.subdomain,
      skin: spec.skin,
      business_preset: 'services',
      // Appointments only: clients pick a time and pay; no classes, families or projects.
      payment_flow: 'recurring',
      teaches_classes: false,
      family_accounts: false,
      client_booking: true,
      plan: 'essential',
      primary_color: spec.colours.primary,
      accent_color: spec.colours.accent,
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
      offline_payment_instructions: spec.paymentInstructions,
      enabled_features: [
        'scheduling:calendar.view',
        'scheduling:booking.client',
        'scheduling:booking.admin',
        'finance:expenses.basic',
        'finance:reports.realtime',
        'comms:reminders.email',
        ...(spec.features ?? []),
        // Ask OpalSwift, with example answers and no AI (demo/assistant.ts).
        'platform:assistant.help',
      ],
      // Questions about the studio's records are on, so its example answers show them.
      assistant_studio_data: true,
      created_at: at(-300),
    };

    const offerings: Row[] = serviceKeys.map((key) => {
      const { name, mins, ils, location } = spec.services[key];
      return {
        id: serviceId(key), tenant_id: TENANT_ID, season_id: null, category_id: null, staff_id: null, name: text(name),
        offering_type: 'appointment', duration_mins: mins, day_of_week: null, start_time: null, end_time: null,
        min_age: null, max_age: null, max_capacity: 1, price_minor: ils * 100, setup_fee_minor: 0, currency: 'ILS',
        delivery_mode: 'scheduled', billing_mode: 'one_time', billing_interval: null, renewal_policy: 'none',
        is_public: true, status: 'active', waiver_required: false, location: text(location ?? spec.location),
        online_booking: true, price_display: 'show', quote_request: null, cover_image_path: null,
        created_at: at(-280), updated_at: at(-280),
      };
    });

    const people: Row[] = [];
    const accounts: Row[] = [];
    const accountMembers: Row[] = [];
    const contactPreferences: Row[] = [];
    for (const c of CLIENTS) {
      const isDemo = c.n === DEMO_CLIENT.n;
      people.push({
        id: personId(c.n), tenant_id: TENANT_ID, account_id: accountId(c.n), name: c.name, email: c.email,
        date_of_birth: null, status: 'active', medical_notes: null,
        allergies: c.allergies ?? null,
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
    spec.bookings.forEach(([client, key, days, hour, minute, paidBy], i) => {
      const eid = engagementId(i + 1);
      const service = offerings.find((o) => o.id === serviceId(key))!;
      const startsAt = bookingAt(days, hour, minute, spec.services[key].mins, spec.friday);
      const endsAt = addMinutes(startsAt, Number(service.duration_mins));
      const bookedAt = at(days - 5 - (i % 4), 20);
      const paidAt = paidBy ? (days < 0 ? addMinutes(endsAt, 5) : at(-1, 19)) : null;
      engagements.push({
        id: eid, tenant_id: TENANT_ID, person_id: personId(client), offering_id: serviceId(key), season_id: null,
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
          account_id: accountId(client), offering_id: serviceId(key), billing_account_id: billingId(client),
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

    // Sunday to Thursday, then Friday when the studio opens (studio time). 0 = Sunday.
    const openOn = (d: number, h: DayHours): Row => ({
      id: id(820 + d), tenant_id: TENANT_ID, day_of_week: d, start_time: `${h.open}:00`, end_time: `${h.close}:00`, is_active: true,
    });
    const hours: Row[] = [0, 1, 2, 3, 4].map((d) => openOn(d, spec.weekdays));
    if (spec.friday) hours.push(openOn(5, spec.friday));

    return {
      tenants: [tenant],
      user_profiles: [
        {
          id: ADMIN_USER_ID, tenant_id: TENANT_ID, email: ADMIN_EMAIL, role: ['tenant_admin'], is_platform_support: false, person_id: null,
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

  return {
    TENANT_ID,
    ADMIN_USER_ID,
    CLIENT_USER_ID,
    ADMIN_EMAIL,
    TENANT_SUBDOMAIN: spec.subdomain,
    /** Placeholder hosts shared with the photographer demo code (unused here). */
    DEMO_GALLERY_HOST: `https://gallery.${spec.subdomain}.demo`,
    DEMO_INVOICE_HOST: `https://invoices.${spec.subdomain}.demo`,
    DEMO_CONTRACT_HOST: `https://contracts.${spec.subdomain}.demo`,
    /** Which example studio this is (VITE_DEMO_STUDIO; the tour in tour/tours.ts goes by it). */
    DEMO_STUDIO_ID: spec.id,
    /** Where the demo opens, and where the view switch lands: the Diary, and the client's own page. */
    DEMO_HOME: { admin: '#/admin/bookings/diary', client: '#/dashboard' } as const,
    DEMO_CLIENT,
    buildSeed,
  };
}
