import { z } from 'zod';

/**
 * Input validation for quotes (Definition of Done: Zod on every new input).
 * Bounds mirror the CHECK constraints in 20261030000300_quotes.sql.
 */
export const QUOTE_STATUSES = ['draft', 'sent', 'accepted', 'declined', 'expired'] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export const AUTOMATIC_EMAIL_KEYS = [
  'quote_sent',
  // A week after a quote nobody answered (owner, 23 Dec 2026): release quote_nudge.
  'quote_nudge',
  'booking_confirmed',
  'shoot_reminder',
  'shoot_thank_you',
  'gallery_ready',
  'review_request',
] as const;
/** The other studios' automatic emails with a switch here (owner, 23 Dec 2026, automaticNudges.ts). */
export const REMINDER_EMAIL_KEYS = ['appointment_reminder', 'most_paid_line', 'monthly_reminder'] as const;
/** Automatic payment reminders with no switch: Notifications shows only Edit words for them (owner, 23 Dec 2026). */
export const WORDS_ONLY_EMAIL_KEYS = [
  'unpaid_reminder',
  'card_renewal',
  'payment_due_reminder',
  'payment_proof_reminder',
  'enrolment_confirmation',
  'appointment_confirmation',
  'form_reminder',
] as const;
/** The project emails here whose words a studio can change (gallery_ready: the automatic one, not Send gallery). */
export const WORDED_AUTOMATIC_EMAIL_KEYS = ['quote_nudge', 'booking_confirmed', 'shoot_reminder', 'shoot_thank_you', 'gallery_ready', 'review_request'] as const;
export type AutomaticEmailKey = (typeof AUTOMATIC_EMAIL_KEYS)[number] | (typeof REMINDER_EMAIL_KEYS)[number];

/** Studio review link (tenants.review_url): empty = none; else http(s), max 500 (CHECK in SQL). */
export const reviewUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine((value) => value === '' || /^https?:\/\/\S+$/i.test(value));

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .nullable();

export const quoteLineSchema = z.object({
  offering_id: z.string().guid().nullable(),
  description: z.string().trim().min(1).max(500),
  qty: z.number().int().min(1).max(100),
  unit_price_minor: z.number().int().min(0).max(10_000_000),
  is_optional: z.boolean(),
  is_selected: z.boolean(),
});
export type QuoteLineDraft = z.infer<typeof quoteLineSchema>;

export const quoteDraftSchema = z
  .object({
    id: z.string().guid().nullable(),
    lead_id: z.string().guid().nullable(),
    engagement_id: z.string().guid().nullable(),
    title: z.string().trim().max(200).nullable(),
    shoot_date: isoDate,
    valid_until: isoDate,
    notes: z.string().trim().max(5000).nullable(),
    deposit_percent: z.number().int().min(0).max(100),
    balance_max_installments: z.number().int().min(1).max(36),
    send_contract_on_accept: z.boolean(),
    lines: z.array(quoteLineSchema).min(1).max(100),
  })
  .refine((q) => q.lead_id !== null || q.engagement_id !== null, {
    message: 'A quote needs a lead or a shoot',
    path: ['lead_id'],
  });
export type QuoteDraft = z.infer<typeof quoteDraftSchema>;

export const publicAcceptSchema = z.object({
  token: z.string().regex(/^[0-9a-f]{64}$/),
  tenantId: z.string().guid(),
  selectedLineIds: z.array(z.string().guid()).max(100),
});
export type PublicAcceptInput = z.infer<typeof publicAcceptSchema>;
