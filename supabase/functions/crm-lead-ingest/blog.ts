/**
 * The blog-writing app's receiving endpoint, folded into crm-lead-ingest so it
 * uses no Edge Function place of its own (the project is at the limit).
 *
 * Reached through opalswift.com/api/blog (apps/marketing/functions/api/blog.js),
 * which passes the request on. Every request must carry the app's secret in
 * the X-Zippy-Secret header. The secret itself is never stored by us: only its
 * SHA-256 is written below. To change the secret, generate a new one in the
 * app and replace the hash here (no dashboard step, nothing to copy by hand).
 *
 * Actions (JSON body):
 *   {"ping": true}                         -> {ok, actions}
 *   post fields                            -> create or update by slug -> {ok, id, url}
 *   {"action":"delete","slug"}             -> {ok, deleted}
 *   {"action":"settings_get"}              -> {ok, settings, clicks}
 *   {"action":"settings_set","items":[..]} -> {ok, saved}
 */
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import {
  ACTIONS,
  cardName,
  COVER_BUCKET,
  coverFileFromUrl,
  parseSettings,
  parseUpsert,
  postUrl,
  sameHex,
  sha256Hex,
  SLUG_RE,
} from "./blog-app.ts";

/** SHA-256 of the app's X-Zippy-Secret. Not the secret. */
export const BLOG_APP_SECRET_SHA256 =
  "5926e2e386771fb163f44b4d9d1db0e99b72f4c37432f492a011b436d2930d1b";

const MAX_BODY = 16 * 1024 * 1024;

export function isBlogAppRequest(req: Request): boolean {
  return req.headers.has("X-Zippy-Secret");
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

export async function handleBlogApp(req: Request): Promise<Response> {
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);

  const given = req.headers.get("X-Zippy-Secret") ?? "";
  if (!given || !sameHex(await sha256Hex(given), BLOG_APP_SECRET_SHA256)) {
    return json({ ok: false, error: "Unauthorized" }, 401);
  }

  const len = Number(req.headers.get("Content-Length") ?? "0");
  if (len > MAX_BODY) return json({ ok: false, error: "Request too large" }, 413);

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    body = parsed as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: "Body must be a JSON object" }, 400);
  }

  if (body.ping === true) return json({ ok: true, actions: [...ACTIONS] });

  const service = createServiceClient();
  const action = typeof body.action === "string" ? body.action : "upsert";
  try {
    switch (action) {
      case "delete":
        return await deletePost(service, body);
      case "settings_get":
        return await settingsGet(service);
      case "settings_set":
        return await settingsSet(service, body);
      case "upsert":
        return await upsertPost(service, body);
      default:
        return json({ ok: false, error: `Unknown action ${action}` }, 400);
    }
  } catch (err) {
    console.error("crm-lead-ingest/blog: failed", action, err instanceof Error ? err.message : err);
    return json({ ok: false, error: "Internal error" }, 500);
  }
}

type Service = ReturnType<typeof createServiceClient>;

function publicCoverUrl(service: Service, name: string, version: number): string {
  const { data } = service.storage.from(COVER_BUCKET).getPublicUrl(name);
  return `${data.publicUrl}?v=${version}`;
}

async function upsertPost(service: Service, body: Record<string, unknown>): Promise<Response> {
  const parsed = parseUpsert(body, new Date());
  if (!parsed.ok) return json({ ok: false, error: parsed.error }, 400);
  const { row, cover, card } = parsed.value;

  const fields: Record<string, unknown> = { ...row };
  const version = Date.now();
  for (const up of [cover, card]) {
    if (!up) continue;
    const { error } = await service.storage.from(COVER_BUCKET).upload(up.name, up.bytes, {
      contentType: up.type,
      cacheControl: "31536000",
      upsert: true,
    });
    if (error) throw new Error(`cover upload: ${error.message}`);
  }
  if (cover) fields.cover_image_url = publicCoverUrl(service, cover.name, version);
  else if (card) {
    // A card on its own still needs the cover's address to follow.
    const { data: old } = await service.from("blog_posts").select("cover_image_url").eq("slug", row.slug)
      .maybeSingle();
    if (!old?.cover_image_url) fields.cover_image_url = publicCoverUrl(service, card.name.replace("-card.", "."), version);
  }

  const { data, error } = await service
    .from("blog_posts")
    .upsert(fields, { onConflict: "slug" })
    .select("id, slug")
    .single();
  if (error || !data) throw new Error(`save: ${error?.message ?? "no row"}`);
  return json({ ok: true, id: data.id, url: postUrl(data.slug) });
}

async function deletePost(service: Service, body: Record<string, unknown>): Promise<Response> {
  const slug = typeof body.slug === "string" ? body.slug.trim() : "";
  if (!SLUG_RE.test(slug)) return json({ ok: false, error: "slug is required" }, 400);

  const { data: post, error } = await service
    .from("blog_posts").select("id, cover_image_url").eq("slug", slug).maybeSingle();
  if (error) throw new Error(`find: ${error.message}`);
  if (!post) return json({ ok: true, deleted: false });

  const { error: delError } = await service.from("blog_posts").delete().eq("id", post.id);
  if (delError) throw new Error(`delete: ${delError.message}`);

  const file = coverFileFromUrl(post.cover_image_url);
  if (file) {
    const base = post.cover_image_url!.split("?")[0];
    const { count } = await service.from("blog_posts").select("id", { count: "exact", head: true })
      .like("cover_image_url", `${base}%`);
    if (!count) await service.storage.from(COVER_BUCKET).remove([file, cardName(file)]);
  }
  return json({ ok: true, deleted: true });
}

async function settingsGet(service: Service): Promise<Response> {
  const [{ data: settings, error }, { data: clicks, error: clickError }] = await Promise.all([
    service.from("site_settings").select("key, lang, value").order("key").order("lang"),
    service.rpc("site_bar_click_totals"),
  ]);
  if (error) throw new Error(`settings: ${error.message}`);
  if (clickError) throw new Error(`clicks: ${clickError.message}`);
  return json({ ok: true, settings: settings ?? [], clicks: clicks ?? [] });
}

async function settingsSet(service: Service, body: Record<string, unknown>): Promise<Response> {
  const parsed = parseSettings(body);
  if (!parsed.ok) return json({ ok: false, error: parsed.error }, 400);
  if (parsed.value.length === 0) return json({ ok: true, saved: 0 });
  const rows = parsed.value.map((i) => ({ ...i, updated_at: new Date().toISOString() }));
  const { error } = await service.from("site_settings").upsert(rows, { onConflict: "key,lang" });
  if (error) throw new Error(`settings save: ${error.message}`);
  return json({ ok: true, saved: rows.length });
}
