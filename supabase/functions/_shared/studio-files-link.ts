import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { z } from "npm:zod@4.6.7";
import { codeEmail, sha256Hex } from "./studio-deletion.ts";
import { languageOf } from "./email-dist/i18n/languages.js";

/**
 * The private link to a studio's files (owner, 31 Dec 2026), on run-platform-billing with
 * ?files=code or ?files=get, no sign-in: the studio may be closed by then.
 * - code: a 6-digit code to the addresses the files were sent to, for 10 minutes. The answer is
 *   the same whether or not the link is right, so it says nothing about a studio.
 * - get: with the right code, a download link that works for 5 minutes. 5 wrong codes in an hour
 *   lock the link for that hour. Every code and download is logged (studio_files_events).
 * Only the sha256 of the link and of the code are stored.
 */
const Body = z.object({ token: z.string().min(20).max(100), code: z.string().regex(/^\d{6}$/).optional() }).strict();

const CODE_MINUTES = 10;
const WRONG_LIMIT = 5;
const CODES_PER_HOUR = 5;

interface FilesLinkRow { id: string; tenant_id: string; zip_path: string; link_ends_at: string; file_deleted_at: string | null; sent_to: string[] | null }

export interface FilesLinkDeps {
  now?: () => Date;
  send(message: { to: string; subject: string; html: string }): Promise<boolean>;
}

export async function handleFilesLink(
  service: SupabaseClient,
  action: "code" | "get",
  raw: unknown,
  deps: FilesLinkDeps,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const parsed = Body.safeParse(raw);
  if (!parsed.success) return { status: 400, body: { error: "bad_request" } };
  const now = deps.now?.() ?? new Date();
  const hash = await sha256Hex(parsed.data.token);
  const { data: files, error } = await service
    .from("studio_files")
    .select("id, tenant_id, zip_path, link_ends_at, file_deleted_at, sent_to")
    .eq("link_token_hash", hash)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const row = files as FilesLinkRow | null;
  const live = !!row && !row.file_deleted_at && Date.parse(row.link_ends_at) > now.getTime();

  if (action === "code") {
    if (!live || !row) return { status: 200, body: { ok: true } };
    const since = new Date(now.getTime() - 3_600_000).toISOString();
    const { count, error: countError } = await service.from("studio_files_events")
      .select("id", { count: "exact", head: true }).eq("files_id", row.id).eq("kind", "code_sent").gte("at", since);
    if (countError) throw new Error(countError.message);
    if ((count ?? 0) >= CODES_PER_HOUR) return { status: 429, body: { error: "too_many" } };
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
    const { error: logError } = await service.from("studio_files_events").insert({
      files_id: row.id,
      kind: "code_sent",
      code_hash: await sha256Hex(`${row.id}:${code}`),
      code_ends_at: new Date(now.getTime() + CODE_MINUTES * 60_000).toISOString(),
    });
    if (logError) throw new Error(logError.message);
    const { data: tenant, error: tenantError } = await service.from("tenants").select("name, language_default").eq("id", row.tenant_id).single();
    if (tenantError) throw new Error(tenantError.message);
    for (const to of row.sent_to ?? []) {
      await deps.send({ to, ...codeEmail(languageOf(tenant?.language_default, "he"), (tenant?.name as string) ?? "", code) });
    }
    return { status: 200, body: { ok: true } };
  }

  // get
  if (!live || !row || !parsed.data.code) return { status: 404, body: { error: "not_found" } };
  const since = new Date(now.getTime() - 3_600_000).toISOString();
  const { count: wrong, error: wrongError } = await service.from("studio_files_events")
    .select("id", { count: "exact", head: true }).eq("files_id", row.id).eq("kind", "code_wrong").gte("at", since);
  if (wrongError) throw new Error(wrongError.message);
  if ((wrong ?? 0) >= WRONG_LIMIT) return { status: 429, body: { error: "too_many" } };
  const { data: codes, error: codesError } = await service.from("studio_files_events")
    .select("code_hash, code_ends_at").eq("files_id", row.id).eq("kind", "code_sent")
    .gte("code_ends_at", now.toISOString()).order("at", { ascending: false }).limit(CODES_PER_HOUR);
  if (codesError) throw new Error(codesError.message);
  const want = await sha256Hex(`${row.id}:${parsed.data.code}`);
  if (!(codes ?? []).some((c) => c.code_hash === want)) {
    const { error: e } = await service.from("studio_files_events").insert({ files_id: row.id, kind: "code_wrong" });
    if (e) throw new Error(e.message);
    return { status: 403, body: { error: "wrong_code" } };
  }
  const { data: signed, error: signError } = await service.storage.from("studio-files").createSignedUrl(row.zip_path, 300, { download: "studio-data.zip" });
  if (signError || !signed?.signedUrl) throw new Error(signError?.message ?? "no download link");
  const { error: dlError } = await service.from("studio_files_events").insert({ files_id: row.id, kind: "download" });
  if (dlError) throw new Error(dlError.message);
  return { status: 200, body: { url: signed.signedUrl } };
}
