/**
 * The blog-writing app's requests (blog-app.ts).
 * Run: cd supabase/functions && deno test crm-lead-ingest/blog-app.test.ts
 */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  ACTIONS,
  cardName,
  coverFileFromUrl,
  cutWords,
  parseSettings,
  parseUpsert,
  postUrl,
  sameHex,
  sha256Hex,
} from "./blog-app.ts";
import { BLOG_APP_SECRET_SHA256 } from "./blog.ts";

const NOW = new Date("2026-12-26T22:00:00.000Z");
const PNG_1PX = btoa("not really a picture, but bytes");

Deno.test("ping lists upsert, delete and settings", () => {
  assertEquals([...ACTIONS], ["upsert", "delete", "settings"]);
});

Deno.test("the stored secret check is a SHA-256, never the secret itself", async () => {
  assert(/^[0-9a-f]{64}$/.test(BLOG_APP_SECRET_SHA256));
  assert(sameHex(await sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"));
  assert(!sameHex(await sha256Hex("abd"), BLOG_APP_SECRET_SHA256));
  assert(!sameHex("ab", "abc"));
});

Deno.test("a post is checked and normalised", () => {
  const r = parseUpsert({
    title: " Title ", slug: "my-first-post", excerpt: "Short", content_markdown: "# Hi",
    content_html: "<p>Hi</p>", category: "כספים", tags: ["a", "", "b"],
    meta_title: "x".repeat(80), meta_description: "word ".repeat(60),
    faq: [{ question: "Q?", answer: "A." }, { question: "", answer: "dropped" }],
    status: "published", published_at: "2026-12-27T06:00:00Z", author_name: "Writer",
    cover_image_alt: "Alt",
  }, NOW);
  assert(r.ok);
  const { row, cover, card } = r.value;
  assertEquals(row.title, "Title");
  assertEquals(row.content, "# Hi");
  assertEquals(row.tags, ["a", "b"]);
  assertEquals(row.faq, [{ question: "Q?", answer: "A." }]);
  assertEquals(row.status, "published");
  assertEquals(row.published_at, "2026-12-27T06:00:00.000Z");
  assert(row.meta_title!.length <= 60);
  assert(row.meta_description!.length <= 155 && !row.meta_description!.endsWith(" "));
  assertEquals(cover, null);
  assertEquals(card, null);
});

Deno.test("bad slugs, missing titles and bad dates are refused", () => {
  for (const slug of ["My-Post", "two--hyphens", "-lead", "trail-", "עברית", ""]) {
    assert(!parseUpsert({ title: "t", slug }, NOW).ok, slug);
  }
  assert(!parseUpsert({ slug: "ok" }, NOW).ok);
  assert(!parseUpsert({ title: "t", slug: "ok", published_at: "tomorrow-ish" }, NOW).ok);
});

Deno.test("no status means draft; no date means now", () => {
  const r = parseUpsert({ title: "t", slug: "ok" }, NOW);
  assert(r.ok);
  assertEquals(r.value.row.status, "draft");
  assertEquals(r.value.row.published_at, NOW.toISOString());
});

Deno.test("covers: name from the slug, card has -card before the extension", () => {
  const r = parseUpsert({
    title: "t", slug: "my-post", cover_image_base64: PNG_1PX, cover_card_base64: PNG_1PX,
    cover_image_type: "image/webp", cover_image_ext: "webp",
  }, NOW);
  assert(r.ok);
  assertEquals(r.value.cover?.name, "my-post.webp");
  assertEquals(r.value.card?.name, "my-post-card.webp");
  assertEquals(cardName("a-b.jpg"), "a-b-card.jpg");
  assert(!parseUpsert({ title: "t", slug: "x", cover_image_base64: PNG_1PX, cover_image_type: "image/png", cover_image_ext: "png" }, NOW).ok);
  assert(!parseUpsert({ title: "t", slug: "x", cover_image_base64: PNG_1PX, cover_image_type: "image/webp", cover_image_ext: "jpg" }, NOW).ok);
  assert(!parseUpsert({ title: "t", slug: "x", cover_image_base64: "%%%", cover_image_type: "image/jpeg", cover_image_ext: "jpg" }, NOW).ok);
});

Deno.test("cover addresses map back to their stored file", () => {
  assertEquals(
    coverFileFromUrl("https://x.supabase.co/storage/v1/object/public/blog-covers/my-post.webp?v=1"),
    "my-post.webp",
  );
  assertEquals(coverFileFromUrl("https://elsewhere.example/a.webp"), null);
  assertEquals(coverFileFromUrl(null), null);
});

Deno.test("settings items need a key, a lang and a value", () => {
  const ok = parseSettings({ items: [{ key: "sticky_bar", lang: "he", value: { enabled: false } }] });
  assert(ok.ok);
  assertEquals(ok.value.length, 1);
  assert(!parseSettings({ items: [{ key: "sticky_bar", value: 1 }] }).ok);
  assert(!parseSettings({ items: [{ key: "k", lang: "he" }] }).ok);
  assert(!parseSettings({}).ok);
});

Deno.test("cutWords cuts at a word break", () => {
  assertEquals(cutWords("one two three four", 9), "one two");
  assertEquals(cutWords("short", 60), "short");
});

Deno.test("post addresses are on the Hebrew blog", () => {
  assertEquals(postUrl("my-post"), "https://opalswift.com/blog/my-post");
});
