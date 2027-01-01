/**
 * Shared write path for automated lead capture — used by crm-lead-ingest
 * (inbound email) and crm-lead-capture (public inquiry form). One
 * implementation means a new capture channel cannot forget the dedupe rules
 * or the notification.
 *
 * Idempotency & dedupe, in order:
 *   1. same (tenant, source_ref), when a sourceRef exists → duplicate, no-op
 *   2. a lead with the same email (ignoring case), at any stage → it is
 *        updated, never repeated: newer details fill in or replace older
 *        ones, and a field the new enquiry leaves blank keeps what was there.
 *        A lost lead that writes again is back to "new"; any other stage stays.
 *   3. a phone number and no email: the lead with that number and name (find_lead_by_phone)
 *        is updated the same way. Never with another name (families share a number), and never
 *        when a new email is given (see findExistingLead)
 *   4. otherwise → new lead (marketing_consent false — consent is opt-in)
 */

import { studioWordsOf, withStudioWords } from "../email-dist/config/studio-words.js";
import { EmailResultUnknownError, sendHtmlEmail } from "../email-client.ts";
import { copyIn } from "../email-dist/i18n/copy.js";
import { resolveTenantSender } from "../notification-from.ts";
import { tenantBaseUrl } from "../tenant-url.ts";
import { localeFor, whatsAppNumber } from "../email-dist/format.js";
import { isPhoneNumber } from "../email-dist/signerDetails.js";
import { campaignText } from "../email-dist/signupLead.js";
import type { LeadChannel } from "../email-dist/leadChannels.js";
import { type Language, languageOf } from "../email-dist/i18n/languages.js";
import { reportEdgeError } from "../monitoring.ts";

export interface LeadFields {
  name: string;
  /** The name is only taken from the email address: a lead that has a name keeps it. */
  nameIsGuess?: boolean;
  email: string | null;
  phone: string | null;
  interest: string | null;
  lastCommunicationNote: string | null;
  /** Where the lead came from (leads.campaign), shown on the alert when there is one. */
  campaign?: string | null;
}

export interface LeadTenant {
  id: string;
  name: string;
  subdomain: string;
  language_default: string;
  contact_email: string;
  from_email: string | null;
  from_email_verified_at: string | null;
  /** What the studio calls its work (studioWordsOf). */
  skin?: string | null;
  labels?: unknown;
}

/** Columns every caller must select from `tenants` for this module to work. */
export const LEAD_TENANT_COLUMNS =
  "id, name, subdomain, language_default, contact_email, from_email, from_email_verified_at, skin, labels";

/** Tags a public link may carry (?src=). Manual-only channels (phone, walk_in, …) are not accepted from links. */
const LINK_CHANNELS: ReadonlySet<string> = new Set([
  "email", "whatsapp", "linkedin", "instagram", "facebook", "google", "sms", "flyer", "direct",
]);

/**
 * Capture-link source tag → leads.channel. The same public form serves every
 * social platform via `?src=` (docs/plans/crm-lead-capture-channels.md);
 * unknown or missing tags are honestly `website` — never a guess.
 */
export function channelFromSrc(src: string | null | undefined): LeadChannel {
  const tag = src?.trim().toLowerCase() ?? "";
  return LINK_CHANNELS.has(tag) ? (tag as LeadChannel) : "website";
}

export interface LeadWriteOptions {
  channel: LeadChannel;
  /** Idempotency key (email Message-ID). Null for form posts. */
  sourceRef: string | null;
  receivedAt: string;
  /** Campaign tag, stored on NEW leads only (an update keeps the first touch). */
  campaign?: string | null;
  /** Enquiry-form answers (validated by the caller): typed columns + leads.answers. */
  form?: LeadFormWrite | null;
  /** Named form the lead came from (lead_forms.id), stored on NEW leads only. */
  formId?: string | null;
  /** The language the visitor's browser was in (web forms); emails to them use it. */
  language?: Language | null;
}

export interface LeadFormWrite {
  columns: Partial<Record<"child_name" | "child_birth_date" | "event_date" | "offering_id", string>>;
  answers: Record<string, unknown>;
}

export interface LeadWriteResult {
  outcome: "created" | "updated" | "duplicate";
  leadId: string | null;
  /**
   * "updated" only: the repeat enquiry brought something new (a message, or a
   * detail that differs). The same form sent again changes nothing visible,
   * so the studio is not alerted again.
   */
  changed?: boolean;
}

/** Whether the studio should get the "new lead" alert for this write. */
export function shouldAlertStudio(result: LeadWriteResult): boolean {
  return result.outcome === "created" || (result.outcome === "updated" && result.changed === true);
}

// deno-lint-ignore no-explicit-any
type ServiceClient = any;

interface ExistingLead {
  id: string;
  stage: string | null;
  answers: Record<string, unknown> | null;
  [column: string]: unknown;
}

/** Columns read from the existing lead, to merge into and to tell whether anything is new. */
const EXISTING_LEAD_COLUMNS =
  "id, stage, answers, name, email, phone, interest, last_communication_note, language, " +
  "child_name, child_birth_date, event_date, offering_id";

/** A LIKE pattern that matches `value` exactly (case is left to ILIKE). */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function filled(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

/**
 * The change a repeat enquiry makes to the lead that already has its email.
 * Newer values fill in or replace older ones; anything the new enquiry leaves
 * blank keeps what was there. Where it came from (channel, campaign, form) and
 * consent stay as first recorded.
 */
export function repeatEnquiryUpdate(
  existing: Pick<ExistingLead, "stage" | "answers"> & { phone?: unknown },
  fields: LeadFields,
  opts: Pick<LeadWriteOptions, "receivedAt" | "form" | "language">,
): Record<string, unknown> {
  const update: Record<string, unknown> = { last_contacted_at: opts.receivedAt };
  if (filled(fields.name) && !fields.nameIsGuess) update.name = fields.name.trim();
  // A good number is never replaced by one that can't be called.
  if (filled(fields.phone) && (isPhoneNumber(fields.phone) || !filled(existing.phone))) update.phone = fields.phone;
  if (filled(fields.interest)) update.interest = fields.interest;
  if (filled(fields.lastCommunicationNote)) update.last_communication_note = fields.lastCommunicationNote;
  if (opts.language) update.language = opts.language;
  if (opts.form) {
    for (const [key, value] of Object.entries(opts.form.columns)) {
      if (filled(value)) update[key] = value;
    }
    const answers = Object.fromEntries(
      Object.entries(opts.form.answers).filter(([, v]) => v !== null && v !== undefined && v !== ""),
    );
    if (Object.keys(answers).length > 0) update.answers = { ...(existing.answers ?? {}), ...answers };
  }
  // They came back: a lost lead is a live enquiry again. Enrolled stays enrolled.
  if (existing.stage === "lost") update.stage = "new";
  return update;
}

/** True when `update` changes anything the studio would see on the lead, beyond the contact time. */
export function bringsSomethingNew(existing: ExistingLead, update: Record<string, unknown>): boolean {
  for (const [key, value] of Object.entries(update)) {
    if (key === "last_contacted_at") continue;
    if (key === "answers") {
      if (JSON.stringify(value) !== JSON.stringify(existing.answers ?? {})) return true;
      continue;
    }
    if (key === "language") continue; // which language the page was in is not news
    if ((existing[key] ?? null) !== value) return true;
  }
  return false;
}

/**
 * The lead this person already has: the same email or, when they left none, the same name and phone
 * number. An enquiry with a new email is always a new lead: anyone can type someone else's number,
 * and the emails about a lead (a trial's signing page shows the child's details) go to its address.
 */
async function findExistingLead(
  service: ServiceClient,
  tenantId: string,
  fields: Pick<LeadFields, "name" | "email" | "phone">,
): Promise<ExistingLead | null> {
  if (filled(fields.email)) {
    const { data } = await service
      .from("leads")
      .select(EXISTING_LEAD_COLUMNS)
      .eq("tenant_id", tenantId)
      // Same address whatever its capitals; `\`, `%` and `_` are literal.
      .ilike("email", escapeLike(fields.email.trim()))
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return (data as ExistingLead | null) ?? null;
  }
  if (!filled(fields.phone) || !filled(fields.name)) return null;
  const { data: leadId, error } = await service.rpc("find_lead_by_phone", {
    p_tenant_id: tenantId,
    p_phone: fields.phone,
    p_name: fields.name,
  });
  if (error) console.error("lead-ingest-core: phone lookup failed", error.message);
  if (typeof leadId !== "string") return null;
  const { data } = await service
    .from("leads")
    .select(EXISTING_LEAD_COLUMNS)
    .eq("tenant_id", tenantId)
    .eq("id", leadId)
    .maybeSingle();
  return (data as ExistingLead | null) ?? null;
}

export async function writeInboundLead(
  service: ServiceClient,
  tenant: LeadTenant,
  fields: LeadFields,
  opts: LeadWriteOptions,
): Promise<LeadWriteResult> {
  if (opts.sourceRef) {
    const { data: existing } = await service
      .from("leads")
      .select("id")
      .eq("tenant_id", tenant.id)
      .eq("source_ref", opts.sourceRef)
      .maybeSingle();
    if (existing) {
      return { outcome: "duplicate", leadId: existing.id };
    }
  }

  const existing = await findExistingLead(service, tenant.id, fields);
  if (existing) {
    const update = repeatEnquiryUpdate(existing, fields, opts);
    const { error: updateError } = await service
      .from("leads")
      .update(update)
      .eq("id", existing.id)
      .eq("tenant_id", tenant.id);
    if (updateError) throw updateError;
    return { outcome: "updated", leadId: existing.id, changed: bringsSomethingNew(existing, update) };
  }

  const { data: created, error: insertError } = await service
    .from("leads")
    .insert({
      tenant_id: tenant.id,
      name: fields.name,
      email: fields.email,
      phone: fields.phone,
      stage: "new",
      channel: opts.channel,
      interest: fields.interest,
      last_contacted_at: opts.receivedAt,
      last_communication_note: fields.lastCommunicationNote,
      marketing_consent: false,
      source_ref: opts.sourceRef,
      campaign: opts.campaign ?? null,
      ...(opts.form ? { ...opts.form.columns, answers: opts.form.answers } : {}),
      ...(opts.formId ? { form_id: opts.formId } : {}),
      ...(opts.language ? { language: opts.language } : {}),
    })
    .select("id")
    .single();
  if (insertError) {
    // Unique (tenant, source_ref) race: another delivery won — treat as duplicate.
    if ((insertError as { code?: string }).code === "23505") {
      return { outcome: "duplicate", leadId: null };
    }
    throw insertError;
  }

  return { outcome: "created", leadId: created.id };
}

function esc(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Best-effort "new lead" alert to the studio's inbox via the platform's Email
 * SENDING path. Deliberately not an Email Routing forward: forwards require a
 * click-verified destination per studio — a per-tenant onboarding task, which
 * the self-onboard rule bans (docs/plans/crm-lead-capture-channels.md).
 * Reply-To is the lead's own address, so the studio answers the inquirer with
 * one click. A failure shows in the studio's Notifications and never affects the capture.
 */
export interface ShootRequestAlert {
  leadId: string;
  packageName: string | null;
  /** YYYY-MM-DD, the day the client asked for. */
  date: string;
}

/** "Friday 4 December 2026" / "יום שישי, 4 בדצמבר 2026" for a YYYY-MM-DD day. */
export function formatRequestDay(date: string, he: boolean): string {
  const day = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(day.getTime())) return date;
  return day.toLocaleDateString(localeFor(he ? "he" : "en"), {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/** Where the studio's Confirm button goes: the lead, with Convert to shoot open. */
export function shootRequestConfirmUrl(tenant: Pick<LeadTenant, "subdomain">, leadId: string): string {
  return `${tenantBaseUrl(tenant.subdomain)}/admin/leads?lead=${encodeURIComponent(leadId)}&confirm=1`;
}

/** The alert's last line: reply to the email, or (a phone number only) call or WhatsApp them. */
export function howToAnswer(fields: Pick<LeadFields, "email" | "phone">, he: boolean): string {
  if (filled(fields.email) || !filled(fields.phone)) {
    return `<p>${he ? "ניתן להשיב ישירות למייל זה כדי לענות לפונה." : "Reply to this email to answer the inquirer directly."}</p>`;
  }
  const number = whatsAppNumber(fields.phone);
  const link = number
    ? ` <a href="https://wa.me/${number}">${he ? "פתיחת שיחה בוואטסאפ" : "Open a WhatsApp chat"}</a>.`
    : "";
  return `<p>${he ? "הושאר מספר טלפון בלי מייל, לכן תשובה למייל הזה לא תגיע אליהם." : "They left a phone number and no email, so a reply to this email won't reach them."}${link}</p>`;
}

/** "Founder places left: 3. Offer this studio one?" in HQ's alert about a new trial studio. */
export interface FounderOfferPrompt {
  placesLeft: number;
  url: string;
}

/** Nothing when no place is left: the owner chooses every founder, so it is only ever a question. */
export function founderOfferHtml(offer: FounderOfferPrompt | null, t: (key: string, vars?: Record<string, string | number>) => string): string {
  if (!offer || offer.placesLeft <= 0) return "";
  return `<p>${esc(t("signup_lead.founder_offer", { count: offer.placesLeft }))}</p>` +
    `<p><a href="${esc(offer.url)}" ` +
    `style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;text-decoration:none;border-radius:6px">` +
    `${esc(t("signup_lead.founder_offer_button"))}</a></p>`;
}

export async function notifyTenantOfLead(
  service: ServiceClient,
  tenant: LeadTenant,
  fields: LeadFields,
  /**
   * OpalSwift's own leads only: "studio_opened", someone HQ already knew opened their studio;
   * "came_back", someone HQ already knew pressed "Try it free" again.
   */
  outcome: "created" | "updated" | "studio_opened" | "came_back",
  shootRequest: ShootRequestAlert | null = null,
  /** At most one alert for this key, however often this runs. Left out: every enquiry is its own alert. */
  once: string | null = null,
  /**
   * OpalSwift's own alert about a new trial studio, while founder places are left (owner, 1 Jan
   * 2027): how many, and the link that opens Founder places with this studio's email filled in.
   */
  founderOffer: FounderOfferPrompt | null = null,
): Promise<void> {
  try {
    const t = copyIn(languageOf(tenant.language_default));
    const he = tenant.language_default === "he";
    const inStudioWords = (text: string) => withStudioWords(text, studioWordsOf(tenant), he ? "he" : "en");
    const requestDay = shootRequest ? formatRequestDay(shootRequest.date, he) : null;
    const subject = shootRequest
      ? `${inStudioWords(he ? "בקשה ל%project_def%" : "%Project% request")}: ${fields.name}, ${requestDay}`
      : outcome === "created"
      ? (he ? `ליד חדש: ${fields.name}` : `New lead: ${fields.name}`)
      : outcome === "studio_opened"
      ? (he ? `סטודיו חדש נפתח: ${fields.name}` : `Studio opened: ${fields.name}`)
      : outcome === "came_back"
      ? t("signup_lead.came_back.subject", { name: fields.name })
      : (he ? `הודעה חדשה מליד קיים: ${fields.name}` : `New message from lead: ${fields.name}`);

    const rows: Array<[string, string | null]> = [
      ...(shootRequest
        ? [
          [he ? "חבילה" : "Package", shootRequest.packageName] as [string, string | null],
          [he ? "תאריך מבוקש" : "Date asked for", requestDay] as [string, string | null],
        ]
        : []),
      [he ? "שם" : "Name", fields.name],
      [he ? "אימייל" : "Email", fields.email],
      [he ? "טלפון" : "Phone", fields.phone],
      [he ? "מתעניין/ת ב" : "Interested in", shootRequest ? null : fields.interest],
      [he ? "ההודעה" : "Message", fields.lastCommunicationNote],
      [t("signup_lead.came_from"), fields.campaign ? campaignText(fields.campaign, he ? "he" : "en") : null],
    ];
    const intro = shootRequest
      ? inStudioWords(he
        ? "התקבלה בקשה ל%project_def%. עדיין לא חויב דבר. אחרי שתאשרו, %the_project% %project:ייקבע|תיקבע% בתאריך הזה והלקוח יקבל במייל הצעת מחיר לאישור ולתשלום המקדמה."
        : "You have a new %project% request. Nothing has been charged. Once you confirm, the %project% is booked on this date and the client is emailed the quote to accept and pay the deposit.")
      : outcome === "studio_opened"
      ? (he
        ? `ליד שכבר נמצא ברשימה פתח סטודיו והתחיל ניסיון חינם (${esc(tenant.name)}).`
        : `Someone already in your leads opened their studio and started the free trial (${esc(tenant.name)}).`)
      : outcome === "came_back"
      ? esc(t("signup_lead.came_back.intro", { studio: tenant.name }))
      : `${he ? "התקבלה פנייה חדשה במערכת הלידים" : "A new inquiry landed in your leads inbox"} (${esc(tenant.name)}).`;
    // The alert still goes out if the link cannot be built (no root domain set).
    let confirmUrl: string | null = null;
    if (shootRequest) {
      try {
        confirmUrl = shootRequestConfirmUrl(tenant, shootRequest.leadId);
      } catch (err) {
        console.error("lead-ingest-core: no Confirm link for the shoot request", err);
      }
    }
    const confirmButton = confirmUrl
      ? `<p><a href="${esc(confirmUrl)}" ` +
        `style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;text-decoration:none;border-radius:6px">` +
        `${he ? inStudioWords("אישור %the_project%") : "Confirm"}</a></p>`
      : "";
    const html = `<!doctype html><html dir="${he ? "rtl" : "ltr"}"><body>` +
      `<p>${intro}</p>` +
      `<table cellpadding="4">` +
      rows
        .filter(([, value]) => value)
        .map(([label, value]) => `<tr><td><b>${label}</b></td><td>${esc(value as string)}</td></tr>`)
        .join("") +
      `</table>` +
      confirmButton +
      founderOfferHtml(founderOffer, t) +
      howToAnswer(fields, he) +
      `</body></html>`;

    const templateName = shootRequest ? "crm_shoot_request" : "crm_new_lead";
    // Written down first, so an alert that never left shows as failed in the studio's
    // Notifications instead of nowhere.
    const { data: logged, error: logError } = await service.from("notification_log").insert({
      tenant_id: tenant.id,
      recipient_email: tenant.contact_email,
      channel: "email",
      template_name: templateName,
      subject,
      body_preview: fields.lastCommunicationNote,
      status: "pending",
      ...(once ? { variables: { dunning_key: once } } : {}),
    }).select("id").single();
    if (once && (logError as { code?: string } | null)?.code === "23505") return;
    // The record is a help; the alert matters more.
    if (logError) console.error("lead-ingest-core: lead alert not written down", logError.message);
    const saveResult = async (result: Record<string, unknown>) => {
      if (!logged?.id) return;
      const { error } = await service.from("notification_log").update(result).eq("id", logged.id).eq("tenant_id", tenant.id);
      if (error) console.error("lead-ingest-core: lead alert result not saved", error.message);
    };

    try {
      const sender = resolveTenantSender(tenant);
      const send = await sendHtmlEmail({
        to: tenant.contact_email,
        from: sender.from,
        subject,
        html,
        replyTo: fields.email ?? sender.replyTo,
      });
      await saveResult({ status: "sent", sent_at: new Date().toISOString(), external_msg_id: send.id });
    } catch (err) {
      // "failed" frees the once key, so the next visit alerts again. No answer from the mail
      // service may mean that it went, so that one stays "pending" and keeps the key.
      const known = !(err instanceof EmailResultUnknownError);
      await saveResult({ ...(known ? { status: "failed" } : {}), failure_reason: String(err).slice(0, 500) });
      throw err;
    }
  } catch (err) {
    console.error("lead-ingest-core: lead notification failed (capture unaffected)", err);
    await reportEdgeError(err, "lead-alert", { tenant_id: tenant.id });
  }
}
