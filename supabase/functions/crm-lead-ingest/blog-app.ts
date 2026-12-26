/**
 * The blog-writing app's requests: checking them and turning them into rows.
 * Pure functions (no network, no database), so they are tested directly
 * (blog-app.test.ts). The handler is blog.ts.
 */

export const BLOG_SITE = "https://opalswift.com";
export const COVER_BUCKET = "blog-covers";
export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const LIMITS = {
  slug: 120,
  title: 300,
  metaTitle: 60,
  metaDescription: 155,
  excerpt: 2000,
  content: 400_000,
  tags: 30,
  tag: 60,
  faq: 50,
  faqText: 4000,
  category: 80,
  short: 300,
  coverBytes: 5 * 1024 * 1024,
  settingsItems: 100,
  settingsValueChars: 20_000,
} as const;
export const ACTIONS = ["upsert", "delete", "settings"] as const;

const COVER_TYPES: Record<string, string[]> = {
  "image/webp": ["webp"],
  "image/jpeg": ["jpg", "jpeg"],
};

export type PostRow = {
  slug: string;
  title: string;
  excerpt: string;
  content: string;
  content_html: string;
  cover_image_alt: string | null;
  category: string | null;
  tags: string[];
  target_keyword: string | null;
  meta_title: string | null;
  meta_description: string | null;
  faq: { question: string; answer: string }[];
  status: "draft" | "published";
  published_at: string;
  author_name: string | null;
};

export type CoverUpload = { bytes: Uint8Array; type: string; ext: string; name: string };

export type Upsert = { row: PostRow; cover: CoverUpload | null; card: CoverUpload | null };

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const cut = (v: string, n: number) => (v.length > n ? v.slice(0, n) : v);
const orNull = (v: string) => (v.trim() === "" ? null : v.trim());
/** Cut to n characters, at a word break when there is one near the end. */
export function cutWords(v: string, n: number): string {
  const s = v.replace(/\s+/g, " ").trim();
  if (s.length <= n) return s;
  const head = s.slice(0, n);
  const at = head.lastIndexOf(" ");
  return (at > n * 0.6 ? head.slice(0, at) : head).trim();
}

export function decodeBase64(b64: string): Uint8Array | null {
  try {
    const clean = b64.replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/** The card picture's name: the cover's, with "-card" before the extension. */
export function cardName(coverName: string): string {
  return coverName.replace(/(\.[a-z0-9]+)$/i, "-card$1");
}

/** The stored file a cover address points at, without any ?v= part. */
export function coverFileFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = /\/object\/public\/blog-covers\/([^?#]+)/.exec(url);
  return m ? decodeURIComponent(m[1]) : null;
}

export function parseUpsert(body: Record<string, unknown>, now: Date): Result<Upsert> {
  const slug = str(body.slug).trim();
  if (!SLUG_RE.test(slug) || slug.length > LIMITS.slug) {
    return { ok: false, error: "slug must be lowercase letters and digits with single hyphens" };
  }
  const title = str(body.title).trim();
  if (!title) return { ok: false, error: "title is required" };

  const status = str(body.status) === "published" ? "published" : "draft";
  let publishedAt = now;
  if (str(body.published_at)) {
    const d = new Date(str(body.published_at));
    if (Number.isNaN(d.getTime())) return { ok: false, error: "published_at is not a date-time" };
    publishedAt = d;
  }

  const tags = Array.isArray(body.tags)
    ? body.tags.map(str).map((t) => cut(t.trim(), LIMITS.tag)).filter(Boolean).slice(0, LIMITS.tags)
    : [];
  const faq = Array.isArray(body.faq)
    ? body.faq
      .map((f) => (f && typeof f === "object" ? f as Record<string, unknown> : {}))
      .map((f) => ({
        question: cut(str(f.question).trim(), LIMITS.faqText),
        answer: cut(str(f.answer).trim(), LIMITS.faqText),
      }))
      .filter((f) => f.question && f.answer)
      .slice(0, LIMITS.faq)
    : [];

  const metaTitle = cutWords(str(body.meta_title), LIMITS.metaTitle);
  const metaDescription = cutWords(str(body.meta_description), LIMITS.metaDescription);

  const row: PostRow = {
    slug,
    title: cut(title, LIMITS.title),
    excerpt: cut(str(body.excerpt).trim(), LIMITS.excerpt),
    content: cut(str(body.content_markdown ?? body.content), LIMITS.content),
    content_html: cut(str(body.content_html), LIMITS.content),
    cover_image_alt: orNull(cut(str(body.cover_image_alt), LIMITS.short)),
    category: orNull(cut(str(body.category), LIMITS.category)),
    tags,
    target_keyword: orNull(cut(str(body.target_keyword), LIMITS.short)),
    meta_title: orNull(metaTitle),
    meta_description: orNull(metaDescription),
    faq,
    status,
    published_at: publishedAt.toISOString(),
    author_name: orNull(cut(str(body.author_name), LIMITS.short)),
  };

  let cover: CoverUpload | null = null;
  let card: CoverUpload | null = null;
  const coverB64 = str(body.cover_image_base64);
  const cardB64 = str(body.cover_card_base64);
  if (coverB64 || cardB64) {
    const type = str(body.cover_image_type);
    const ext = str(body.cover_image_ext).replace(/^\./, "").toLowerCase();
    if (!COVER_TYPES[type]?.includes(ext)) {
      return { ok: false, error: "cover_image_type must be image/webp or image/jpeg, with a matching cover_image_ext" };
    }
    const name = `${slug}.${ext}`;
    for (const [b64, which] of [[coverB64, "cover"], [cardB64, "card"]] as const) {
      if (!b64) continue;
      const bytes = decodeBase64(b64);
      if (!bytes || bytes.length === 0) return { ok: false, error: `${which} picture is not valid base64` };
      if (bytes.length > LIMITS.coverBytes) return { ok: false, error: `${which} picture is over 5 MB` };
      const upload = { bytes, type, ext, name: which === "cover" ? name : cardName(name) };
      if (which === "cover") cover = upload;
      else card = upload;
    }
  }
  return { ok: true, value: { row, cover, card } };
}

export type SettingItem = { key: string; lang: string; value: unknown };

export function parseSettings(body: Record<string, unknown>): Result<SettingItem[]> {
  if (!Array.isArray(body.items)) return { ok: false, error: "items must be a list" };
  if (body.items.length > LIMITS.settingsItems) return { ok: false, error: "too many items" };
  const out: SettingItem[] = [];
  for (const it of body.items) {
    const o = it && typeof it === "object" ? it as Record<string, unknown> : {};
    const key = str(o.key).trim();
    const lang = str(o.lang).trim();
    if (!key || key.length > 100 || !lang || lang.length > 20) {
      return { ok: false, error: "each item needs a key and a lang" };
    }
    if (!("value" in o) || o.value === undefined) return { ok: false, error: `item ${key} has no value` };
    if (JSON.stringify(o.value).length > LIMITS.settingsValueChars) {
      return { ok: false, error: `item ${key} is too long` };
    }
    out.push({ key, lang, value: o.value });
  }
  return { ok: true, value: out };
}

export function postUrl(slug: string): string {
  return `${BLOG_SITE}/blog/${slug}`;
}

/** Constant-time comparison of two hex strings of the same length. */
export function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
