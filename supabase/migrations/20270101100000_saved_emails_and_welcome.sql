-- =============================================================================
-- Saved emails, and a welcome email for the first studios from one link (owner, 1 Jan 2027).
--
-- platform_saved_emails    OpalSwift's own emails, kept in Platform > Emails to studios to look at and
--                          copy. The words are data the owner adds: never in the code.
-- platform_welcome_offer   At most one: the first `places` studios that signed up with a link's tag
--                          (tenants.signup_from) are free to the end of `free_until` and get one saved
--                          email. Off until the owner switches it on.
-- platform_welcome_spots   The studios that got a place. The primary key is what stops a second one.
-- give_welcome_spots()     For the hourly run-idea-steps job (_shared/welcome-email.ts).
--
-- private.set_free_until holds the steps of platform_set_free_until, unchanged, so a place and
-- Platform > Features move a trial's end in one and the same way.
--
-- No studio's data changes here. To undo: drop the three tables and the two new functions, and put
-- platform_set_free_until back as in 20261230004500_studio_free_until.
-- =============================================================================
SET lock_timeout = '10s';

CREATE TABLE IF NOT EXISTS public.platform_saved_emails (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT NOT NULL UNIQUE CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  -- {"en": {"subject": "...", "html": "..."}, "he": {...}}: one language at least.
  words      JSONB NOT NULL CHECK (jsonb_typeof(words) = 'object' AND (words ? 'en' OR words ? 'he')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.platform_saved_emails IS
  'OpalSwift''s own saved emails (Platform > Emails to studios). Platform-only.';

CREATE TABLE IF NOT EXISTS public.platform_welcome_offer (
  singleton  BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled    BOOLEAN NOT NULL DEFAULT false,
  signup_tag TEXT NOT NULL CHECK (signup_tag ~ '^[a-z0-9-]{1,40}$'),
  places     INT  NOT NULL CHECK (places >= 0),
  free_until DATE NOT NULL,
  email_id   UUID NOT NULL REFERENCES public.platform_saved_emails(id) ON DELETE RESTRICT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.platform_welcome_offer IS
  'What the first studios from one sign-up link get. Changing it never changes a place already given. Platform-only.';
CREATE INDEX IF NOT EXISTS platform_welcome_offer_email ON public.platform_welcome_offer (email_id);

CREATE TABLE IF NOT EXISTS public.platform_welcome_spots (
  tenant_id UUID PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  given_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.platform_welcome_spots IS 'Studios that got a welcome place. Platform-only.';

ALTER TABLE public.platform_saved_emails  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_welcome_offer ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_welcome_spots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_saved_emails, public.platform_welcome_offer, public.platform_welcome_spots FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.platform_saved_emails, public.platform_welcome_offer, public.platform_welcome_spots TO service_role;

-- ── Free until a day, in one place ───────────────────────────────────────────
-- As platform_set_free_until in 20261230004500_studio_free_until; its callers check who is asking.
CREATE OR REPLACE FUNCTION private.set_free_until(p_tenant_id UUID, p_day DATE, p_actor UUID)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date;
  v_old   TIMESTAMPTZ;
  v_close TIMESTAMPTZ;
  v_new   TIMESTAMPTZ;
BEGIN
  SELECT trial_ends_at, bookings_close_at INTO v_old, v_close FROM tenants WHERE id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Studio not found';
  END IF;
  -- A studio OpalSwift set up has no end: a day here would only start one.
  IF v_old IS NULL THEN
    RAISE EXCEPTION 'free_until_no_trial' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM studio_subscriptions WHERE tenant_id = p_tenant_id AND card_token_enc IS NOT NULL) THEN
    RAISE EXCEPTION 'free_until_on_plan' USING ERRCODE = 'check_violation';
  END IF;
  IF p_day IS NULL OR p_day <= v_today OR p_day > v_today + 366 THEN
    RAISE EXCEPTION 'free_until_bad_day' USING ERRCODE = 'check_violation';
  END IF;

  -- The last second of that day in Israel: the studio reads that day as its last free one.
  v_new := ((p_day + 1)::timestamp AT TIME ZONE 'Asia/Jerusalem') - interval '1 second';
  UPDATE tenants SET
    signup_trial_ends_at = COALESCE(signup_trial_ends_at, v_old),
    trial_ends_at        = v_new,
    -- New bookings pause as long after the end as before.
    bookings_close_at    = v_new + (v_close - v_old),
    -- The emails about the end go again, for the new day.
    trial_emails_sent    = '{}',
    updated_at           = now()
  WHERE id = p_tenant_id;

  -- A founder's price is held as long as its trial and the days after it (claim_private_offer_for),
  -- so free time never costs a founder its price. Never shorter, and a place that ran out stays free.
  UPDATE platform_private_claims
     SET held_until = greatest(held_until, coalesce(v_new + (v_close - v_old), v_new))
   WHERE tenant_id = p_tenant_id AND held_until > now();

  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, before_state, after_state)
  VALUES (p_tenant_id, p_actor, 'UPDATE', 'free_until', p_tenant_id,
          jsonb_build_object('trial_ends_at', v_old), jsonb_build_object('trial_ends_at', v_new));
  RETURN v_new;
END;
$$;
REVOKE ALL ON FUNCTION private.set_free_until(UUID, DATE, UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION platform_set_free_until(p_tenant_id UUID, p_day DATE)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT COALESCE(is_super_admin(), false) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN private.set_free_until(p_tenant_id, p_day, auth.uid());
END;
$$;
REVOKE ALL ON FUNCTION platform_set_free_until(UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION platform_set_free_until(UUID, DATE) TO authenticated;

-- ── The places ───────────────────────────────────────────────────────────────
-- Gives the places still free, first come first served, and answers how many it gave. A place and
-- its free time are saved together or not at all. A studio on a plan already, or one with no trial,
-- takes no place: there is no free time to give it.
CREATE OR REPLACE FUNCTION public.give_welcome_spots()
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  o       platform_welcome_offer%ROWTYPE;
  s       RECORD;
  v_given INT := 0;
BEGIN
  -- Two runs at once wait for each other here, so places are never given past the number.
  SELECT * INTO o FROM platform_welcome_offer WHERE enabled FOR UPDATE;
  IF NOT FOUND OR o.free_until <= (now() AT TIME ZONE 'Asia/Jerusalem')::date THEN
    RETURN 0;
  END IF;
  FOR s IN
    SELECT t.id, t.trial_ends_at
      FROM tenants t
      JOIN private.studio_email_rows() e ON e.tenant_id = t.id
     WHERE t.signup_from = o.signup_tag
       AND t.trial_ends_at IS NOT NULL
       AND t.deleted_at IS NULL
       AND e.is_open AND e.admin_email IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM studio_subscriptions p WHERE p.tenant_id = t.id AND p.card_token_enc IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM platform_welcome_spots w WHERE w.tenant_id = t.id)
     ORDER BY t.created_at, t.id
     LIMIT greatest(o.places - (SELECT count(*) FROM platform_welcome_spots), 0)
  LOOP
    INSERT INTO platform_welcome_spots (tenant_id) VALUES (s.id);
    -- Never shorter than the trial it has.
    IF (s.trial_ends_at AT TIME ZONE 'Asia/Jerusalem')::date < o.free_until THEN
      PERFORM private.set_free_until(s.id, o.free_until, NULL);
    END IF;
    v_given := v_given + 1;
  END LOOP;
  RETURN v_given;
END;
$$;
REVOKE ALL ON FUNCTION public.give_welcome_spots() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.give_welcome_spots() TO service_role;

-- Platform > Emails to studios, "Saved emails": the emails, and where the welcome email stands.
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
             'welcome', CASE WHEN o.email_id IS NULL THEN NULL ELSE jsonb_build_object(
               'enabled', o.enabled, 'places', o.places, 'given', (SELECT count(*) FROM platform_welcome_spots)) END)
           ORDER BY e.name)
      FROM platform_saved_emails e
      LEFT JOIN platform_welcome_offer o ON o.email_id = e.id), '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.platform_saved_emails() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_saved_emails() TO authenticated;
