import { z } from "npm:zod@4.6.7";
import { parseLeadEmail } from "../_shared/crm-contract/parse-lead-email.ts";
import { SUPPORTED_LANGUAGES } from "../_shared/email-dist/i18n/languages.js";
import { siteCampaign } from "../_shared/email-dist/signupLead.js";

/** What crm-lead-ingest accepts, and how each kind becomes a lead (see index.ts). */
const emailPayload = z.object({
  tenantSubdomain: z.string().min(1),
  message: z.object({
    messageId: z.string().min(1),
    fromName: z.string().nullable(),
    fromEmail: z.string().nullable(),
    subject: z.string().nullable(),
    text: z.string().nullable(),
    receivedAt: z.string().datetime({ offset: true }).nullable(),
  }),
});

/** A website contact-form enquiry, already validated by the form's own function. */
const contactPayload = z.object({
  tenantSubdomain: z.string().min(1),
  contact: z.object({
    /** One id per submission: a retried call is a duplicate, not a second lead. */
    submissionId: z.string().guid(),
    name: z.string().trim().min(1).max(200),
    email: z.string().trim().email().max(320),
    message: z.string().max(5000),
  }),
});

/** An email left in the box beside "Try it free" on opalswift.com (functions/api/start.js). */
const signupPayload = z.object({
  signup: z.object({
    email: z.string().trim().email().max(254),
    /** The page the box was on; a page we don't know is left out of the lead. */
    page: z.string().max(60),
    language: z.enum(SUPPORTED_LANGUAGES),
    /** The unticked, optional box about news and offers: true only when they ticked it. */
    news: z.boolean(),
    /** Kept with their yes; anything that isn't an address is left out, never refused. */
    ip: z.union([z.ipv4(), z.ipv6()]).nullable().catch(null),
    userAgent: z.string().max(512).nullable(),
    /** The founders page only (opalswift.com/founders). `agreed`: they ticked the privacy policy and pressed the button. */
    founder: z.object({
      name: z.string().trim().max(100),
      phone: z.string().trim().max(40),
      agreed: z.boolean(),
    }).optional(),
  }),
});

export const payloadSchema = z.union([emailPayload, contactPayload, signupPayload]);

export type IngestPayload = z.infer<typeof payloadSchema>;
export type SignupPayload = z.infer<typeof signupPayload>;
export type EnquiryPayload = Exclude<IngestPayload, SignupPayload>;

/** Lead fields and write options for either caller. */
export function leadFromPayload(payload: EnquiryPayload, now: string) {
  if ("contact" in payload) {
    const c = payload.contact;
    return {
      fields: {
        name: c.name,
        email: c.email.toLowerCase(),
        phone: null,
        interest: null,
        lastCommunicationNote: c.message.trim() || null,
      },
      opts: {
        channel: "website" as const,
        sourceRef: `contact:${c.submissionId}`,
        receivedAt: now,
        campaign: siteCampaign("contact"),
      },
    };
  }
  return {
    fields: parseLeadEmail(payload.message),
    opts: {
      channel: "email" as const,
      sourceRef: payload.message.messageId,
      receivedAt: payload.message.receivedAt ?? now,
    },
  };
}
