/**
 * In-browser versions of the database RPCs the photographer screens call.
 * They mirror the SQL in supabase/migrations closely enough for the demo:
 * same arguments, same return shapes, same main validation errors.
 */
import { DemoRpcError, type DemoContext, type RpcHandler, type Row } from './fakeSupabase';
import { demoFeatures, type FeatureTenant } from './features';
import { TENANT_ID } from './seed';
import { currencyOf } from '@shared/currency';
import { studioDate } from '@shared/studioTime';
import { ACCOUNTANT_EXPORT_STATUSES } from '@shared/vatPeriodSummary';
import { parseSetupFirst } from '@shared/setupChecklist';

function rows(ctx: DemoContext, table: string): Row[] {
  return ctx.db[table] ?? (ctx.db[table] = []);
}

function requireAdmin(ctx: DemoContext): Row {
  if (!ctx.user) throw new DemoRpcError('Authentication required');
  const profile = rows(ctx, 'user_profiles').find((p) => p.id === ctx.user?.id);
  const roles = (profile?.role as string[] | undefined) ?? [];
  if (!roles.includes('tenant_admin')) throw new DemoRpcError('Forbidden');
  return profile as Row;
}

function audit(ctx: DemoContext, action: string, entityType: string, entityId: string, after: Row = {}) {
  rows(ctx, 'audit_log').push({
    id: ctx.uuid(),
    tenant_id: TENANT_ID,
    actor_id: ctx.user?.id ?? null,
    action,
    entity_type: entityType,
    entity_id: entityId,
    after_state: after,
    created_at: ctx.now(),
  });
}

/** client_came_from_fill: only where the client's own answers are still empty. */
export function fillCameFrom(ctx: DemoContext, personId: string, from: Row | null | undefined): void {
  const person = rows(ctx, 'people').find((p) => p.id === personId);
  if (!person || !from) return;
  if (!person.came_from_channel && !person.came_from_source_id) {
    Object.assign(person, { came_from_channel: from.came_from_channel, came_from_source_id: from.came_from_source_id });
  }
  if (!person.referred_by_person_id && !person.referred_by_name && from.referred_by_person_id !== personId) {
    Object.assign(person, { referred_by_person_id: from.referred_by_person_id, referred_by_name: from.referred_by_name });
  }
}

/** job_resolve_client: reuse a person by email, else create person + account. */
export function resolveClient(
  ctx: DemoContext,
  input: { personId?: string | null; name?: string | null; email?: string | null; phone?: string | null },
): { person_id: string; account_id: string; created: boolean } {
  const people = rows(ctx, 'people');
  const email = input.email?.trim().toLowerCase() || null;
  const name = input.name?.trim() || null;
  let person: Row | undefined;
  if (input.personId) {
    person = people.find((p) => p.id === input.personId && p.tenant_id === TENANT_ID);
    if (!person) throw new DemoRpcError('Client not found');
  } else if (email) {
    person = people.find((p) => String(p.email ?? '').toLowerCase() === email);
  }
  let created = false;
  if (!person) {
    if (!name) throw new DemoRpcError('Client name is required');
    const pid = ctx.uuid();
    const aid = ctx.uuid();
    person = {
      id: pid, tenant_id: TENANT_ID, name, email, status: 'active', account_id: aid, user_profile_id: null,
      date_of_birth: null, medical_notes: null, allergies: null, photo_consent: false, media_consent: false,
      created_at: ctx.now(), updated_at: ctx.now(),
    };
    people.push(person);
    rows(ctx, 'accounts').push({ id: aid, tenant_id: TENANT_ID, name, person_id: pid, created_at: ctx.now() });
    rows(ctx, 'account_members').push({
      id: ctx.uuid(), tenant_id: TENANT_ID, account_id: aid, person_id: pid, role: 'account_holder', user_profile_id: null,
    });
    created = true;
  }
  const phone = input.phone?.trim();
  if (phone) {
    const prefs = rows(ctx, 'contact_preferences');
    const existing = prefs.find((p) => p.person_id === person?.id);
    if (!existing) {
      prefs.push({
        id: ctx.uuid(), tenant_id: TENANT_ID, person_id: person.id, email_opted_in: true,
        whatsapp_number: phone, whatsapp_opted_in: false, whatsapp_verified: false,
      });
    } else if (!existing.whatsapp_number) {
      existing.whatsapp_number = phone;
    }
  }
  return { person_id: person.id as string, account_id: person.account_id as string, created };
}

/** job_insert: engagement + job_details pair. */
export function insertJob(
  ctx: DemoContext,
  input: {
    personId: string;
    offeringId: string;
    startsAt?: string | null;
    endsAt?: string | null;
    location?: string | null;
    notes?: string | null;
    leadId?: string | null;
  },
): string {
  const offering = rows(ctx, 'offerings').find((o) => o.id === input.offeringId);
  if (!offering) throw new DemoRpcError('Package not found');
  const starts = input.startsAt || null;
  let ends = starts ? input.endsAt || null : null;
  if (starts && !ends) {
    ends = new Date(new Date(starts).getTime() + Number(offering.duration_mins ?? 60) * 60_000).toISOString();
  }
  const eid = ctx.uuid();
  rows(ctx, 'engagements').push({
    id: eid, tenant_id: TENANT_ID, person_id: input.personId, offering_id: input.offeringId, season_id: null,
    status: 'active', booked_starts_at: starts, booked_ends_at: ends, waiver_evidence_id: null,
    created_at: ctx.now(), updated_at: ctx.now(),
  });
  rows(ctx, 'job_details').push({
    engagement_id: eid, tenant_id: TENANT_ID, job_status: starts ? 'booked' : 'enquiry',
    location: input.location?.trim() || null, notes: input.notes?.trim() || null, lead_id: input.leadId ?? null,
    gallery_url: null, gallery_released_at: null, created_at: ctx.now(), updated_at: ctx.now(),
  });
  return eid;
}

/** The features the studio switched off itself (tenant_feature_optouts). */
function optedOut(ctx: DemoContext): Set<string> {
  return new Set(
    rows(ctx, 'tenant_feature_optouts')
      .filter((o) => o.tenant_id === TENANT_ID)
      .map((o) => String(o.feature_key)),
  );
}

function tenantConfigRow(ctx: DemoContext): Row[] {
  const t = rows(ctx, 'tenants')[0];
  if (!t) return [];
  return [{ ...t, tenant_subdomain: t.subdomain }];
}

/** today_classes of get_admin_dashboard_overview: this weekday's active classes in the season. */
function todayClasses(ctx: DemoContext, seasonId: string): Row[] {
  const dow = new Date().getDay();
  const taking = new Set(['active', 'pending_payment', 'pending_waiver', 'admin_review', 'pending_offer']);
  return rows(ctx, 'offerings')
    .filter(
      (o) => o.tenant_id === TENANT_ID && o.season_id === seasonId && o.day_of_week === dow &&
        (o.status === 'active' || o.status === 'full'),
    )
    .sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)))
    .map((o) => ({
      id: o.id,
      name: o.name,
      start_time: o.start_time,
      end_time: o.end_time,
      location: o.location ?? null,
      max_capacity: o.max_capacity,
      enrolled_count: rows(ctx, 'engagements').filter((e) => e.offering_id === o.id && taking.has(String(e.status))).length,
      waitlist_count: rows(ctx, 'waitlist').filter((w) => w.offering_id === o.id).length,
      staff_name: rows(ctx, 'staff').find((s) => s.id === o.staff_id)?.name ?? null,
    }));
}

/** get_finance_summary for the demo tenant, dates as YYYY-MM-DD (inclusive). */
function financeSummary(ctx: DemoContext, start: string, end: string): Row {
  const day = (v: unknown) => (typeof v === 'string' ? v.slice(0, 10) : '');
  const inRange = (v: unknown) => !!day(v) && day(v) >= start && day(v) <= end;
  const payments = rows(ctx, 'payments').filter((p) => p.tenant_id === TENANT_ID);
  const season = rows(ctx, 'seasons').find((s) => s.tenant_id === TENANT_ID && s.status === 'active');
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const sum = (list: Row[]) => list.reduce((acc, r) => acc + Number(r.total_amount_minor ?? 0), 0);
  return {
    net_revenue_minor: sum(
      // Every row where money moved, as studio_paid_between: a full refund and its payment add up to nothing.
      payments.filter((p) => ACCOUNTANT_EXPORT_STATUSES.includes(String(p.status)) && inRange(p.paid_at)),
    ),
    payment_count: payments.filter(
      (p) => p.status === 'succeeded' && (p.charge_type === 'initial' || p.charge_type === 'renewal') && inRange(p.paid_at),
    ).length,
    outstanding_engagements: rows(ctx, 'engagements').filter(
      (e) => e.tenant_id === TENANT_ID && e.status === 'pending_payment' && (e.season_id ?? null) === (season?.id ?? null),
    ).length,
    failed_payments_7d: payments.filter((p) => p.status === 'failed' && String(p.created_at ?? '') >= weekAgo).length,
    net_expenses_minor: sum(rows(ctx, 'expenses').filter((x) => x.tenant_id === TENANT_ID && inRange(x.expense_date))),
  };
}

/** Who a receipt is for: the parent who holds a child's family account, else the client. */
function receiptPayer(ctx: DemoContext, personId: unknown): Row {
  const person = rows(ctx, 'people').find((p) => p.id === personId);
  if (!person) throw new DemoRpcError('Client not found');
  const account = rows(ctx, 'accounts').find((a) => a.id === person.account_id);
  return rows(ctx, 'people').find((p) => p.id === account?.person_id) ?? person;
}

export const baseRpcs: Record<string, RpcHandler> = {
  get_tenant_config_by_subdomain: (_args, ctx) => tenantConfigRow(ctx),

  /** Like the database: the studio's features, less the ones it switched off itself. */
  get_tenant_features: (_args, ctx) => {
    const off = optedOut(ctx);
    return demoFeatures((rows(ctx, 'tenants')[0] ?? {}) as FeatureTenant).filter((key) => !off.has(key));
  },

  /**
   * Settings > Extra features: every feature the studio has, on unless it switched it off.
   * The page itself picks the few it shows (STUDIO_SWITCHES), so no other filter is needed.
   */
  studio_feature_states: (_args, ctx) => {
    requireAdmin(ctx);
    const off = optedOut(ctx);
    return demoFeatures((rows(ctx, 'tenants')[0] ?? {}) as FeatureTenant).map((key) => ({
      feature_key: key,
      description: '',
      feature_set: '',
      is_on: !off.has(key),
    }));
  },

  set_feature_optout: (args, ctx) => {
    requireAdmin(ctx);
    const key = String(args.p_feature_key ?? '');
    const list = rows(ctx, 'tenant_feature_optouts');
    const at = list.findIndex((o) => o.tenant_id === TENANT_ID && o.feature_key === key);
    if (args.p_off === true && at < 0) list.push({ tenant_id: TENANT_ID, feature_key: key });
    if (args.p_off !== true && at >= 0) list.splice(at, 1);
    return null;
  },

  /** Settings > Features: "Tips from OpalSwift by email" (the example studios are sent none). */
  set_studio_tips: (args, ctx) => {
    requireAdmin(ctx);
    rows(ctx, 'tenants')[0].studio_tips = args.p_on === true;
    return null;
  },

  /** Finance's osek patur limit: this year's money by month, as private.osek_patur_year. */
  get_osek_patur_year: (_args, ctx) => {
    requireAdmin(ctx);
    const today = studioDate();
    const year = Number(today.slice(0, 4));
    const tenant = rows(ctx, 'tenants')[0];
    const legal = (tenant.legal_profile ?? {}) as { business_status?: string };
    const saved = rows(ctx, 'osek_patur_years').find((y) => y.tenant_id === TENANT_ID && y.year === year);
    const months = Array.from({ length: Number(today.slice(5, 7)) }, (_, i) => {
      const month = `${year}-${String(i + 1).padStart(2, '0')}`;
      const last = `${month}-31`;
      return Number(financeSummary(ctx, `${month}-01`, last < today ? last : today).net_revenue_minor);
    });
    return {
      today,
      status: legal.business_status ?? null,
      currency: currencyOf(tenant.currency),
      months,
      elsewhere_minor: saved?.elsewhere_minor ?? 0,
      hidden_step: saved?.hidden_step ?? null,
    };
  },
  set_osek_patur_emails: (args, ctx) => {
    requireAdmin(ctx);
    rows(ctx, 'tenants')[0].osek_patur_emails = args.p_on === true;
    return null;
  },

  /** The setup guide's question and skipped steps. */
  set_setup_first: (args, ctx) => {
    requireAdmin(ctx);
    rows(ctx, 'tenants')[0].setup_first = parseSetupFirst(args.p_first);
    return null;
  },
  set_setup_step_skipped: (args, ctx) => {
    requireAdmin(ctx);
    const tenant = rows(ctx, 'tenants')[0];
    const others = (Array.isArray(tenant.setup_skipped) ? tenant.setup_skipped : []).filter((id) => id !== args.p_step);
    tenant.setup_skipped = args.p_skipped === true ? [...others, args.p_step] : others;
    return null;
  },

  /** Settings > How you work, and the whole-area switches in Extra features. */
  set_business_profile: (args, ctx) => {
    requireAdmin(ctx);
    const tenant = rows(ctx, 'tenants')[0];
    if (!tenant) throw new DemoRpcError('Studio not found');
    const flow = args.p_payment_flow;
    if (flow != null && !['recurring', 'project', 'both'].includes(String(flow))) {
      throw new DemoRpcError('payment_flow must be recurring, project or both');
    }
    const columns: [string, string][] = [
      ['p_payment_flow', 'payment_flow'],
      ['p_teaches_classes', 'teaches_classes'],
      ['p_family_accounts', 'family_accounts'],
      ['p_client_booking', 'client_booking'],
      ['p_health_declaration', 'health_declaration'],
      ['p_sports_fitness', 'sports_fitness'],
    ];
    for (const [arg, column] of columns) if (args[arg] != null) tenant[column] = args[arg];
    if (args.p_words != null) tenant.labels = { ...(tenant.labels as object), words: args.p_words };
    return Object.fromEntries(columns.map(([, column]) => [column, tenant[column] ?? null]));
  },

  /** Legal pages (/legal/:doc): the studio's legal details. */
  get_tenant_legal_profile: (args, ctx) => {
    const tenant = rows(ctx, 'tenants').find((t) => t.id === args.p_tenant_id);
    if (!tenant) return [];
    return [
      {
        tenant_id: tenant.id,
        name: tenant.name,
        contact_email: tenant.contact_email ?? '',
        skin: tenant.skin,
        legal_profile: tenant.legal_profile ?? {},
        legal_pages_published: tenant.legal_pages_published === true,
        legal_profile_updated_at: tenant.legal_profile_updated_at ?? null,
        legal_pack_required: tenant.legal_pack_required === true,
        legal_pack_acknowledged_at: tenant.legal_pack_acknowledged_at ?? null,
      },
    ];
  },

  // The demo studios use the generated drafts: no lawyer-reviewed uploads.
  get_tenant_legal_documents: () => [],

  record_legal_acceptance: (args) => (Array.isArray(args.p_documents) ? args.p_documents.length : 0),

  // The demo studio has "already accepted" the platform terms.
  get_platform_terms_acceptance: () => true,

  log_sensitive_read: () => null,

  // The demo studio has one active form for everyone.
  pick_active_consent_template: (_args, ctx) =>
    rows(ctx, 'consent_templates').filter((t) => t.status === 'active').slice(0, 1),

  export_tenant_data: (_args, ctx) => {
    requireAdmin(ctx);
    return { exported_at: new Date().toISOString(), format: 'opalswift-studio-export/v1', data: { people: rows(ctx, 'people') } };
  },

  /** Consent history (photo purposes, portfolio, marketing). Latest row per kind wins. */
  get_person_consents: (args, ctx) => {
    const latest = new Map<string, Row>();
    for (const r of rows(ctx, 'consent_records')) {
      if (r.person_id === args.p_person_id) latest.set(String(r.kind), r);
    }
    return [...latest.values()].map((r) => ({ kind: r.kind, granted: r.granted, wording: r.wording, source: r.source, created_at: r.created_at }));
  },

  record_consents: (args, ctx) => {
    const items = Array.isArray(args.p_items) ? (args.p_items as Row[]) : [];
    for (const item of items) {
      rows(ctx, 'consent_records').push({
        id: crypto.randomUUID(),
        tenant_id: args.p_tenant_id,
        person_id: args.p_person_id,
        kind: item.kind,
        granted: item.granted === true,
        wording: item.wording ?? null,
        source: args.p_source,
        created_at: new Date().toISOString(),
      });
    }
    return items.length;
  },

  get_my_tenant_id: () => TENANT_ID,

  get_my_profile: (_args, ctx) => {
    if (!ctx.user) return [];
    // Like the real RPC: the profile row plus the name on the person's own people record.
    return rows(ctx, 'user_profiles')
      .filter((p) => p.id === ctx.user?.id)
      .map((p) => {
        const person =
          rows(ctx, 'people').find((x) => x.user_profile_id === p.id) ??
          rows(ctx, 'people').find((x) => x.id === p.person_id);
        const name = typeof person?.name === 'string' ? person.name.trim() : '';
        return { ...p, full_name: name || null, sign_in_off: person?.no_receipts_or_sign_in === true };
      });
  },

  /** "No receipts sent, and no sign-in, for this client". Imported payments aren't in the example studios. */
  set_client_no_receipts: (args, ctx) => {
    const person = rows(ctx, 'people').find((p) => p.id === args.p_person_id);
    if (!person) throw new DemoRpcError('Client not found');
    person.no_receipts_or_sign_in = args.p_on === true;
    return null;
  },

  /** A client's address, phone and business number for their receipts: like the SQL, a child's are the parent's. */
  get_client_receipt_details: (args, ctx) => {
    const client = receiptPayer(ctx, args.p_person_id);
    const saved = rows(ctx, 'client_receipt_details').find((d) => d.person_id === client.id);
    const prefs = rows(ctx, 'contact_preferences').find((c) => c.person_id === client.id && c.whatsapp_number);
    return {
      person_id: client.id,
      address: saved?.address || null,
      phone: (saved?.phone ?? prefs?.whatsapp_number ?? (client.emergency_contact_name ? null : client.emergency_contact_phone)) || null,
      tax_number: saved?.tax_number || null,
    };
  },
  save_client_receipt_detail: (args, ctx) => {
    const client = receiptPayer(ctx, args.p_person_id);
    const list = rows(ctx, 'client_receipt_details');
    let saved = list.find((d) => d.person_id === client.id);
    if (!saved) {
      saved = { person_id: client.id, tenant_id: client.tenant_id, address: null, phone: null, tax_number: null };
      list.push(saved);
    }
    saved[String(args.p_field)] = String(args.p_value ?? '').trim();
    return { ok: true };
  },

  get_my_last_signer_details: (_args, ctx) => {
    const mine = rows(ctx, 'waiver_evidence')
      .filter((w) => w.signer_details && w.signed_by_email && w.signed_by_email === ctx.user?.email)
      .sort((a, b) => String(b.signed_at).localeCompare(String(a.signed_at)))[0];
    const last = (mine?.signer_details as { signer?: unknown } | undefined)?.signer;
    if (last) return last;
    // No earlier signature in this visit: the demo parent's prefilled details, if the seed has them.
    const email = String(ctx.user?.email ?? '').toLowerCase();
    const profile = rows(ctx, 'demo_signer_profiles').find((p) => String(p.email).toLowerCase() === email);
    return profile?.signer ?? null;
  },

  get_signed_record_details: (args, ctx) =>
    rows(ctx, 'waiver_evidence').find((w) => w.id === args.p_evidence_id)?.signer_details ?? null,

  get_my_person_id: (_args, ctx) => rows(ctx, 'user_profiles').find((p) => p.id === ctx.user?.id)?.person_id ?? null,

  check_subdomain_available: () => false,

  /** Public class list (Classes page). Like the SQL: active, public, offering_type 'class' only. */
  get_public_offerings_by_subdomain: (args, ctx) => {
    const tenant = rows(ctx, 'tenants').find((t) => t.subdomain === String(args.p_subdomain ?? '').trim());
    if (!tenant) return [];
    return rows(ctx, 'offerings')
      .filter((o) => o.tenant_id === tenant.id && o.offering_type === 'class' && o.is_public === true && o.status === 'active')
      .map((o) => ({ ...o, tenant_subdomain: tenant.subdomain, waiver_required: o.waiver_required ?? false }));
  },

  /** Like the SQL (20261222085500_package_quote_request.sql): public appointment packages, only when online booking is on. */
  get_bookable_offerings_by_subdomain: (args, ctx) => {
    const sub = String(args.p_subdomain ?? '').trim();
    if (!sub) throw new DemoRpcError('p_subdomain is required');
    const tenant = rows(ctx, 'tenants').find((t) => t.subdomain === sub);
    if (!tenant) return [];
    const settings = rows(ctx, 'tenant_scheduling_settings').find((s) => s.tenant_id === tenant.id);
    if (settings?.is_booking_enabled !== true) return [];
    return rows(ctx, 'offerings')
      .filter((o) => o.tenant_id === tenant.id && o.offering_type === 'appointment' && o.status === 'active' && o.is_public === true)
      .map((o) => {
        const priceDisplay = String(o.price_display ?? 'show');
        return {
          id: o.id,
          name: o.name,
          duration_mins: o.duration_mins ?? settings.slot_duration_mins ?? null,
          // "Price on request" never sends the price to the public page.
          price_minor: priceDisplay === 'on_request' ? null : o.price_minor,
          currency: o.currency,
          location: o.location ?? null,
          online_booking: (o.online_booking ?? true) !== false && priceDisplay !== 'on_request',
          price_display: priceDisplay,
          quote_request: o.quote_request ?? null,
          booking_texts: o.booking_texts ?? null,
          has_video_link: o.video_link != null,
          release_unpaid: o.release_unpaid === true,
          hold_expiry_mins: settings.hold_expiry_mins ?? null,
          bookable_from: settings.bookable_from ?? null,
          bookable_until: settings.bookable_until ?? null,
          booking_closed:
            settings.bookable_until != null &&
            String(settings.bookable_until) < studioDate(new Date(Date.now() + Number(settings.advance_notice_hrs ?? 0) * 3_600_000)),
          refund_on_client_cancel: settings.refund_on_client_cancel === true,
          late_cancel_hours: settings.late_cancel_hours ?? null,
        };
      });
  },

  get_finance_summary: (args, ctx) => {
    requireAdmin(ctx);
    const start = String(args.p_start_date ?? '');
    const end = String(args.p_end_date ?? '');
    if (end < start) throw new DemoRpcError('Invalid date range');
    return [financeSummary(ctx, start, end)];
  },

  /** Like the SQL: raises P0001 without an active season (photographer tenants have none). */
  get_admin_dashboard_overview: (_args, ctx) => {
    requireAdmin(ctx);
    const season = rows(ctx, 'seasons')
      .filter((s) => s.tenant_id === TENANT_ID && s.status === 'active')
      .sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))[0];
    if (!season) throw new DemoRpcError('No active season found for this tenant', 'P0001');
    const today = studioDate();
    const inSeason = rows(ctx, 'engagements').filter((e) => e.tenant_id === TENANT_ID && e.season_id === season.id);
    const count = (status: string) => inSeason.filter((e) => e.status === status).length;
    return {
      season_id: season.id,
      season_name: season.name ?? null,
      today_classes: todayClasses(ctx, season.id as string),
      term_enrolments_count: inSeason.filter((e) => e.status !== 'cancelled' && e.status !== 'withdrawn').length,
      admin_review_count: count('admin_review'),
      pending_payment_count: count('pending_payment'),
      finance: financeSummary(ctx, `${today.slice(0, 7)}-01`, today),
    };
  },

  /** Home "Your studio this week": the demo has no daily read, so today's figures and no last week. */
  get_studio_week_glance: (_args, ctx) => {
    requireAdmin(ctx);
    const now = Date.now();
    const DAY = 24 * 60 * 60 * 1000;
    const today = new Date(now).toISOString().slice(0, 10);
    const monthStart = `${today.slice(0, 7)}-01`;
    const lastMonthStart = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 2, 1)).toISOString().slice(0, 10);
    const lastMonthEnd = new Date(Date.parse(`${monthStart}T00:00:00Z`) - DAY).toISOString().slice(0, 10);
    const inWeek = (at: unknown) => typeof at === 'string' && now - Date.parse(at) < 7 * DAY && Date.parse(at) <= now;
    const offerings = new Map(rows(ctx, 'offerings').map((o) => [o.id, o]));
    const activeSeasons = new Set(
      rows(ctx, 'seasons').filter((s) => s.tenant_id === TENANT_ID && s.status === 'active').map((s) => s.id),
    );
    const mine = rows(ctx, 'engagements').filter((e) => e.tenant_id === TENANT_ID);
    const isClass = (e: Row) => offerings.get(e.offering_id)?.offering_type === 'class';
    const live = ['active', 'pending_payment', 'pending_waiver', 'admin_review', 'pending_offer'];
    const leads = rows(ctx, 'leads').filter((l) => l.tenant_id === TENANT_ID);
    const paid = (from: string, to: string) => Number(financeSummary(ctx, from, to).net_revenue_minor ?? 0);
    return {
      stat_date: today,
      computed_at: new Date(now).toISOString(),
      today: {
        currency: currencyOf(rows(ctx, 'tenants')[0]?.currency),
        students_enrolled: new Set(
          mine.filter((e) => isClass(e) && activeSeasons.has(e.season_id) && live.includes(String(e.status))).map((e) => e.person_id),
        ).size,
        new_enrolments_7d: mine.filter((e) => isClass(e) && !['cancelled', 'withdrawn', 'shop'].includes(String(e.status)) && inWeek(e.created_at)).length,
        new_leads_7d: leads.filter((l) => inWeek(l.created_at)).length,
        leads_joined_month: leads.filter((l) => typeof l.converted_at === 'string' && l.converted_at.slice(0, 10) >= monthStart).length,
        bookings_next_7d: mine.filter((e) => {
          if (isClass(e) || ['cancelled', 'withdrawn', 'shop'].includes(String(e.status))) return false;
          const at = typeof e.booked_starts_at === 'string' ? Date.parse(e.booked_starts_at) : NaN;
          return at >= now && at < now + 7 * DAY;
        }).length,
        paid_month_minor: paid(monthStart, today),
        paid_last_month_minor: paid(lastMonthStart, lastMonthEnd),
      },
      week_ago: null,
    };
  },

  create_job: (args, ctx) => {
    requireAdmin(ctx);
    if (!args.p_offering_id) throw new DemoRpcError('Package is required');
    const starts = (args.p_booked_starts_at as string | undefined) ?? null;
    const ends = (args.p_booked_ends_at as string | undefined) ?? null;
    if (starts && ends && ends <= starts) throw new DemoRpcError('End time must be after start time');
    const client = resolveClient(ctx, {
      personId: args.p_person_id as string | undefined,
      name: args.p_client_name as string | undefined,
      email: args.p_client_email as string | undefined,
      phone: args.p_client_phone as string | undefined,
    });
    fillCameFrom(ctx, client.person_id, args.p_came_from as Row | undefined);
    const eid = insertJob(ctx, {
      personId: client.person_id,
      offeringId: args.p_offering_id as string,
      startsAt: starts,
      endsAt: ends,
      location: args.p_location as string | undefined,
      notes: args.p_notes as string | undefined,
    });
    audit(ctx, 'INSERT', 'job_details', eid, { person_id: client.person_id });
    return { engagement_id: eid, person_id: client.person_id, account_id: client.account_id, client_created: client.created };
  },

  fill_client_came_from: (args, ctx) => {
    requireAdmin(ctx);
    fillCameFrom(ctx, String(args.p_person_id), args.p_came_from as Row | undefined);
    return null;
  },

  convert_lead_to_job: (args, ctx) => {
    requireAdmin(ctx);
    const lead = rows(ctx, 'leads').find((l) => l.id === args.p_lead_id);
    if (!lead) throw new DemoRpcError('Lead not found');
    if (lead.converted_account_id) throw new DemoRpcError('Lead already converted');
    const offeringId = (args.p_offering_id as string | undefined) ?? (lead.offering_id as string | null);
    if (!offeringId) throw new DemoRpcError('Package is required');
    const client = resolveClient(ctx, {
      name: lead.name as string,
      email: lead.email as string | null,
      phone: lead.phone as string | null,
    });
    const notes = ((args.p_notes as string | undefined)?.trim() || (lead.note as string | null) || (lead.interest as string | null)) ?? null;
    const eid = insertJob(ctx, {
      personId: client.person_id,
      offeringId,
      startsAt: (args.p_booked_starts_at as string | undefined) ?? null,
      endsAt: (args.p_booked_ends_at as string | undefined) ?? null,
      location: args.p_location as string | undefined,
      notes,
      leadId: lead.id as string,
    });
    lead.converted_account_id = client.account_id;
    lead.converted_at = ctx.now();
    lead.updated_at = ctx.now();
    audit(ctx, 'UPDATE', 'leads', lead.id as string, { engagement_id: eid });
    return {
      engagement_id: eid,
      person_id: client.person_id,
      account_id: client.account_id,
      lead_id: lead.id,
      client_created: client.created,
    };
  },
};
