import { FEATURES, type FeatureKey } from './config/feature-registry.js'

/**
 * Notifications for every kind of business (owner, 24 Dec 2026): what each studio sees in
 * Notifications (Compose, History, Automatic emails) follows how it works with clients, set
 * once here. Classes, Appointments and Projects are the ticks in Settings › Your business;
 * a feature the studio has switched off hides what needs it. Nothing is chosen by business type.
 */
export interface NotificationModes {
  classes: boolean
  appointments: boolean
  projects: boolean
}

/** What a studio does, plus whether it has a feature on (useHasFeature in the app). */
export interface NotificationContext extends NotificationModes {
  has: (feature: FeatureKey) => boolean
  /**
   * The studio has unticked Classes but still has open class enrolments, which keep billing and
   * keep getting class emails. It keeps every class setting it had (owner, 24 Dec 2026: no place
   * where something can be done today may disappear).
   */
  hasClassEnrolments?: boolean
}

/**
 * The letters for the ways a studio works, in a fixed order: c (classes), a (appointments),
 * p (projects), e.g. "ca". "none" when nothing is ticked. Wording that names what clients book
 * picks its key by this, so a studio never reads about a way of working it doesn't use.
 */
export type WorkModesKey = 'c' | 'a' | 'p' | 'ca' | 'cp' | 'ap' | 'cap' | 'none'

export function workModesKey(m: NotificationModes): WorkModesKey {
  const k = `${m.classes ? 'c' : ''}${m.appointments ? 'a' : ''}${m.projects ? 'p' : ''}`
  return (k || 'none') as WorkModesKey
}

/**
 * Who a message from Compose can go to. "all" is everyone with a class or booking now; "everyone"
 * is every client, past and imported too. "offering" is the people booked on one package or service.
 */
export const BLAST_AUDIENCES = ['all', 'everyone', 'level', 'class', 'offering', 'leads'] as const
export type BlastAudience = (typeof BLAST_AUDIENCES)[number]

const AUDIENCE_SHOWN: Readonly<Record<BlastAudience, (m: NotificationModes) => boolean>> = {
  all: () => true,
  everyone: () => true,
  level: (m) => m.classes,
  class: (m) => m.classes,
  offering: (m) => m.appointments || m.projects,
  leads: () => true,
}

/** The audiences a studio sees in Compose, in the order shown. */
export function blastAudiencesFor(
  m: NotificationModes,
  options: { byOffering?: boolean; everyone?: boolean } = {},
): BlastAudience[] {
  return BLAST_AUDIENCES.filter(
    (a) =>
      AUDIENCE_SHOWN[a](m) &&
      (a !== 'offering' || options.byOffering !== false) &&
      (a !== 'everyone' || options.everyone === true),
  )
}

/** The groups on Automatic emails, in the order shown. */
export const NOTIFICATION_GROUPS = ['classes', 'appointments', 'projects', 'payments'] as const
export type NotificationGroup = (typeof NOTIFICATION_GROUPS)[number]

const GROUP_SHOWN: Readonly<Record<NotificationGroup, (c: NotificationContext) => boolean>> = {
  classes: (c) => c.classes || c.hasClassEnrolments === true,
  appointments: (c) => c.appointments && c.has(FEATURES.scheduling.clientBooking),
  projects: (c) => c.projects && c.has(FEATURES.billing.quotes),
  payments: () => true,
}

/**
 * Every automatic email with a place on Automatic emails: its group and, where it needs more
 * than its group, the feature it needs. `class_emails` is the class reminders box (morning
 * reminder, no-class notice, reminders to enrol and closed dates).
 */
export const AUTOMATIC_EMAILS = [
  { key: 'class_emails', group: 'classes' },
  { key: 'enrolment_confirmation', group: 'classes' },
  { key: 'unpaid_reminder', group: 'classes' },
  { key: 'monthly_reminder', group: 'classes' },
  { key: 'most_paid_line', group: 'classes' },
  { key: 'appointment_confirmation', group: 'appointments' },
  { key: 'appointment_reminder', group: 'appointments' },
  { key: 'quote_sent', group: 'projects' },
  { key: 'quote_nudge', group: 'projects' },
  { key: 'booking_confirmed', group: 'projects' },
  { key: 'shoot_reminder', group: 'projects' },
  { key: 'payment_due_reminder', group: 'projects' },
  { key: 'shoot_thank_you', group: 'projects' },
  { key: 'gallery_ready', group: 'projects', needs: FEATURES.media.galleryGated },
  { key: 'review_request', group: 'projects', needs: FEATURES.media.galleryGated },
  { key: 'card_renewal', group: 'payments', needs: FEATURES.billing.recurring },
  { key: 'payment_proof_reminder', group: 'payments' },
  { key: 'form_reminder', group: 'payments', needs: FEATURES.people.waivers },
] as const satisfies ReadonlyArray<{ key: string; group: NotificationGroup; needs?: FeatureKey }>

export type AutomaticEmailEntry = (typeof AUTOMATIC_EMAILS)[number]
export type AutomaticEmailId = AutomaticEmailEntry['key']

/** Whether this studio sees an automatic email on Automatic emails. */
export function automaticEmailShown(key: AutomaticEmailId, c: NotificationContext): boolean {
  const entry = AUTOMATIC_EMAILS.find((e) => e.key === key)
  if (!entry) return false
  if (!GROUP_SHOWN[entry.group](c)) return false
  return !('needs' in entry) || c.has(entry.needs)
}

/** The groups this studio sees, each with its emails, in the order shown. Empty groups are left out. */
export function automaticEmailGroupsFor(c: NotificationContext): Array<{ group: NotificationGroup; keys: AutomaticEmailId[] }> {
  return NOTIFICATION_GROUPS.map((group) => ({
    group,
    keys: AUTOMATIC_EMAILS.filter((e) => e.group === group && automaticEmailShown(e.key, c)).map((e) => e.key),
  })).filter((g) => g.keys.length > 0)
}

/**
 * History: the plain name of each email the app logs (notification_log.template_name), as the
 * key of its words under notification_names in the app's wording. An email the list doesn't
 * know shows as "Email", never as its code.
 */
const LOGGED_EMAIL_NAMES: Readonly<Record<string, string>> = {
  admin_announcement: 'announcement',
  auto_email: 'own_auto_email',
  class_reminder_morning: 'class_reminder',
  class_no_class_notice: 'no_class_notice',
  class_cancellation: 'class_cancelled',
  class_move: 'class_move',
  enrol_reminder_auto: 'enrol_reminder',
  enrol_reminder: 'enrol_reminder',
  enrolment_confirmation: 'enrolment_confirmation',
  welcome: 'enrolment_confirmation',
  waiting_list_offer: 'waiting_list',
  trial_reminder_morning: 'trial_reminder',
  trial_booked_confirmation: 'trial_booked',
  trial_offer: 'trial_offer',
  crm_lead_trial_sign: 'trial_form',
  crm_new_lead: 'new_lead',
  crm_lead_thank_you: 'lead_thank_you',
  lead_followup_digest: 'lead_digest',
  lead_form_link: 'form_link',
  lead_form_web_instructions: 'form_link',
  lead_class_link: 'booking_link',
  lead_booking_link: 'booking_link',
  payment_reminder: 'payment_reminder',
  monthly_fee_notice: 'monthly_fee_notice',
  payment_proof: 'payment_proof',
  payment_proof_reminder: 'payment_proof_reminder',
  appointment_confirmation: 'appointment_confirmation',
  appointment_tenant_notification: 'new_booking',
  booking_moved: 'booking_moved',
  booking_changed_by_client: 'booking_moved',
  quote_sent: 'quote_sent',
  booking_confirmed: 'booking_confirmed',
  shoot_reminder: 'project_reminder',
  shoot_thank_you: 'thank_you',
  shoot_cancelled: 'project_cancelled',
  gallery_ready: 'gallery_ready',
  review_request: 'review_request',
  contract_signed_client: 'contract_signed',
  contract_signed_studio: 'contract_signed',
  contract_link: 'contract_link',
  waiver_link: 'form_link',
  card_link: 'card_link',
  enrolment_link: 'enrolment_link',
  booking_hold_expiring: 'booking_hold',
  booking_hold_released: 'booking_hold',
  booking_pay_later: 'payment_reminder',
  payment_document: 'payment_document',
  payment_confirmation: 'payment_confirmation',
  appointment_reminder: 'appointment_reminder',
  quote_nudge: 'quote_nudge',
  waiver_reminder: 'form_reminder',
  waiver_cancelled: 'form_cancelled',
  photo_shop_link: 'photo_shop_link',
  photo_order_cash: 'photo_order',
  photo_order_pay_direct: 'photo_order',
  photo_order_paid: 'photo_order',
  photo_order_delivered: 'photo_order_delivered',
  photo_order_proof: 'payment_proof',
  photo_order_proof_reminder: 'payment_proof_reminder',
  shop_order_placed: 'shop_order',
  shop_order_paid: 'shop_order',
  shop_order_ready: 'shop_order_ready',
  shop_order_sent_in: 'payment_proof',
  otp: 'sign_in_code',
  otp_code: 'sign_in_code',
  magic_link: 'sign_in_code',
}

/** The words key (under notification_names) for a logged email. */
export function loggedEmailNameKey(templateName: string | null | undefined): string {
  return LOGGED_EMAIL_NAMES[(templateName ?? '').trim()] ?? 'other'
}

/** Every words key loggedEmailNameKey can give (the wording test checks each has EN and HE). */
export const LOGGED_EMAIL_NAME_KEYS: readonly string[] = [...new Set([...Object.values(LOGGED_EMAIL_NAMES), 'other'])]
