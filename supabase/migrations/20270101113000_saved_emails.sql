-- =============================================================================
-- Saved emails in Platform > Emails to studios: keep them, and send them (owner, 1 Jan 2027).
--
-- platform_saved_emails              OpalSwift's own emails. The words are data the owner adds on that
--                                    page: never in the code.
-- platform_save_saved_email()        Adds one, or changes one language of it.
--
-- A saved email is an advertisement (Communications Law §30A), so it goes only to people whose
-- latest answer to news by email is yes, in consent_records of OpalSwift's own studio (HQ).
--
-- platform_saved_email_sends         One row per saved email and address: the unique rule is what stops
--                                    the same email reaching the same address twice.
-- platform_saved_email_people()      Who is on the list and where each one stands. Reads only.
-- platform_send_saved_email()        The owner's Send: puts the list in the queue. For a pasted address we
--                                    have no answer from, it first saves the yes the owner confirmed.
-- platform_stop_saved_email()        Takes back what has not gone yet.
-- claim_saved_email_send()           For the sender (_shared/saved-email-send.ts): the next one, asked
--                                    again about its answer, at most 50 a day (UTC, as the email
--                                    service counts), so sign-in codes and receipts always have room.
--
-- No existing data changes. To undo: drop the two tables and the functions.
-- =============================================================================
SET lock_timeout = '10s';

CREATE TABLE IF NOT EXISTS public.platform_saved_emails (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT NOT NULL UNIQUE CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  -- {"en": {"subject": "...", "html": "..."}, "he": {...}}: one language at least.
  words      JSONB NOT NULL CHECK (jsonb_typeof(words) = 'object' AND words <> '{}'::jsonb),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.platform_saved_emails IS
  'OpalSwift''s own saved emails (Platform > Emails to studios). Platform-only.';
ALTER TABLE public.platform_saved_emails ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_saved_emails FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.platform_saved_emails TO service_role;

CREATE OR REPLACE FUNCTION public.platform_save_saved_email(p_id UUID, p_name TEXT, p_lang TEXT, p_subject TEXT, p_html TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id    UUID;
  v_words JSONB;
BEGIN
  PERFORM private.platform_owner_only();
  IF coalesce(length(btrim(p_name)), 0) NOT BETWEEN 1 AND 80
     OR coalesce(length(btrim(p_subject)), 0) NOT BETWEEN 1 AND 200 OR p_subject ~ '[\r\n]'
     OR coalesce(length(btrim(p_html)), 0) NOT BETWEEN 1 AND 100000
     OR NOT coalesce(is_language(p_lang), false) THEN
    RAISE EXCEPTION 'saved_email_bad_words' USING ERRCODE = 'check_violation';
  END IF;
  v_words := jsonb_build_object(p_lang, jsonb_build_object('subject', btrim(p_subject), 'html', p_html));
  IF p_id IS NULL THEN
    INSERT INTO platform_saved_emails (name, words) VALUES (btrim(p_name), v_words)
    ON CONFLICT (name) DO NOTHING RETURNING id INTO v_id;
  ELSE
    IF EXISTS (SELECT 1 FROM platform_saved_emails WHERE name = btrim(p_name) AND id <> p_id) THEN
      RAISE EXCEPTION 'saved_email_name_taken' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE platform_saved_emails SET name = btrim(p_name), words = words || v_words, updated_at = now()
     WHERE id = p_id RETURNING id INTO v_id;
  END IF;
  IF v_id IS NULL THEN
    RAISE EXCEPTION '%', CASE WHEN p_id IS NULL THEN 'saved_email_name_taken' ELSE 'saved_email_not_found' END USING ERRCODE = 'check_violation';
  END IF;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.platform_save_saved_email(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_save_saved_email(UUID, TEXT, TEXT, TEXT, TEXT) TO authenticated;

CREATE TABLE IF NOT EXISTS public.platform_saved_email_sends (
  id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email_id  UUID NOT NULL REFERENCES public.platform_saved_emails(id) ON DELETE RESTRICT,
  address   TEXT NOT NULL CHECK (address = lower(btrim(address)) AND length(address) BETWEEN 3 AND 320),
  lang      TEXT NOT NULL CHECK (public.is_language(lang)),
  -- sending: taken by the sender. One that stays so was cut off, and is never sent again.
  status    TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'sending', 'sent', 'bounced', 'unknown', 'failed', 'skipped')),
  attempts  INT  NOT NULL DEFAULT 0,
  tried_at  TIMESTAMPTZ,
  queued_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  queued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_saved_email_sends_once UNIQUE (email_id, address)
);
COMMENT ON TABLE public.platform_saved_email_sends IS
  'Who each saved email is for and what became of it. Once per address, ever. Platform-only.';
CREATE INDEX IF NOT EXISTS platform_saved_email_sends_waiting ON public.platform_saved_email_sends (attempts, queued_at) WHERE status = 'waiting';
CREATE INDEX IF NOT EXISTS platform_saved_email_sends_tried ON public.platform_saved_email_sends (tried_at);
CREATE INDEX IF NOT EXISTS platform_saved_email_sends_queued_by ON public.platform_saved_email_sends (queued_by);

ALTER TABLE public.platform_saved_email_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_saved_email_sends FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.platform_saved_email_sends TO service_role;

-- So many a day, from midnight UTC, when the email service starts its count again.
CREATE OR REPLACE FUNCTION private.saved_emails_a_day()
RETURNS INT LANGUAGE sql IMMUTABLE SET search_path = public AS $$ SELECT 50 $$;
REVOKE ALL ON FUNCTION private.saved_emails_a_day() FROM PUBLIC, anon, authenticated;

-- ── Did this address agree? ──────────────────────────────────────────────────
-- 'yes', 'no' or NULL (never asked), for HQ. The latest answer decides, whoever it was saved for. Also a
-- no, whatever they answered: a client who switched email off, a studio that switched off OpalSwift's
-- tips by email, and an admin whose every studio has cancelled.
CREATE OR REPLACE FUNCTION private.news_answer(p_address TEXT)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN EXISTS (
      SELECT 1 FROM contact_preferences cp JOIN people p ON p.id = cp.person_id
       WHERE p.tenant_id = private.platform_hq_tenant() AND lower(btrim(p.email)) = lower(btrim(p_address))
         AND cp.account_member_id IS NULL AND NOT cp.email_opted_in) THEN 'no'
    WHEN (
      SELECT bool_or(NOT t.studio_tips) OR bool_and(t.deleted_at IS NOT NULL OR t.sub_status IS NOT DISTINCT FROM 'canceled')
        FROM user_profiles u JOIN tenants t ON t.id = u.tenant_id
       WHERE lower(btrim(u.email)) = lower(btrim(p_address)) AND 'tenant_admin' = ANY(u.role)
         AND NOT u.is_platform_support AND t.id IS DISTINCT FROM private.platform_hq_tenant()) THEN 'no'
    ELSE (
      SELECT CASE WHEN cr.granted THEN 'yes' ELSE 'no' END
        FROM consent_records cr
        LEFT JOIN people p ON p.id = cr.person_id
        LEFT JOIN leads l ON l.id = cr.lead_id
       WHERE cr.tenant_id = private.platform_hq_tenant() AND cr.kind = 'marketing_email'
         AND lower(btrim(coalesce(p.email, l.email))) = lower(btrim(p_address))
       ORDER BY cr.created_at DESC, cr.id DESC LIMIT 1)
  END;
$$;
REVOKE ALL ON FUNCTION private.news_answer(TEXT) FROM PUBLIC, anon, authenticated;

-- ── The list ─────────────────────────────────────────────────────────────────
-- p_people: the pasted list, [{"email": "...", "name": "..."}], or NULL for HQ's Leads.
-- state: 'already' (this email went to them, or is on its way), 'stopped' (they said no),
-- 'agreed', or 'new' (never asked).
CREATE OR REPLACE FUNCTION private.saved_email_people(p_email_id UUID, p_people JSONB)
RETURNS TABLE(address TEXT, name TEXT, state TEXT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_people IS NOT NULL THEN
    IF jsonb_typeof(p_people) <> 'array' OR jsonb_array_length(p_people) NOT BETWEEN 1 AND 500 THEN
      RAISE EXCEPTION 'saved_email_list_size' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_people) x
                WHERE coalesce(btrim(x ->> 'email'), '') !~ '^[^@[:space:]<>,;]+@[^@[:space:]<>,;]+\.[^@[:space:]<>,;]+$'
                   OR length(btrim(x ->> 'email')) > 320) THEN
      RAISE EXCEPTION 'saved_email_bad_address' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN QUERY
  WITH listed AS (
    SELECT lower(btrim(x.value ->> 'email')) AS a, nullif(left(btrim(x.value ->> 'name'), 200), '') AS n, x.ordinality AS o
      FROM jsonb_array_elements(coalesce(p_people, '[]'::jsonb)) WITH ORDINALITY x
    UNION ALL
    SELECT lower(btrim(l.email)), l.name, row_number() OVER (ORDER BY l.created_at, l.id)
      FROM leads l
     WHERE p_people IS NULL AND l.tenant_id = private.platform_hq_tenant() AND coalesce(btrim(l.email), '') <> ''
  ), once AS (
    SELECT listed.a, (array_agg(listed.n ORDER BY listed.o) FILTER (WHERE listed.n IS NOT NULL))[1] AS n, min(listed.o) AS o
      FROM listed GROUP BY listed.a
  )
  SELECT once.a, once.n,
         CASE
           WHEN EXISTS (SELECT 1 FROM platform_saved_email_sends s WHERE s.email_id = p_email_id AND s.address = once.a) THEN 'already'
           ELSE CASE private.news_answer(once.a) WHEN 'yes' THEN 'agreed' WHEN 'no' THEN 'stopped' ELSE 'new' END
         END
    FROM once ORDER BY once.o;
END;
$$;
REVOKE ALL ON FUNCTION private.saved_email_people(UUID, JSONB) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.platform_saved_email_people(p_email_id UUID, p_people JSONB DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM private.platform_owner_only();
  RETURN jsonb_build_object(
    'people', coalesce((SELECT jsonb_agg(jsonb_build_object('address', p.address, 'name', p.name, 'state', p.state))
                          FROM private.saved_email_people(p_email_id, p_people) p), '[]'::jsonb),
    'a_day', private.saved_emails_a_day(),
    -- Who it says it is from, as the sent email does.
    'sender', (SELECT jsonb_build_object('address', t.legal_profile ->> 'address', 'phone', t.legal_profile ->> 'phone')
                 FROM tenants t WHERE t.id = private.platform_hq_tenant()));
END;
$$;
REVOKE ALL ON FUNCTION public.platform_saved_email_people(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_saved_email_people(UUID, JSONB) TO authenticated;

-- ── Send ─────────────────────────────────────────────────────────────────────
-- p_agreed: the words the owner ticked about the pasted people never asked before. Without them nothing
-- is queued when there is such a person. Someone who said no is never asked for or changed here.
CREATE OR REPLACE FUNCTION public.platform_send_saved_email(p_email_id UUID, p_lang TEXT, p_people JSONB DEFAULT NULL, p_agreed TEXT DEFAULT NULL)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hq     UUID := private.platform_hq_tenant();
  v_words  JSONB;
  v_person UUID;
  v_lead   UUID;
  v_queued INT;
  r        RECORD;
BEGIN
  PERFORM private.platform_owner_only();
  -- A second press waits here, then finds everyone already on the list.
  PERFORM pg_advisory_xact_lock(hashtext('platform_send_saved_email'));
  SELECT words INTO v_words FROM platform_saved_emails WHERE id = p_email_id;
  IF v_words IS NULL OR p_lang IS NULL OR NOT v_words ? p_lang THEN
    RAISE EXCEPTION 'saved_email_not_found' USING ERRCODE = 'check_violation';
  END IF;

  IF p_people IS NOT NULL THEN
    FOR r IN SELECT * FROM private.saved_email_people(p_email_id, p_people) WHERE state = 'new' LOOP
      IF coalesce(btrim(p_agreed), '') = '' THEN
        RAISE EXCEPTION 'saved_email_not_confirmed' USING ERRCODE = 'check_violation';
      END IF;
      SELECT id INTO v_person FROM people WHERE tenant_id = v_hq AND lower(btrim(email)) = r.address ORDER BY created_at, id LIMIT 1;
      v_lead := NULL;
      IF v_person IS NULL THEN
        SELECT id INTO v_lead FROM leads WHERE tenant_id = v_hq AND lower(btrim(email)) = r.address ORDER BY created_at, id LIMIT 1;
        IF v_lead IS NULL THEN
          INSERT INTO leads (tenant_id, name, email, channel, stage, marketing_consent)
          VALUES (v_hq, coalesce(r.name, r.address), r.address, 'email', 'contacted', true) RETURNING id INTO v_lead;
        ELSE
          UPDATE leads SET marketing_consent = true WHERE id = v_lead AND tenant_id = v_hq;
        END IF;
      END IF;
      INSERT INTO consent_records (tenant_id, person_id, lead_id, kind, granted, wording, wording_version, source, recorded_by)
      VALUES (v_hq, v_person, v_lead, 'marketing_email', true, left(btrim(p_agreed), 2000), 'saved-email-list-2027-01-01', 'admin', auth.uid());
    END LOOP;
  END IF;

  INSERT INTO platform_saved_email_sends (email_id, address, lang, queued_by)
  SELECT p_email_id, p.address, p_lang, auth.uid()
    FROM private.saved_email_people(p_email_id, p_people) p WHERE p.state = 'agreed'
  ON CONFLICT ON CONSTRAINT platform_saved_email_sends_once DO NOTHING;
  GET DIAGNOSTICS v_queued = ROW_COUNT;
  RETURN v_queued;
END;
$$;
REVOKE ALL ON FUNCTION public.platform_send_saved_email(UUID, TEXT, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_send_saved_email(UUID, TEXT, JSONB, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.platform_stop_saved_email(p_email_id UUID)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_stopped INT;
BEGIN
  PERFORM private.platform_owner_only();
  DELETE FROM platform_saved_email_sends WHERE email_id = p_email_id AND status = 'waiting';
  GET DIAGNOSTICS v_stopped = ROW_COUNT;
  RETURN v_stopped;
END;
$$;
REVOKE ALL ON FUNCTION public.platform_stop_saved_email(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_stop_saved_email(UUID) TO authenticated;

-- ── The sender's next one ────────────────────────────────────────────────────
-- Marks it as sending before it goes, so two runs at once never take the same one. Nothing when the
-- day's 50 are used or none is due; one that was refused waits half an hour.
CREATE OR REPLACE FUNCTION public.claim_saved_email_send()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hq UUID := private.platform_hq_tenant();
  s    platform_saved_email_sends%ROWTYPE;
  who  RECORD;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('claim_saved_email_send'));
  IF (SELECT count(*) FROM platform_saved_email_sends
       WHERE status NOT IN ('waiting', 'skipped') AND tried_at >= date_trunc('day', now(), 'UTC')) >= private.saved_emails_a_day() THEN
    RETURN NULL;
  END IF;
  LOOP
    SELECT * INTO s FROM platform_saved_email_sends
     WHERE status = 'waiting' AND (tried_at IS NULL OR tried_at < now() - interval '30 minutes')
     ORDER BY attempts, queued_at, id LIMIT 1 FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN
      RETURN NULL;
    END IF;
    -- They may have said stop since the owner pressed Send.
    IF private.news_answer(s.address) = 'yes' THEN
      SELECT o.person_id, o.lead_id INTO who FROM marketing_optin_by_email(v_hq, s.address) o;
      EXIT WHEN FOUND;
    END IF;
    UPDATE platform_saved_email_sends SET status = 'skipped', tried_at = now() WHERE id = s.id;
  END LOOP;
  UPDATE platform_saved_email_sends SET status = 'sending', attempts = attempts + 1, tried_at = now() WHERE id = s.id;
  RETURN jsonb_build_object(
    'id', s.id, 'email_id', s.email_id, 'address', s.address, 'lang', s.lang, 'attempts', s.attempts + 1,
    'tenant_id', v_hq, 'person_id', who.person_id, 'lead_id', who.lead_id,
    'words', (SELECT words FROM platform_saved_emails WHERE id = s.email_id));
END;
$$;
REVOKE ALL ON FUNCTION public.claim_saved_email_send() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_saved_email_send() TO service_role;

-- ── The page ─────────────────────────────────────────────────────────────────
-- The saved emails, and how far each one has got.
CREATE OR REPLACE FUNCTION public.platform_saved_emails()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM private.platform_owner_only();
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
             'id', e.id, 'name', e.name, 'words', e.words,
             'sends', (SELECT jsonb_build_object(
                                'sent', count(*) FILTER (WHERE s.status = 'sent'),
                                'waiting', count(*) FILTER (WHERE s.status = 'waiting'),
                                'not_sent', count(*) FILTER (WHERE s.status IN ('bounced', 'failed')),
                                'unsure', count(*) FILTER (WHERE s.status = 'unknown' OR (s.status = 'sending' AND s.tried_at < now() - interval '10 minutes')))
                         FROM platform_saved_email_sends s WHERE s.email_id = e.id))
           ORDER BY e.name)
      FROM platform_saved_emails e), '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.platform_saved_emails() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_saved_emails() TO authenticated;
