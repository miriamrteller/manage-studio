/**
 * Job contract signing links — the one place that mints them.
 *
 * A signing link is a WaiverToken (waiver-token.ts) scoped to the job's
 * engagement + one recipient email, opened on /enrol/complete
 * (get-waiver-engagement renders the contract, accept-waiver stores it).
 * Used by:
 *   - send-job-contract-link (admin emails the link),
 *   - client-job-contract-link (client portal "Sign now"),
 *   - accept-quote (client continues straight from the accepted quote).
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { signWaiverToken } from "../waiver-token.ts";
import { standardEmailWords } from "../email-dist/leadShare.js";
import { copy } from "../email-dist/i18n/copy.js";
import type { Language } from "../email-dist/i18n/languages.js";

/** Links that go out by email stay valid for two weeks. */
export const JOB_CONTRACT_EMAIL_LINK_TTL_SECONDS = 14 * 24 * 3600;

/**
 * The words of the FIRST contract email (#1319). It is drawn with the reminder shell, whose own
 * subject and opening say "A reminder"; so the first email takes a first-send subject and the
 * studio's words, else the standard words the studio sees in Edit words ("contract_link").
 */
export function contractLinkWords(input: {
  language: Language;
  studio: string;
  item: string;
  ownMessage?: string | null;
}): { subject: string; message: string } {
  return {
    subject: copy(input.language, "lead_share.first_subject.contract_link", { item: input.item }),
    message: input.ownMessage?.trim() || standardEmailWords("contract_link", input.studio).message[input.language],
  };
}

/** App-relative signing URL; prefix the tenant origin for an email. */
export function jobContractSignPath(engagementId: string, token: string): string {
  return `/enrol/complete?engagementId=${encodeURIComponent(engagementId)}&wt=${encodeURIComponent(token)}`;
}

/** The job facts that decide whether a signing link may be issued. */
export interface ContractLinkJob {
  waiverEvidenceId: string | null;
  engagementStatus: string;
  jobStatus: string;
}

export type ContractLinkBlocker =
  | { code: "not_found"; status: 404; error: string }
  | { code: "cancelled"; status: 409; error: string }
  | { code: "already_signed"; status: 409; error: string }
  | { code: "no_template"; status: 409; error: string };

/** Null when a link may be issued; otherwise why not. */
export function contractLinkBlocker(job: ContractLinkJob | null, hasActiveTemplate: boolean): ContractLinkBlocker | null {
  if (!job) return { code: "not_found", status: 404, error: "Job not found" };
  if (job.engagementStatus === "cancelled" || job.jobStatus === "cancelled") {
    return { code: "cancelled", status: 409, error: "Job is cancelled" };
  }
  if (job.waiverEvidenceId) return { code: "already_signed", status: 409, error: "Contract already signed" };
  if (!hasActiveTemplate) return { code: "no_template", status: 409, error: "No active contract template" };
  return null;
}

/** The active consent template is the tenant's contract. */
export async function hasActiveContractTemplate(service: SupabaseClient, tenantId: string): Promise<boolean> {
  const { data, error } = await service
    .from("consent_templates")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  return !error && Boolean(data);
}

export interface JobContractSignLink {
  token: string;
  path: string;
  expiresAt: number;
}

/** Mints a WaiverToken for one recipient and returns the app-relative link. */
export async function mintJobContractSignLink(
  service: SupabaseClient,
  input: { tenantId: string; engagementId: string; email: string; ttlSeconds: number; nowSeconds?: number },
): Promise<JobContractSignLink> {
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const expiresAt = now + input.ttlSeconds;
  const token = await signWaiverToken(service, {
    eid: input.engagementId,
    tid: input.tenantId,
    em: input.email.trim().toLowerCase(),
    exp: expiresAt,
  });
  return { token, path: jobContractSignPath(input.engagementId, token), expiresAt };
}

/** A link minted for a page the client has open, not for an email. */
export const JOB_CONTRACT_PAGE_LINK_TTL_SECONDS = 24 * 3600;

/**
 * The job's contract link, when it is still to sign: for the pay page, so "Sign the contract"
 * is there whenever the client opens it, also after coming back from the card page (bug
 * 24 Dec 2026: the link only lived in the page's navigation state and was lost on the return).
 * Null for anything that isn't a job, is cancelled or signed, or when the studio has no
 * contract. Never blocks payment: the pay page shows it beside Pay, as an option.
 */
export async function contractSignPathForJob(
  service: SupabaseClient,
  input: { tenantId: string; engagementId: string },
): Promise<string | null> {
  const { tenantId, engagementId } = input;
  const { data: job } = await service
    .from("job_details")
    .select("job_status")
    .eq("tenant_id", tenantId)
    .eq("engagement_id", engagementId)
    .maybeSingle();
  if (!job) return null;
  const { data: eng } = await service
    .from("engagements")
    .select("id, status, waiver_evidence_id, person_id")
    .eq("id", engagementId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (!eng) return null;
  const blocker = contractLinkBlocker(
    {
      waiverEvidenceId: (eng.waiver_evidence_id as string | null) ?? null,
      engagementStatus: eng.status as string,
      jobStatus: job.job_status as string,
    },
    await hasActiveContractTemplate(service, tenantId),
  );
  if (blocker) return null;
  const { data: person } = await service
    .from("people")
    .select("email")
    .eq("id", eng.person_id as string)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  const email = typeof person?.email === "string" ? person.email.trim().toLowerCase() : "";
  if (!email.includes("@")) return null;
  const link = await mintJobContractSignLink(service, {
    tenantId,
    engagementId,
    email,
    ttlSeconds: JOB_CONTRACT_PAGE_LINK_TTL_SECONDS,
  });
  return link.path;
}
