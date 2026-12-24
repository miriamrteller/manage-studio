/**
 * Upload log, server side (owner, 24 Dec 2026: "track any issue with uploads").
 *
 * For uploads that clients send through an Edge Function without signing in (payment
 * screenshots), the function itself writes the upload_log row with the service role.
 * Same rules as the browser side (apps/web/src/lib/uploadLog.ts): one row per upload,
 * no names, emails, phones, amounts or file contents, and recording never changes the
 * reply or throws.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";

export type ServerUploadKind = "payment_screenshot";

export interface ServerUploadRecord {
  tenantId: string;
  kind: ServerUploadKind;
  /** What the person was sending it for, e.g. "class", "booking", "photo_order". Never an id. */
  target: string;
  /** The reply code: null on success, else e.g. "proof_too_big", "proof_not_image", "server_error". */
  errorCode: string | null;
  /** The step it stopped at, or "finished". */
  lastStep: string;
  /** Technical detail for the platform owner (storage or database message). Kept short. */
  errorMessage?: string | null;
  fileType?: string | null;
  /** Length of the base64 text sent, used to work out the size. */
  base64Length?: number | null;
  userAgent?: string | null;
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE = /\+?\d[\d\s().-]{7,}\d/g;

/** Writes one upload_log row. Never throws and never delays the reply by more than the insert. */
export async function logServerUpload(service: SupabaseClient, r: ServerUploadRecord): Promise<void> {
  try {
    const now = new Date().toISOString();
    const ok = r.errorCode === null;
    const message = r.errorMessage
      ? String(r.errorMessage).replace(EMAIL, "[email]").replace(PHONE, "[number]").slice(0, 500)
      : null;
    const { error } = await service.from("upload_log").insert({
      id: crypto.randomUUID(),
      tenant_id: r.tenantId,
      kind: r.kind,
      outcome: ok ? "done" : "failed",
      last_step: r.lastStep.slice(0, 40),
      file_type: r.fileType ? r.fileType.split("/").pop()!.toLowerCase().slice(0, 20) : null,
      file_size_kb: typeof r.base64Length === "number" ? Math.round((r.base64Length * 3) / 4 / 1024) : null,
      error_code: r.errorCode,
      error_message: message,
      steps: [
        { step: "received", at: now, ok: true, note: `for: ${r.target}` },
        ...(ok ? [{ step: "finished", at: now, ok: true }] : [{ step: r.lastStep, at: now, ok: false }]),
      ],
      browser: r.userAgent ? r.userAgent.slice(0, 200) : null,
      route: "server",
    });
    if (error) console.warn("[upload-log] not recorded", error.message);
  } catch (e) {
    console.warn("[upload-log] not recorded", e instanceof Error ? e.message : e);
  }
}
