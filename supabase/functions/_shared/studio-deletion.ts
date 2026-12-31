import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { directionOf, type Language, languageOf } from "./email-dist/i18n/languages.js";
import { copyIn } from "./email-dist/i18n/copy.js";
import { formatDate, localeFor } from "./email-dist/format.js";
import {
  closeAfterDays,
  deletionSchedule,
  type DeletionReason,
  FILES_ATTACH_MAX_BYTES,
  RESTORE_HOURS,
} from "./email-dist/studioDeletion.js";
import { STUDIO_TIME_ZONE } from "./email-dist/studioTime.js";

/**
 * Deleting studios that stopped paying (owner, 31 Dec 2026; rule: packages/shared/src/studioDeletion.ts).
 * Daily, on run-platform-billing, for each studio on its own (one that fails never stops the rest):
 * - email1 30 days before closing; email2 7 days before, with the studio's files (asked of
 *   studio-files.yml two days ahead); email3 1 day before;
 * - on the day: closed (studio_deletion_close checks everything again) only if email2 was
 *   delivered; then the closing files, and email4 with them;
 * - 48 hours after email4 was delivered: deleted for good (studio_deletion_purge, all or nothing),
 *   then its uploaded files through the Storage API.
 * A files email that isn't delivered holds the studio, and the platform owner is told.
 * Each email is marked before it is sent, so it never goes twice. A studio that pays again starts over.
 */

export type DeletionEmail = "email1" | "email2" | "email3" | "email4";

export interface FilesRow {
  id: string;
  kind: "warning" | "closing";
  stopped_at: string;
  zip_path: string;
  zip_bytes: number;
  link_ends_at: string;
  copy_checked: boolean;
  sent_at: string | null;
  delivered: boolean | null;
}

export interface SentStep { at: string; delivered?: boolean }
export interface StepsRow {
  tenant_id: string;
  stopped_at: string;
  sent: Partial<Record<DeletionEmail, SentStep>> & { files_wanted?: { kind: string; link_ends_at: string; at?: string } };
  closed_at: string | null;
  held: string | null;
  held_told_at: string | null;
}

export interface DueRow {
  tenant_id: string;
  name: string;
  language: string | null;
  stopped_at: string | null;
  reason: DeletionReason | null;
  paid_before: boolean;
  hold: string | null;
  steps: StepsRow | null;
  files: FilesRow[];
  switched_on: boolean;
}

export type DeletionStep =
  | { do: "none" }
  | { do: "reset" }
  | { do: "start"; stoppedAt: string }
  | { do: "want_files"; kind: "warning" | "closing"; linkEndsAt: string }
  | { do: "send"; email: "email1" | "email3" }
  | { do: "send_files"; email: "email2" | "email4"; files: FilesRow }
  | { do: "close" }
  | { do: "hold" }
  | { do: "purge" };

const DAY = 86_400_000;

/** Pure: what to do next for one studio. Called again after each step, so one run can do several. */
export function deletionNextStep(row: DueRow, now: Date): DeletionStep {
  if (!row.switched_on) return { do: "none" };
  // Paying again, or free time: forget this stop (its files link still runs out by itself).
  if (!row.stopped_at || !row.reason) return row.steps ? { do: "reset" } : { do: "none" };
  if (row.hold && row.hold !== "not_delivered") return { do: "none" };
  const day0 = Date.parse(row.stopped_at);
  const stoppedAt = new Date(day0).toISOString();
  const steps = row.steps;
  // Its timetable can start later than the stop (below), never earlier.
  const from = steps ? Date.parse(steps.stopped_at) : NaN;
  if (!steps || !(from >= day0)) return { do: "start", stoppedAt };
  if (steps.held) return { do: "none" };
  const t = now.getTime();
  const plan = deletionSchedule(from, row.reason, row.paid_before);
  const [e1, e2, e3] = plan.emails.map(Date.parse) as [number, number, number];
  const close = Date.parse(plan.closesAt);
  const sent = steps.sent ?? {};
  const files = (kind: string) => row.files.find((f) => f.kind === kind && Date.parse(f.stopped_at) === from);

  if (steps.closed_at) {
    const closing = files("closing");
    if (!sent.email4) {
      if (closing) return { do: "send_files", email: "email4", files: closing };
      if (sent.files_wanted?.kind !== "closing") return { do: "want_files", kind: "closing", linkEndsAt: plan.linkEndsAt };
      // The daily file builder runs once a day: two days without the closing files means it couldn't make them.
      const askedAt = Date.parse(sent.files_wanted.at ?? "");
      if (!Number.isNaN(askedAt) && t >= askedAt + 2 * DAY) return { do: "hold" };
      return { do: "none" };
    }
    if (sent.email4.delivered === false) return { do: "hold" };
    if (sent.email4.delivered && t >= Date.parse(sent.email4.at) + RESTORE_HOURS * 3_600_000) return { do: "purge" };
    return { do: "none" };
  }

  // The first email is late (deleting was off or held, or runs were missed): the whole timetable
  // moves, so every studio has its full 30 days.
  if (!sent.email1 && !sent.files_wanted && !sent.email2 && t >= e1 + DAY) return { do: "start", stoppedAt: new Date(from + (t - e1)).toISOString() };

  // Files are asked for two days before the email that carries them.
  if (t >= e2 - 2 * DAY && !sent.files_wanted) return { do: "want_files", kind: "warning", linkEndsAt: plan.linkEndsAt };
  if (!sent.email2) {
    // The files never came: never closed without them.
    if (t >= close + DAY) return { do: "hold" };
    if (t >= e2) {
      const warning = files("warning");
      return warning ? { do: "send_files", email: "email2", files: warning } : { do: "none" };
    }
    if (t >= e1 && !sent.email1) return { do: "send", email: "email1" };
    return { do: "none" };
  }
  if (!sent.email2.delivered) return { do: "hold" };
  // A files email that went late moves the closing day, so the studio always has its 7 days and its last day.
  const closeAt = Math.max(close, Date.parse(sent.email2.at) + 7 * DAY);
  if (!sent.email3) return t >= Math.max(e3, closeAt - DAY) ? { do: "send", email: "email3" } : { do: "none" };
  if (t >= Math.max(closeAt, Date.parse(sent.email3.at) + DAY)) return { do: "close" };
  return { do: "none" };
}

/** Pure: one of the emails, in the admin's language. */
export function deletionEmail(input: {
  email: DeletionEmail;
  language: Language;
  studioName: string;
  reason: DeletionReason;
  paidBefore: boolean;
  stoppedAt: number;
  originalStoppedAt: number;
  planUrl: string;
  filesUrl?: string;
  attached?: boolean;
  restoreBy?: string;
}): { subject: string; html: string } {
  const t = copyIn(input.language);
  const day = (iso: string) => formatDate(iso, localeFor(input.language), { timeZone: STUDIO_TIME_ZONE });
  const plan = deletionSchedule(input.stoppedAt, input.reason, input.paidBefore);
  const card = input.reason === "unpaid";
  // A later timetable: the email says only its date, not the usual number of days.
  const moved = input.stoppedAt >= input.originalStoppedAt + DAY;
  const vars = {
    name: input.studioName,
    stopped: day(new Date(input.reason === "trial" ? input.originalStoppedAt : input.originalStoppedAt - DAY).toISOString()),
    date: day(plan.closesAt),
    days: String(closeAfterDays(input.reason, input.paidBefore)),
    linkEnds: day(plan.linkEndsAt),
    restoreBy: input.restoreBy ? day(input.restoreBy) : "",
  };
  const k = (key: string) => t(`platform.deletion.${key}`, vars);
  const lines: string[] = [];
  let button: { href: string; label: string } = { href: input.planUrl, label: k(card ? "button_card" : "button_plan") };
  switch (input.email) {
    case "email1":
      lines.push(k(`intro_${input.reason}`), k(moved ? "email1_body_later" : card && input.paidBefore ? "email1_body_extra" : "email1_body"), k("email1_copy"), k(card ? "keep_card" : "keep_plan"));
      break;
    case "email2":
      lines.push(k("email2_body"), k(input.attached ? "email2_attached" : "email2_link_only"), k("files_how"), k(card ? "keep_card" : "keep_plan"));
      button = { href: input.filesUrl ?? "", label: k("button_files") };
      break;
    case "email3":
      lines.push(k("email3_body"), k(card ? "keep_card" : "keep_plan"));
      break;
    case "email4":
      lines.push(k("email4_body"), k(input.attached ? "email2_attached" : "email2_link_only"), k("files_how"),
        k(card ? "email4_restore_card" : "email4_restore"), k("email4_copy"));
      button = { href: input.filesUrl ?? "", label: k("button_files") };
      break;
  }
  lines.push(k("help"));
  return { subject: k(`${input.email}_subject`), html: emailHtml(input.language, lines, button) };
}

/** Pure: the password email, sent on its own straight after the files. */
export function passwordEmail(language: Language, studioName: string, password: string): { subject: string; html: string } {
  const t = copyIn(language);
  const vars = { name: studioName, password };
  return {
    subject: t("platform.deletion.password_subject", vars),
    html: emailHtml(language, [t("platform.deletion.password_body", vars), t("platform.deletion.password_why", vars), t("platform.deletion.help", vars)]),
  };
}

/** Pure: the code the private link asks for. */
export function codeEmail(language: Language, studioName: string, code: string): { subject: string; html: string } {
  const t = copyIn(language);
  const vars = { name: studioName, code };
  return {
    subject: t("platform.deletion.code_subject", vars),
    html: emailHtml(language, [t("platform.deletion.code_body", vars), t("platform.deletion.code_ignore", vars)]),
  };
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
}

function emailHtml(language: Language, lines: string[], button?: { href: string; label: string }): string {
  return `<!doctype html><html dir="${directionOf(language)}"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f2937">`
    + lines.map((l) => `<p>${esc(l)}</p>`).join("")
    + (button?.href
      ? `<p><a href="${esc(button.href)}" style="display:inline-block;padding:10px 16px;background:#111827;color:#ffffff;text-decoration:none;border-radius:6px">${esc(button.label)}</a></p>`
      : "")
    + `</body></html>`;
}

/** A random link token (URL-safe) and its sha256 (hex), which is all that is stored. */
export async function newLinkToken(): Promise<{ token: string; hash: string }> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return { token, hash: await sha256Hex(token) };
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface DeletionDeps {
  now?: () => Date;
  /** Every admin's email and language. */
  admins(tenantId: string): Promise<Array<{ email: string; language: string | null }>>;
  planUrl(tenantId: string): Promise<string>;
  filesUrl(token: string): string;
  /** Sends one email; resolves with whether it was delivered (false when it bounced). */
  send(message: { to: string; subject: string; html: string; attachment?: { filename: string; content: Uint8Array } }): Promise<boolean>;
  /** Tells the platform owner that a studio is held. */
  tellOwner(tenantId: string, studioName: string, why: string): Promise<void>;
  /** Removes a deleted studio's own web addresses at the provider (safe to run again). */
  removeCustomDomains(hostnameIds: string[]): Promise<void>;
}

/** Daily: every studio on its way, one step after another. */
export async function runStudioDeletion(service: SupabaseClient, deps: DeletionDeps): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  await removeFilesLeft(service, deps, counts);
  const { data, error } = await service.rpc("studio_deletion_due");
  if (error) throw new Error(error.message);
  for (const first of (data ?? []) as DueRow[]) {
    let row = first;
    try {
      // A few steps a day at most (for example close, then ask for the closing files).
      for (let i = 0; i < 4; i += 1) {
        const step = deletionNextStep(row, deps.now?.() ?? new Date());
        if (step.do === "none") break;
        counts[step.do] = (counts[step.do] ?? 0) + 1;
        const next = await doStep(service, deps, row, step);
        if (!next) break;
        row = next;
      }
    } catch (err) {
      counts.failed = (counts.failed ?? 0) + 1;
      console.error("studio deletion: one studio failed", row.tenant_id, err instanceof Error ? err.message : err);
    }
  }
  return counts;
}

/** Deleted studios whose uploaded files or own web address are still there: try again (one failure doesn't stop the rest). */
async function removeFilesLeft(service: SupabaseClient, deps: DeletionDeps, counts: Record<string, number>): Promise<void> {
  const { data, error } = await service.rpc("studio_deletion_files_left");
  if (error) throw new Error(error.message);
  for (const left of (data ?? []) as Array<{ tenant_id: string; domains: string[] | null; files: Array<[string, string]> }>) {
    try {
      await removeStorageFiles(service, left.files);
      await deps.removeCustomDomains(left.domains ?? []);
      const { error: logError } = await service.from("studio_deletions")
        .update({ files_deleted_at: new Date().toISOString() }).eq("tenant_id", left.tenant_id).is("files_deleted_at", null);
      if (logError) throw new Error(logError.message);
      counts.files_removed = (counts.files_removed ?? 0) + 1;
    } catch (err) {
      counts.failed = (counts.failed ?? 0) + 1;
      console.error("studio deletion: files still left", left.tenant_id, err instanceof Error ? err.message : err);
    }
  }
}

async function saveSteps(service: SupabaseClient, tenantId: string, patch: Partial<StepsRow>): Promise<void> {
  const { error } = await service.from("studio_deletion_steps").update({ ...patch, updated_at: new Date().toISOString() }).eq("tenant_id", tenantId);
  if (error) throw new Error(error.message);
}

/** Does one step; returns the row as it is now, or null to stop for today. */
async function doStep(service: SupabaseClient, deps: DeletionDeps, row: DueRow, step: DeletionStep): Promise<DueRow | null> {
  const id = row.tenant_id;
  const steps = row.steps as StepsRow;
  const now = (deps.now?.() ?? new Date()).toISOString();
  switch (step.do) {
    case "none":
      return null;
    case "reset": {
      const { error } = await service.from("studio_deletion_steps").delete().eq("tenant_id", id);
      if (error) throw new Error(error.message);
      return null;
    }
    case "start": {
      const fresh = { tenant_id: id, stopped_at: step.stoppedAt, sent: {}, closed_at: null, held: null, held_told_at: null };
      const { error } = await service.from("studio_deletion_steps").upsert(fresh, { onConflict: "tenant_id" });
      if (error) throw new Error(error.message);
      return { ...row, steps: fresh };
    }
    case "want_files": {
      const sent = { ...steps.sent, files_wanted: { kind: step.kind, link_ends_at: step.linkEndsAt, at: now } };
      await saveSteps(service, id, { sent });
      return { ...row, steps: { ...steps, sent } };
    }
    case "close": {
      const { data, error } = await service.rpc("studio_deletion_close", { p_tenant_id: id });
      if (error) throw new Error(error.message);
      if (data !== true) return null;
      return { ...row, steps: { ...steps, closed_at: now } };
    }
    case "hold": {
      if (!steps.held_told_at) {
        await saveSteps(service, id, { held: "not_delivered", held_told_at: now });
        await deps.tellOwner(id, row.name, "The email with the studio's files wasn't delivered, so it is held and nothing is deleted.");
      } else {
        await saveSteps(service, id, { held: "not_delivered" });
      }
      return null;
    }
    case "purge": {
      const { data, error } = await service.rpc("studio_deletion_purge", { p_tenant_id: id });
      if (error) throw new Error(error.message);
      // Only once the studio is deleted. Whatever fails here is tried again daily (removeFilesLeft).
      const gone = data as { files?: Array<[string, string]>; domains?: string[] } | null;
      await removeStorageFiles(service, gone?.files ?? []);
      await deps.removeCustomDomains(gone?.domains ?? []);
      const { error: logError } = await service.from("studio_deletions").update({ files_deleted_at: new Date().toISOString() }).eq("tenant_id", id);
      if (logError) throw new Error(logError.message);
      return null;
    }
    case "send":
    case "send_files": {
      const admins = await deps.admins(id);
      if (!admins.length) {
        await doStep(service, deps, row, { do: "hold" });
        return null;
      }
      // Mark first: a crash after sending must not send it again tomorrow.
      const sent = { ...steps.sent, [step.email]: { at: now } };
      await saveSteps(service, id, { sent });
      const planUrl = await deps.planUrl(id);
      let filesUrl: string | undefined;
      let attachment: { filename: string; content: Uint8Array } | undefined;
      if (step.do === "send_files") {
        const link = await newLinkToken();
        const { error: linkError } = await service.from("studio_files")
          .update({ link_token_hash: link.hash, sent_at: now, sent_to: admins.map((a) => a.email) })
          .eq("id", step.files.id).eq("tenant_id", id);
        if (linkError) throw new Error(linkError.message);
        filesUrl = deps.filesUrl(link.token);
        if (step.files.zip_bytes <= FILES_ATTACH_MAX_BYTES) {
          const { data: blob, error: dlError } = await service.storage.from("studio-files").download(step.files.zip_path);
          if (dlError || !blob) console.error("studio deletion: files not attached, link only", id, dlError?.message);
          else attachment = { filename: "studio-data.zip", content: new Uint8Array(await blob.arrayBuffer()) };
        }
      }
      let delivered = true;
      const password = step.do === "send_files" ? await filesPassword(service, step.files.id) : null;
      for (const admin of admins) {
        const language = languageOfAdmin(admin.language ?? row.language);
        const message = deletionEmail({
          email: step.email,
          language,
          studioName: row.name,
          reason: row.reason as DeletionReason,
          paidBefore: row.paid_before,
          stoppedAt: Date.parse(steps.stopped_at),
          originalStoppedAt: Date.parse(row.stopped_at as string),
          planUrl,
          filesUrl,
          attached: !!attachment,
          restoreBy: step.email === "email4" ? new Date(Date.parse(now) + RESTORE_HOURS * 3_600_000).toISOString() : undefined,
        });
        let ok = await deps.send({ to: admin.email, ...message, attachment });
        // The ZIP is no use without its password: both have to arrive.
        if (ok && password) ok = await deps.send({ to: admin.email, ...passwordEmail(language, row.name, password) });
        delivered = delivered && ok;
      }
      const done = { ...sent, [step.email]: { at: now, delivered } };
      await saveSteps(service, id, { sent: done });
      if (step.do === "send_files") {
        const { error: dError } = await service.from("studio_files").update({ delivered }).eq("id", step.files.id).eq("tenant_id", id);
        if (dError) throw new Error(dError.message);
      }
      return { ...row, steps: { ...steps, sent: done } };
    }
  }
}

async function filesPassword(service: SupabaseClient, filesId: string): Promise<string> {
  const { data, error } = await service.rpc("studio_files_password", { p_files_id: filesId });
  if (error || typeof data !== "string" || !data) throw new Error(error?.message ?? "no password for these files");
  return data;
}

function languageOfAdmin(language: string | null): Language {
  return languageOf(language, "he");
}

/** The studio's uploaded files, a bucket at a time, 100 paths a call. */
export async function removeStorageFiles(service: SupabaseClient, files: Array<[string, string]>): Promise<void> {
  const byBucket = new Map<string, string[]>();
  for (const [bucket, path] of files) byBucket.set(bucket, [...(byBucket.get(bucket) ?? []), path]);
  for (const [bucket, paths] of byBucket) {
    for (let i = 0; i < paths.length; i += 100) {
      const { error } = await service.storage.from(bucket).remove(paths.slice(i, i + 100));
      if (error) throw new Error(`could not remove files: ${error.message}`);
    }
  }
}
