-- Blog posts sent by the owner's blog-writing app, plus site settings and
-- bottom-bar click counts (thread "Connect the blog-writing app to the blog").
--
-- The app sends finished posts to opalswift.com/api/blog, which hands them to
-- the crm-lead-ingest Edge Function (blog.ts). That function checks the app's
-- secret and writes here with the service role. The public site reads only
-- published posts whose time has come; nobody else can write.
--
-- Our own articles stay as files in apps/marketing/blog/posts; the website
-- shows both together and refuses an app slug that a file article already uses.

CREATE TABLE IF NOT EXISTS public.blog_posts (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug              text NOT NULL UNIQUE
                    CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 120),
  title             text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
  excerpt           text NOT NULL DEFAULT '',
  content           text NOT NULL DEFAULT '',
  content_html      text NOT NULL DEFAULT '',
  cover_image_url   text,
  cover_image_alt   text,
  category          text,
  tags              text[] NOT NULL DEFAULT '{}',
  target_keyword    text,
  meta_title        text CHECK (meta_title IS NULL OR char_length(meta_title) <= 60),
  meta_description  text CHECK (meta_description IS NULL OR char_length(meta_description) <= 155),
  faq               jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(faq) = 'array'),
  status            text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_at      timestamptz NOT NULL DEFAULT now(),
  author_name       text,
  reading_minutes   integer NOT NULL DEFAULT 1 CHECK (reading_minutes >= 1),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.blog_posts IS
  'Hebrew blog posts sent by the owner''s blog-writing app (written only by crm-lead-ingest/blog.ts). Public reads published posts whose published_at has passed.';

-- Lists: newest first, then id, so pages never repeat or skip a post.
CREATE INDEX IF NOT EXISTS blog_posts_list_idx
  ON public.blog_posts (status, published_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS blog_posts_category_idx
  ON public.blog_posts (category, status, published_at DESC, id DESC);

-- Reading time, worked out when a post is saved: about 200 words a minute.
CREATE OR REPLACE FUNCTION public.blog_posts_before_save()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  words integer;
BEGIN
  words := coalesce(array_length(regexp_split_to_array(btrim(NEW.content), '\s+'), 1), 0);
  IF btrim(NEW.content) = '' THEN words := 0; END IF;
  NEW.reading_minutes := greatest(1, ceil(words / 200.0)::integer);
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS blog_posts_before_save ON public.blog_posts;
CREATE TRIGGER blog_posts_before_save
  BEFORE INSERT OR UPDATE ON public.blog_posts
  FOR EACH ROW EXECUTE FUNCTION public.blog_posts_before_save();

ALTER TABLE public.blog_posts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS blog_posts_public_read ON public.blog_posts;
CREATE POLICY blog_posts_public_read ON public.blog_posts FOR SELECT
  TO anon, authenticated
  USING (status = 'published' AND published_at <= now());
GRANT SELECT ON TABLE public.blog_posts TO anon, authenticated;

-- Site settings: one entry per key + language. The public reads them (the
-- app's own notes, keys ending in _log, stay private); only the app, through
-- the receiving endpoint, writes them.
CREATE TABLE IF NOT EXISTS public.site_settings (
  key         text NOT NULL CHECK (char_length(key) BETWEEN 1 AND 100),
  lang        text NOT NULL CHECK (char_length(lang) BETWEEN 1 AND 20),
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (key, lang)
);

COMMENT ON TABLE public.site_settings IS
  'Website settings the same on every page (e.g. sticky_bar per language). Written only by crm-lead-ingest/blog.ts.';

ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS site_settings_public_read ON public.site_settings;
CREATE POLICY site_settings_public_read ON public.site_settings FOR SELECT
  TO anon, authenticated
  USING (key NOT LIKE '%\_log');
GRANT SELECT ON TABLE public.site_settings TO anon, authenticated;

-- First entry: only where none exists yet; never overwritten here.
INSERT INTO public.site_settings (key, lang, value)
VALUES ('sticky_bar', 'he',
        '{"enabled": true, "text": "הפתרון: OpalSwift", "url": "https://opalswift.com", "version": 1}'::jsonb)
ON CONFLICT (key, lang) DO NOTHING;

-- Clicks on the bottom bar's button, per wording version, page and day.
-- Nothing about the visitor is stored. Nobody reads it except the endpoint.
CREATE TABLE IF NOT EXISTS public.site_bar_clicks (
  key      text    NOT NULL,
  lang     text    NOT NULL,
  version  integer NOT NULL,
  page     text    NOT NULL DEFAULT '',
  day      date    NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
  clicks   bigint  NOT NULL DEFAULT 0,
  PRIMARY KEY (key, lang, version, page, day)
);
ALTER TABLE public.site_bar_clicks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.site_bar_clicks FROM anon, authenticated;

-- The one thing visitors may do: add 1 for the bar on the page they are on.
-- The version is read here, never taken from the visitor; only blog pages
-- are counted by path (anything else counts under '').
CREATE OR REPLACE FUNCTION public.count_sticky_bar_click(p_lang text, p_page text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_version integer;
  v_page text := split_part(split_part(coalesce(p_page, ''), '?', 1), '#', 1);
BEGIN
  SELECT CASE WHEN jsonb_typeof(value->'version') = 'number' THEN (value->>'version')::numeric::integer END
    INTO v_version
    FROM site_settings
   WHERE key = 'sticky_bar' AND lang = left(coalesce(p_lang, ''), 20)
     AND value->>'enabled' = 'true';
  IF v_version IS NULL THEN RETURN; END IF;

  v_page := left(v_page, 200);
  IF NOT (v_page = '/blog' OR v_page LIKE '/blog/%') THEN v_page := ''; END IF;

  INSERT INTO site_bar_clicks (key, lang, version, page, day, clicks)
  VALUES ('sticky_bar', left(p_lang, 20), v_version, v_page, (now() AT TIME ZONE 'UTC')::date, 1)
  ON CONFLICT (key, lang, version, page, day)
  DO UPDATE SET clicks = site_bar_clicks.clicks + 1;
END;
$$;
REVOKE ALL ON FUNCTION public.count_sticky_bar_click(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.count_sticky_bar_click(text, text) TO anon, authenticated;

-- Click totals for the app: summed over all days, the 2000 lines with most clicks.
CREATE OR REPLACE FUNCTION public.site_bar_click_totals()
RETURNS TABLE (key text, lang text, version integer, page text, clicks bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT c.key, c.lang, c.version, c.page, sum(c.clicks)::bigint AS clicks
    FROM site_bar_clicks c
   GROUP BY c.key, c.lang, c.version, c.page
   ORDER BY sum(c.clicks) DESC, c.key, c.lang, c.version, c.page
   LIMIT 2000;
$$;
REVOKE ALL ON FUNCTION public.site_bar_click_totals() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.site_bar_click_totals() TO service_role;

-- Covers: public pictures, a year-long cache, written only by the endpoint.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('blog-covers', 'blog-covers', true, 5242880, ARRAY['image/webp', 'image/jpeg'])
ON CONFLICT (id) DO UPDATE SET
  public             = EXCLUDED.public,
  file_size_limit    = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;
