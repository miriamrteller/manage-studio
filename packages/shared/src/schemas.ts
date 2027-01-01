import { z } from 'zod';
import { ISSUED_DOCUMENT_KINDS } from './documentKind.js';
import { ENGAGEMENT_STATUSES } from './enrolmentStatuses.js';
import { DEFAULT_CURRENCY } from './currency.js';
import { PERSON_STATUSES } from './personStatus.js';
import { FINANCE_PERIOD_KEYS } from './financePeriods.js';
import { PAYMENT_METHODS } from './paymentMethods.js';

/**
 * Zod schemas for type-safe validation
 * Use on all external data: API responses, form inputs, webhooks
 * NO ANY TYPES - all data validated at runtime
 */

// Base types
export const UUIDSchema = z.string().guid();

export const EmailSchema = z.string().email('Invalid email address');

export const PhoneSchema = z.string().regex(
  /^\+972\d{9}$/,
  'Must be a valid Israeli phone number'
);

export const CurrencySchema = z.number().int().nonnegative();

export const DateSchema = z.string().date('Invalid date format');

/** HH:MM string; accepts Postgres TIME (HH:MM:SS) and normalizes to HH:MM */
export const TimeSchema = z.string()
  .regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Invalid time format (HH:MM)')
  .transform((val) => val.slice(0, 5));

/** Accepts Postgres / Supabase timestamptz strings (lenient vs strict ISO). */
export const TimestampSchema = z.string().refine(
  (val) => !Number.isNaN(Date.parse(val)),
  { message: 'Invalid datetime' }
);

// Tenant configuration
export const TenantSchema = z.object({
  id: UUIDSchema,
  name: z.string().min(1),
  subdomain: z.string().min(1),
  language: z.enum(['he', 'en']).default('he'),
  country: z.enum(['IL', 'US']).default('IL'),
  currency: z.string().default(DEFAULT_CURRENCY),
});

export type Tenant = z.infer<typeof TenantSchema>;

// Tenant white-label configuration (brand customization)
export const TenantWhiteLabelSchema = z.object({
  primary_color: z.string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Must be a valid hex color (e.g., #76335a)')
    .default('#2563eb'),
  secondary_color: z.string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Must be a valid hex color')
    .optional(),
  accent_color: z.string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Must be a valid hex color')
    .optional(),
  logo: z.object({
    url: z.string().url('Invalid logo URL'),
    height: z.string().optional(),
  }).optional(),
  logo_dark: z.object({
    url: z.string().url('Invalid dark mode logo URL'),
    height: z.string().optional(),
  }).optional(),
});

export type TenantWhiteLabel = z.infer<typeof TenantWhiteLabelSchema>;

// User profile
export const UserProfileSchema = z.object({
  id: UUIDSchema,
  email: EmailSchema,
  tenant_id: UUIDSchema,
  role: z.array(z.string()), // ['parent'], ['teacher', 'parent'], etc.
  person_id: UUIDSchema.nullable(),
  language: z.enum(['he', 'en']).nullable().optional(), // User override (NULL = use tenant)
  country: z.enum(['IL', 'US']).nullable().optional(), // User override (NULL = use tenant)
  created_at: TimestampSchema,
});

export type UserProfile = z.infer<typeof UserProfileSchema>;

// Login form (magic link)
export const LoginFormSchema = z.object({
  email: EmailSchema,
});

export type LoginForm = z.infer<typeof LoginFormSchema>;

// Password login form — complexity rules apply when setting a password, not at sign-in
export const PasswordLoginSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1, 'Password is required'),
});

export type PasswordLogin = z.infer<typeof PasswordLoginSchema>;

/** Rules for new passwords (portal set-password, etc.) */
export const NewPasswordSchema = z
  .string()
  .min(6, 'Password must be at least 6 characters')
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
  .regex(/[0-9]/, 'Password must contain at least one number');

export type NewPassword = z.infer<typeof NewPasswordSchema>;

// Public class (for landing page — matches get_public_offerings_by_subdomain RPC)
export const PublicOfferingSchema = z.object({
  id: UUIDSchema,
  tenant_id: UUIDSchema,
  name: z.string().min(1),
  category_id: UUIDSchema.nullable().optional(),
  category_name: z.string().nullable().optional(),
  season_id: UUIDSchema.nullable().optional(),
  season_start_date: z.string().date().nullable().optional(),
  updated_at: TimestampSchema.optional(),
  day_of_week: z.number().int().min(0).max(6).nullable().optional(),
  start_time: TimeSchema,
  end_time: TimeSchema,
  price_minor: z.number().nonnegative(),
  currency: z.string().optional(),
  max_capacity: z.number().positive(),
  min_age: z.number().int().nonnegative().nullable().optional(),
  max_age: z.number().int().nonnegative().nullable().optional(),
  cover_image_path: z.string().nullable().optional(),
  billing_mode: z.enum(['one_time', 'recurring']).default('one_time'),
  billing_interval: z.enum(['monthly', 'quarterly', 'annual']).nullable().optional(),
  current_engagements: z.number().nonnegative().optional(),
  waiver_required: z.boolean().optional(),
  location: z.string().max(500).nullable().optional(),
});

export type PublicOffering = z.infer<typeof PublicOfferingSchema>;

// Person (aligned with migration 20260526000200_people.sql)
export const PersonSchema = z.object({
  id: UUIDSchema,
  tenant_id: UUIDSchema,
  user_profile_id: UUIDSchema.nullable(),
  account_id: UUIDSchema.nullable(),
  name: z.string().min(1),
  email: z.string().email().nullable(),
  date_of_birth: DateSchema.nullable(),
  medical_notes: z.string().nullable(),
  allergies: z.string().nullable(),
  emergency_contact_name: z.string().nullable().optional(),
  emergency_contact_phone: z.string().nullable().optional(),
  photo_consent: z.boolean().default(false),
  media_consent: z.boolean().default(false),
  status: z.enum(PERSON_STATUSES).default('active'),
  waiver_accepted_at: TimestampSchema.nullable().optional(),
  waiver_version: z.string().nullable().optional(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema.optional(),
  /** "No receipts sent, and no sign-in, for this client" (set_client_no_receipts). */
  no_receipts_or_sign_in: z.boolean().optional(),
  /** Computed client-side from date_of_birth; not a DB column */
  is_minor: z.boolean().optional(),
});

export type Person = z.infer<typeof PersonSchema>;

// Billing account (migration 20260526001000_billing_accounts.sql)
/**
 * billing_accounts as stored (migration 20260608001100). The payer is a person (person_id)
 * or a household (account_id); name, email and phone live on that person. business_name /
 * business_tax_id are the optional BUYER details for business invoices. Payment methods are
 * not columns: cards are saved tokens (get_billing_account_payment_method), cash and bank
 * transfers are per payment.
 */
export const BillingAccountSchema = z.object({
  id: UUIDSchema,
  tenant_id: UUIDSchema,
  account_id: UUIDSchema.nullable().optional(),
  person_id: UUIDSchema.nullable().optional(),
  business_name: z.string().nullable().optional(),
  business_tax_id: z.string().nullable().optional(),
  status: z.enum(['active', 'inactive', 'archived']).default('active'),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});

export type BillingAccount = z.infer<typeof BillingAccountSchema>;

/** What an admin may change on a billing account: business invoice details and status. */
export const BillingAccountUpdateSchema = z.object({
  business_name: z
    .string()
    .trim()
    .max(200)
    .transform((v) => v || null)
    .nullable()
    .optional(),
  business_tax_id: z
    .string()
    .trim()
    .max(32)
    .transform((v) => v || null)
    .nullable()
    .optional(),
  status: z.enum(['active', 'inactive', 'archived']).optional(),
});

export type BillingAccountUpdate = z.infer<typeof BillingAccountUpdateSchema>;

// Contact preferences
export const ContactPreferencesSchema = z.object({
  id: UUIDSchema,
  tenant_id: UUIDSchema,
  person_id: UUIDSchema.nullable(),
  account_member_id: UUIDSchema.nullable().optional(),
  /** Not a DB column — optional on read for client enrichment. */
  email: z.string().email().nullable().optional(),
  email_opted_in: z.boolean().default(true),
  whatsapp_number: z.string().nullable(),
  whatsapp_opted_in: z.boolean().default(false),
  whatsapp_verified: z.boolean().default(false),
  notify_offering_cancellation: z.boolean().default(true),
  notify_payment_due: z.boolean().default(true),
  notify_waitlist: z.boolean().default(true),
  notify_schedule_change: z.boolean().default(true),
  notify_announcements: z.boolean().default(true),
  preferred_channel: z.enum(['email', 'whatsapp', 'voice']).default('email'),
  language: z.enum(['he', 'en']).default('he'),
});

export type ContactPreferences = z.infer<typeof ContactPreferencesSchema>;

// Family (group of related people)
// Contact columns (name, contact_person_name, contact_email, contact_phone) were added via
// Migration 004000 and are nullable for backwards compatibility with existing rows.
// Account (household) — primary contact is people row via person_id
export const AccountSchema = z.object({
  id: UUIDSchema,
  tenant_id: UUIDSchema,
  name: z.string().nullable().optional(),
  person_id: UUIDSchema,
  /** Founding family: keeps the early price per class for terms starting until this date (YYYY-MM-DD). */
  early_price_until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  created_at: TimestampSchema,
});

export type Account = z.infer<typeof AccountSchema>;

// Account member links a guardian person to an account
export const AccountMemberSchema = z.object({
  id: UUIDSchema,
  tenant_id: UUIDSchema,
  account_id: UUIDSchema,
  user_profile_id: UUIDSchema.nullable(),
  person_id: UUIDSchema,
  role: z.enum(['account_holder', 'member', 'sibling', 'adult_student']),
  created_at: TimestampSchema,
});

export type AccountMember = z.infer<typeof AccountMemberSchema>;

// Term (semester/academic period)
// DB status CHECK: ('upcoming', 'active', 'completed', 'archived')
export const SeasonSchema = z.object({
  id: UUIDSchema,
  tenant_id: UUIDSchema,
  name: z.string().min(1, 'Term name required'),
  start_date: z.string().date('Invalid date format'),
  end_date: z.string().date('Invalid date format'),
  status: z.enum(['upcoming', 'active', 'completed', 'archived']).default('upcoming'),
  created_at: TimestampSchema,
}).refine((data) => new Date(data.end_date) > new Date(data.start_date), {
  message: 'End date must be after start date',
  path: ['end_date'],
});

// Creatable/updatable term (excludes id, tenant_id, created_at)
export const CreateSeasonSchema = z.object({
  name: z.string().min(1, 'Term name required'),
  start_date: z.string().date('Invalid date format'),
  end_date: z.string().date('Invalid date format'),
  status: z.enum(['upcoming', 'active', 'completed', 'archived']).default('upcoming'),
}).partial().refine((data) => {
  // Skip validation if both dates are missing (partial update)
  if (!data.start_date || !data.end_date) return true;
  return new Date(data.end_date) > new Date(data.start_date);
}, {
  message: 'End date must be after start date',
  path: ['end_date'],
});

export type Season = z.infer<typeof SeasonSchema>;
export type CreateSeason = z.infer<typeof CreateSeasonSchema>;

// Level (e.g., Grade 1, Grade 2, Beginner, Advanced)
export const CategorySchema = z.object({
  id: UUIDSchema,
  tenant_id: UUIDSchema,
  name: z.string().min(1, 'Level name required'),
  sort_order: z.number().int().nonnegative('Sort order must be >= 0'),
  created_at: TimestampSchema,
});

export type Category = z.infer<typeof CategorySchema>;

// Class (a course offered in a term at a specific level)
// DB: category_id nullable, day_of_week nullable, status includes 'full',
//     has is_public, billing_frequency, currency; staff_id added via Migration 004100
export const OfferingSchema = z.object({
  id: UUIDSchema,
  tenant_id: UUIDSchema,
  season_id: UUIDSchema.nullable().optional(),
  category_id: UUIDSchema.nullable().optional(),
  staff_id: UUIDSchema.nullable().optional(),
  name: z.string().min(1, 'Class name required'),
  max_capacity: z.number().positive('Max capacity must be > 0'),
  min_age: z.number().int().nonnegative().nullable().optional(),
  max_age: z.number().int().nonnegative().nullable().optional(),
  cover_image_path: z.string().nullable().optional(),
  price_minor: z.number().nonnegative('Price must be >= 0'),
  currency: z.string().default(DEFAULT_CURRENCY),
  // 'class' = weekly group offering (enrolment); 'appointment' = 1:1 bookable service.
  offering_type: z.enum(['class', 'appointment']).default('class'),
  // Appointment length in minutes; required for appointments, unused for classes.
  duration_mins: z.number().int().positive().nullable().optional(),
  day_of_week: z.number().int().min(0).max(6).nullable().optional(),
  // Weekly slot: present for classes, null for appointments.
  start_time: TimeSchema.nullable().optional(),
  end_time: TimeSchema.nullable().optional(),
  is_public: z.boolean().default(true),
  billing_mode: z.enum(['one_time', 'recurring']).default('one_time'),
  delivery_mode: z.enum(['scheduled', 'intangible']).default('scheduled'),
  billing_interval: z.enum(['monthly', 'quarterly', 'annual']).nullable().optional(),
  /** Term pricing: price of one class; set = families pay the term's classes, up front or monthly. */
  price_per_class_minor: z.number().int().positive().nullable().optional(),
  /** Term pricing: price of one class for families who enrolled by the studio's early date. */
  early_price_per_class_minor: z.number().int().positive().nullable().optional(),
  /** Term pricing: a class never costs less than this after all discounts (owner rule, 25 Nov 2026). */
  min_price_per_class_minor: z.number().int().positive().nullable().optional(),
  status: z.enum(['active', 'cancelled', 'full']).default('active'),
  waiver_required: z.boolean().default(true),
  location: z.string().max(500).nullable().optional(),
  created_at: TimestampSchema,
}).refine((data) => {
  if (data.delivery_mode === 'intangible') return true;
  if (!data.start_time || !data.end_time) return true;
  return data.start_time < data.end_time;
}, {
  message: 'End time must be after start time',
  path: ['end_time'],
});

export type Offering = z.infer<typeof OfferingSchema>;

// Per-type config schemas for requirement_templates.config JSONB
// age_range is NOT here — it is a direct typed column on classes (min_age / max_age)
export const GenderConfigSchema = z.object({
  allowed_genders: z.array(z.enum(['male', 'female'])).min(1),
});
export const LevelConfigSchema = z.object({
  category_id: UUIDSchema,
});
export const DocumentConfigSchema = z.object({
  doc_type: z.string().min(1),
});
export const ManualReviewConfigSchema = z.object({});

export const RequirementConfigSchema = z.discriminatedUnion('requirement_type', [
  z.object({ requirement_type: z.literal('gender'),             config: GenderConfigSchema }),
  z.object({ requirement_type: z.literal('level'),              config: LevelConfigSchema }),
  z.object({ requirement_type: z.literal('document_submitted'), config: DocumentConfigSchema }),
  z.object({ requirement_type: z.literal('manual_review'),      config: ManualReviewConfigSchema }),
]);

export type RequirementConfig =
  | { requirement_type: 'gender';             config: z.infer<typeof GenderConfigSchema> }
  | { requirement_type: 'level';              config: z.infer<typeof LevelConfigSchema> }
  | { requirement_type: 'document_submitted'; config: z.infer<typeof DocumentConfigSchema> }
  | { requirement_type: 'manual_review';      config: z.infer<typeof ManualReviewConfigSchema> };

// Requirement template — tenant's reusable library entry
export const RequirementTemplateSchema = z.object({
  id: UUIDSchema,
  tenant_id: UUIDSchema,
  name: z.string(),
  requirement_type: z.string(),
  config: z.record(z.string(), z.unknown()),
  display_text: z.string().nullable().optional(),
  is_hard_block: z.boolean().default(true),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});

export type RequirementTemplate = z.infer<typeof RequirementTemplateSchema>;

// Class requirement — links a class to a requirement template (or stores inline config)
export const OfferingRequirementSchema = z.object({
  id: UUIDSchema,
  tenant_id: UUIDSchema,
  offering_id: UUIDSchema,
  requirement_template_id: UUIDSchema.nullable().optional(),
  config: z.record(z.string(), z.unknown()).nullable().optional(),
  created_at: TimestampSchema,
});

export type OfferingRequirement = z.infer<typeof OfferingRequirementSchema>;

// Enrolment (person enrolled in a class for a term)
export const EngagementSchema = z.object({
  id: UUIDSchema,
  tenant_id: UUIDSchema,
  person_id: UUIDSchema,
  offering_id: UUIDSchema,
  season_id: UUIDSchema.nullable().optional(),
  billing_account_id: UUIDSchema.nullable().optional(),
  age_override_at: TimestampSchema.nullable().optional(),
  age_override_by: UUIDSchema.nullable().optional(),
  age_override_reason: z.string().max(500).nullable().optional(),
  age_review_note: z.string().max(1000).nullable().optional(),
  age_at_season_start: z.number().int().nonnegative().nullable().optional(),
  status: z
    .enum(ENGAGEMENT_STATUSES)
    .default('pending_payment'),
  payment_received_at: TimestampSchema.nullable().optional(),
  cancelled_at: TimestampSchema.nullable().optional(),
  cancellation_reason: z.string().max(500).nullable().optional(),
  cancelled_by: UUIDSchema.nullable().optional(),
  payment_dunning_attempt_count: z.number().int().nonnegative().default(0).optional(),
  payment_dunning_next_at: TimestampSchema.nullable().optional(),
  waiver_evidence_id: UUIDSchema.nullable().optional(),
  /**
   * Set when a paid place was kept past the form deadline without a signed form (owner rule: a
   * paid place is kept). The place is active; the form is still owed and its link still works.
   * Cleared when the form is signed.
   */
  form_missing_since: TimestampSchema.nullable().optional(),
  /** Term pricing: monthly payments or the whole term up front (null = not term-priced). */
  pay_plan: z.enum(['monthly', 'upfront']).nullable().optional(),
  /** Term pricing: the calculation the family saw (see termPricing.ts). */
  term_price: z.record(z.string(), z.unknown()).nullable().optional(),
  /** The client's own price a month (a fixed special price), minor units. */
  own_monthly_minor: z.number().int().positive().nullable().optional(),
  own_upfront_minor: z.number().int().positive().nullable().optional(),
  /** Class discount off the class price, set by the database at enrolment (per month for monthly classes). */
  discount_minor: z.number().int().nonnegative().optional(),
  /** A first-payment coupon: comes off the first payment only. */
  first_discount_minor: z.number().int().nonnegative().optional(),
  coupon_id: UUIDSchema.nullable().optional(),
  discount_lines: z
    .array(
      z.object({
        kind: z.enum(['sibling', 'extra_class', 'early_bird', 'client', 'coupon']),
        amount_minor: z.number().int().positive(),
        first_only: z.boolean().optional(),
        code: z.string().optional(),
      }),
    )
    .optional(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema.optional(),
});

export type Engagement = z.infer<typeof EngagementSchema>;

export const CancelEnrolmentInputSchema = z.object({
  engagementId: z.string().guid(),
  reason: z.string().max(500).optional(),
});

// Class session (individual meeting of a class)
export const OfferingSessionSchema = z.object({
  id: UUIDSchema,
  tenant_id: UUIDSchema,
  offering_id: UUIDSchema,
  session_date: z.string().date('Invalid date format'),
  start_time: TimeSchema,
  end_time: TimeSchema,
  created_at: TimestampSchema,
});

export type OfferingSession = z.infer<typeof OfferingSessionSchema>;

// Teacher profile
export const StaffSchema = z.object({
  id: UUIDSchema,
  tenant_id: UUIDSchema,
  /** The teacher's login, once they have signed in with this email (set by link_my_teacher_login). */
  user_profile_id: UUIDSchema.nullable().optional(),
  name: z.string().min(1, 'Teacher name required'),
  email: z.string().email().nullable().optional(),
  phone: z.string().nullable().optional(),
  /** The database CHECK allows 'hourly', 'salary' or 'freelance'; not used by the app yet. */
  contract_type: z.string().nullable().optional(),
  hourly_rate_minor: z.number().nonnegative().nullable().optional(),
  created_at: TimestampSchema,
});

export type Staff = z.infer<typeof StaffSchema>;

// Notification log (audit trail for all sent notifications)
export const NotificationLogSchema = z.object({
  id: UUIDSchema,
  tenant_id: UUIDSchema,
  recipient_person_id: UUIDSchema.nullable().optional(),
  recipient_account_member_id: UUIDSchema.nullable().optional(),
  recipient_email: z.string().email().nullable().optional(),
  recipient_phone: z.string().regex(/^\+\d{1,15}$/, 'Invalid E.164 phone format').nullable().optional(),
  channel: z.enum(['email', 'whatsapp', 'voice']),
  template_name: z.string().min(1, 'Template name required'),
  variables: z.record(z.string(), z.unknown()).nullable().optional(),
  subject: z.string().nullable().optional(),
  body_preview: z.string().nullable().optional(),
  external_msg_id: z.string().nullable().optional(),
  status: z.enum(['sent', 'delivered', 'read', 'failed', 'bounced', 'pending']).default('sent'),
  failure_reason: z.string().nullable().optional(),
  created_at: TimestampSchema.optional(),
  sent_at: TimestampSchema.nullable().optional(),
});

export type NotificationLog = z.infer<typeof NotificationLogSchema>;

// Audit log (immutable record of all data changes)
export const AuditLogSchema = z.object({
  id: UUIDSchema,
  tenant_id: UUIDSchema,
  actor_id: UUIDSchema.nullable().optional(),
  actor_email: z.string().email().nullable().optional(),
  action: z.string().min(1, 'Action required'),
  entity_type: z.string().min(1, 'Entity type required'),
  entity_id: UUIDSchema.nullable().optional(),
  before_state: z.record(z.string(), z.unknown()).nullable().optional(),
  after_state: z.record(z.string(), z.unknown()).nullable().optional(),
  ip_address: z.union([z.ipv4(), z.ipv6()]).nullable().optional(),
  created_at: TimestampSchema,
});

export type AuditLog = z.infer<typeof AuditLogSchema>;

// Tenant notification templates (per-tenant email/WhatsApp templates)
export const TenantNotificationTemplateSchema = z.object({
  id: UUIDSchema,
  tenant_id: UUIDSchema,
  channel: z.enum(['email', 'whatsapp', 'voice']),
  template_name: z.string().min(1, 'Template name required'),
  twilio_content_sid: z.string().nullable().optional(),
  email_template_id: z.string().nullable().optional(),
  voice_script_sid: z.string().nullable().optional(),
  version: z.number().int().positive().default(1),
  status: z.enum(['pending', 'approved', 'rejected']).default('pending'),
  approval_date: TimestampSchema.nullable().optional(),
  approval_notes: z.string().nullable().optional(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});

export type TenantNotificationTemplate = z.infer<typeof TenantNotificationTemplateSchema>;

// Expense categories (per-tenant, configurable by school)
export const ExpenseCategorySchema = z.object({
  id: UUIDSchema,
  tenant_id: UUIDSchema,
  name: z.string().min(1, 'Category name required').max(100),
  description: z.string().max(500).nullable().optional(),
  color: z.string().regex(/^#[0-9A-F]{6}$/i, 'Invalid hex color format').nullable().optional(),
  is_vat_eligible: z.boolean().default(true),
  is_active: z.boolean().default(true),
  sort_order: z.number().int().nonnegative().default(0),
  /** Set when the row is a common category (expense_category_catalog): shown in the reader's language. */
  catalog_key: z.string().nullable().optional(),
  catalog: z.object({ name_en: z.string(), name_he: z.string() }).nullable().optional(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});

export type ExpenseCategory = z.infer<typeof ExpenseCategorySchema>;

// =============================================================================
// Finance admin — hub summary, expenses, payments log
// =============================================================================

export const FinanceSummarySchema = z.object({
  net_revenue_minor: z.number().int(),
  payment_count: z.number().int().nonnegative(),
  outstanding_engagements: z.number().int().nonnegative(),
  failed_payments_7d: z.number().int().nonnegative(),
  net_expenses_minor: z.number().int(),
});

export type FinanceSummary = z.infer<typeof FinanceSummarySchema>;

export const ExpenseSchema = z.object({
  id: UUIDSchema,
  tenant_id: UUIDSchema,
  category_id: UUIDSchema,
  description: z.string().min(1).max(500),
  pretax_amount_minor: z.number().int(),
  /** VAT printed on the receipt; negative only on a correction. */
  vat_amount_minor: z.number().int(),
  total_amount_minor: z.number().int(),
  currency: z.string().min(1),
  supplier_name: z.string().nullable().optional(),
  supplier_vat_number: z.string().nullable().optional(),
  receipt_storage_path: z.string().nullable().optional(),
  expense_date: DateSchema,
  corrects_expense_id: UUIDSchema.nullable().optional(),
  created_by: UUIDSchema,
  created_at: TimestampSchema,
});

export type Expense = z.infer<typeof ExpenseSchema>;

export const ExpenseCreateInputSchema = z.object({
  p_expense_id: UUIDSchema,
  p_category_id: UUIDSchema,
  p_description: z.string().min(1).max(500),
  p_pretax_amount_minor: z.number().int(),
  p_vat_amount_minor: z.number().int(),
  p_total_amount_minor: z.number().int(),
  p_currency: z.string().min(1),
  p_supplier_name: z.string().max(200).nullable().optional(),
  p_supplier_vat_number: z.string().max(20).nullable().optional(),
  p_receipt_storage_path: z.string().nullable().optional(),
  p_expense_date: DateSchema,
  p_corrects_expense_id: UUIDSchema.nullable().optional(),
});

export type ExpenseCreateInput = z.infer<typeof ExpenseCreateInputSchema>;

const PaymentLogPersonSchema = z.object({ id: UUIDSchema, name: z.string() }).nullable();
const PaymentLogOfferingSchema = z.object({ id: UUIDSchema, name: z.string() }).nullable();
const PaymentLogEngagementSchema = z.object({
  id: UUIDSchema,
  status: z.string(),
  booked_starts_at: z.string().nullable().optional(),
  /** Set for a project (a shoot), which has its own page. */
  job_details: z.unknown().optional(),
}).nullable();

/**
 * Tax document actually issued for a payment (payments.issued_document_kind).
 * Null = unknown (the provider issued it and didn't say which) or none yet.
 */
export const IssuedDocumentKindSchema = z.enum(ISSUED_DOCUMENT_KINDS);

/** Document queue rows embedded on a payment (latest attempt decides the "no document" reason). */
export const PaymentLogDocumentQueueSchema = z.object({
  // Strings, not enums: a new queue status must not break the payments log.
  status: z.string(),
  document_kind: z.string(),
  created_at: TimestampSchema,
  last_error: z.string().nullable().optional(),
});

export const PaymentLogRowSchema = z.object({
  id: UUIDSchema,
  person_id: UUIDSchema.nullable().optional(),
  account_id: UUIDSchema.nullable().optional(),
  offering_id: UUIDSchema.nullable().optional(),
  engagement_id: UUIDSchema.nullable().optional(),
  pretax_amount_minor: z.number().int(),
  vat_amount_minor: z.number().int(),
  total_amount_minor: z.number().int(),
  currency: z.string(),
  status: z.enum([
    'pending',
    'succeeded',
    'failed',
    'refunded',
    'partially_refunded',
    'disputed',
  ]),
  charge_type: z.enum(['initial', 'renewal', 'setup', 'adjustment', 'refund']),
  provider: z.string(),
  payment_method: z.enum(PAYMENT_METHODS).nullable().optional(),
  /** 'other': the studio's own way it was paid by ("Zelle"). */
  payment_method_name: z.string().nullable().optional(),
  paid_at: TimestampSchema.nullable().optional(),
  created_at: TimestampSchema,
  external_document_number: z.string().nullable().optional(),
  invoice_url: z.string().nullable().optional(),
  /** Our own stored copy of the receipt (Receipts for your accountant). */
  document_pdf_path: z.string().nullable().optional(),
  /** When the receipt last went to the client (Finance > Receipts: sent or not). */
  document_sent_at: TimestampSchema.nullable().optional(),
  /** False when the studio made the receipt without sending it. */
  document_send_after_issue: z.boolean().nullable().optional(),
  external_document_id: z.string().nullable().optional(),
  issued_document_kind: IssuedDocumentKindSchema.nullable().optional(),
  invoice_issued_at: TimestampSchema.nullable().optional(),
  allocation_number: z.string().nullable().optional(),
  refunds_payment_id: UUIDSchema.nullable().optional(),
  refund_amount_minor: z.number().int().nullable().optional(),
  document_queue: z.array(PaymentLogDocumentQueueSchema).optional(),
  /** Only on the accountant export: the payer's business details, when billed to a business. */
  // One object for this many-to-one embed; a one-element list is accepted too.
  billing_account: z.preprocess(
    (v) => (Array.isArray(v) ? (v[0] ?? null) : v),
    z
      .object({ business_name: z.string().nullable(), business_tax_id: z.string().nullable() })
      .nullable()
      .optional(),
  ),
  person: PaymentLogPersonSchema.optional(),
  offering: PaymentLogOfferingSchema.optional(),
  engagement: PaymentLogEngagementSchema.optional(),
});

export type PaymentLogRow = z.infer<typeof PaymentLogRowSchema>;

export const FinancePeriodKeySchema = z.enum(FINANCE_PERIOD_KEYS);

export type FinancePeriodKey = z.infer<typeof FinancePeriodKeySchema>;

// Notification payload for send-notification Edge Function
export const NotificationPayloadSchema = z.object({
  tenantId: UUIDSchema,
  recipientId: UUIDSchema.nullable().optional(),
  recipientType: z.enum(['person', 'account_member']).nullable().optional(),
  recipientEmail: z.string().email().nullable().optional(),
  recipientPhone: z.string().regex(/^\+\d{1,15}$/, 'Invalid E.164 phone format').nullable().optional(),
  templateName: z.string().min(1, 'Template name required'),
  channel: z.enum(['email', 'whatsapp', 'voice']),
  variables: z.record(z.string(), z.unknown()).optional(),
});

export type NotificationPayload = z.infer<typeof NotificationPayloadSchema>;

// OTP email payload for send-otp-email Edge Function
export const OtpEmailPayloadSchema = z.object({
  email: z.string().email('Invalid email address'),
  code: z.string().length(6, 'OTP must be 6 digits').regex(/^\d{6}$/, 'OTP must contain only digits'),
  expiryMinutes: z.number().int().positive().default(10),
  tenantId: UUIDSchema.optional(),
});

export type OtpEmailPayload = z.infer<typeof OtpEmailPayloadSchema>;

// WhatsApp OTP verification payload for verify-whatsapp-otp Edge Function
export const VerifyWhatsAppOtpPayloadSchema = z.object({
  phone: z.string().regex(/^\+\d{1,15}$/, 'Invalid E.164 phone format'),
  code: z.string().length(6, 'OTP must be 6 digits').regex(/^\d{6}$/, 'OTP must contain only digits'),
  personId: UUIDSchema.optional(),
  familyMemberId: UUIDSchema.optional(),
  tenantId: UUIDSchema.optional(),
});

export type VerifyWhatsAppOtpPayload = z.infer<typeof VerifyWhatsAppOtpPayloadSchema>;

// Contact preferences update payload
export const ContactPreferencesUpdateSchema = z.object({
  whatsapp_number: z.string().regex(/^\+\d{1,15}$/, 'Invalid E.164 phone format').nullable().optional(),
  whatsapp_opted_in: z.boolean().optional(),
  whatsapp_verified: z.boolean().optional(),
  email_opted_in: z.boolean().optional(),
  preferred_channel: z.enum(['email', 'whatsapp']).nullable().optional(),
  notify_offering_cancellation: z.boolean().optional(),
  notify_payment_due: z.boolean().optional(),
  notify_waitlist: z.boolean().optional(),
  notify_schedule_change: z.boolean().optional(),
  notify_announcements: z.boolean().optional(),
});

export type ContactPreferencesUpdate = z.infer<typeof ContactPreferencesUpdateSchema>;

// =============================================================================
// Waiver — consent templates, evidence, and request/response schemas
// =============================================================================

export const ConsentTemplateSchema = z.object({
  id: UUIDSchema,
  tenant_id: UUIDSchema,
  name: z.string().min(1).max(200),
  content: z.string().min(1),
  version: z.number().int().positive(),
  version_hash: z.string().length(64),
  status: z.enum(['draft', 'approved', 'active', 'archived']),
  /** Who signs this version (child: a guardian for a participant under 18), or null for everyone. */
  audience: z.enum(['child', 'adult']).nullable().optional(),
  /** Language of the text, or null for the studio's language. */
  language: z.enum(['he', 'en']).nullable().optional(),
  /** When a studio admin marked this version as reviewed by their lawyer. */
  lawyer_reviewed_at: TimestampSchema.nullable().optional(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});

export type ConsentTemplate = z.infer<typeof ConsentTemplateSchema>;

/** Minimal consent template fields required for the waiver signing UI. */
export const WaiverSigningConsentTemplateSchema = ConsentTemplateSchema.pick({
  id: true,
  version: true,
  name: true,
  content: true,
  language: true,
});

export type WaiverSigningConsentTemplate = z.infer<typeof WaiverSigningConsentTemplateSchema>;

export const WaiverViewedRequestSchema = z.object({
  person_id: UUIDSchema,
  consent_template_id: UUIDSchema,
});

export const WaiverViewedResponseSchema = z.object({
  view_token: z.string().min(1),
  viewed_at_ts: z.number().int(),
  expires_at: z.string(),
});

export const WaiverAcceptRequestSchema = z.object({
  person_id: UUIDSchema,
  consent_template_id: UUIDSchema,
  consent_version: z.number().int().positive(),
  typed_name: z.string().min(2).max(200),
  idempotency_key: UUIDSchema,
  view_token: z.string().min(1),
  viewed_at_ts: z.number().int(),
  account_member_id: UUIDSchema.optional(),
  otp_verify_sid: z.string().optional(),
});

export type WaiverAcceptRequest = z.infer<typeof WaiverAcceptRequestSchema>;

export const WaiverEvidenceSchema = z.object({
  id: UUIDSchema,
  tenant_id: UUIDSchema,
  person_id: UUIDSchema,
  account_member_id: UUIDSchema.nullable().optional(),
  consent_template_id: UUIDSchema,
  consent_version: z.number().int().positive(),
  consent_version_hash: z.string().length(64),
  wording_snapshot: z.string(),
  pdf_storage_path: z.string(),
  pdf_sha256: z.string().length(64),
  record_hmac: z.string().length(64),
  hmac_key_version: z.number().int().positive(),
  viewed_at: TimestampSchema.nullable().optional(),
  signed_by_name: z.string(),
  signed_by_email: z.string().nullable().optional(),
  signed_by_role: z.enum(['guardian', 'self', 'admin_attestation']),
  signature_method: z.enum(['typed_name_checkbox', 'admin_upload']),
  signed_at: TimestampSchema,
  ip_address: z.string().nullable().optional(),
  user_agent: z.string().nullable().optional(),
  accept_language: z.string().nullable().optional(),
  idempotency_key: z.string(),
  otp_verify_sid: z.string().nullable().optional(),
  guardian_confirmed: z.boolean().default(false),
  status: z.enum(['signed', 'superseded', 'revoked']),
  created_at: TimestampSchema,
  offering_id: UUIDSchema.nullable().optional(),
  /** ID or passport number with all but the last 3 characters hidden (safe for lists). Null on records signed before signer details. */
  signer_id_masked: z.string().nullable().optional(),
  // Joined display fields — present only when fetched via listEvidence (admin)
  people: z.object({ name: z.string() }).nullable().optional(),
  offerings: z.object({ name: z.string() }).nullable().optional(),
});

export type WaiverEvidence = z.infer<typeof WaiverEvidenceSchema>;

// =============================================================================
// Admin dashboard overview (Phase 1F)
// =============================================================================

export const AdminDashboardTodayClassSchema = z.object({
  id: UUIDSchema,
  name: z.string().min(1),
  /** Postgres TIME string, HH:MM:SS */
  start_time: z.string().regex(/^\d{2}:\d{2}:\d{2}$/),
  /** Postgres TIME string, HH:MM:SS */
  end_time: z.string().regex(/^\d{2}:\d{2}:\d{2}$/),
  location: z.string().nullable().optional(),
  max_capacity: z.number().int().positive(),
  enrolled_count: z.number().int().nonnegative(),
  waitlist_count: z.number().int().nonnegative(),
  staff_name: z.string().nullable().optional(),
});

export const AdminDashboardOverviewSchema = z.object({
  season_id: UUIDSchema.nullable(),
  season_name: z.string().nullable(),
  today_classes: z.array(AdminDashboardTodayClassSchema),
  term_enrolments_count: z.number().int().nonnegative(),
  admin_review_count: z.number().int().nonnegative(),
  pending_payment_count: z.number().int().nonnegative(),
  finance: FinanceSummarySchema,
});

export type AdminDashboardTodayClass = z.infer<typeof AdminDashboardTodayClassSchema>;
export type AdminDashboardOverview = z.infer<typeof AdminDashboardOverviewSchema>;
