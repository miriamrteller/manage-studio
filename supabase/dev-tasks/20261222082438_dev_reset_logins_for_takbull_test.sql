-- DEV ONLY (run by the dev-task workflow on the dev project, never on prod).
--
-- 22 Dec 2026: owner@photo.test with devPassword123 is refused again on the dev site
-- ("That email and password don't match"), which blocks the Takbull sandbox test on Lens Studio.
-- Same steps as 20261115065918_dev_logins_again_and_test_clients (a dev task runs once per file):
-- A. diagnose owner@photo.test as it is now (1 row = yes, 0 rows = no; nothing names data);
-- C. every dev login again gets devPassword123, a confirmed email, '' token columns, no ban,
--    and an email identity. Support logins are skipped: they never have a password.
-- D. check; E. one SELECT per test login group (1 row = exists, in that studio, with that role).
-- Made-up .test addresses only (the repository is public).

-- A. Diagnose owner@photo.test as it is now.
SELECT 1 FROM auth.users WHERE lower(email) = 'owner@photo.test';                                     -- A1 exists
SELECT 1 FROM auth.users WHERE lower(email) = 'owner@photo.test' AND deleted_at IS NULL;              -- A2 not deleted
SELECT 1 FROM auth.users WHERE lower(email) = 'owner@photo.test'
   AND encrypted_password = extensions.crypt('devPassword123', encrypted_password);                   -- A3 password matches
SELECT 1 FROM auth.users WHERE lower(email) = 'owner@photo.test' AND email_confirmed_at IS NOT NULL;  -- A4 confirmed
SELECT 1 FROM auth.users WHERE lower(email) = 'owner@photo.test'
   AND (banned_until IS NULL OR banned_until < now());                                                -- A5 not banned
SELECT 1 FROM auth.users u JOIN auth.identities i ON i.user_id = u.id AND i.provider = 'email'
 WHERE lower(u.email) = 'owner@photo.test';                                                           -- A6 has email identity
SELECT 1 FROM auth.users u JOIN auth.identities i ON i.user_id = u.id AND i.provider = 'email'
 WHERE lower(u.email) = 'owner@photo.test' AND lower(i.identity_data->>'email') = 'owner@photo.test'; -- A7 identity email matches
SELECT 1 FROM auth.users u JOIN public.user_profiles p ON p.id = u.id JOIN public.tenants t ON t.id = p.tenant_id
 WHERE lower(u.email) = 'owner@photo.test' AND t.subdomain = 'lensstudio' AND 'tenant_admin' = ANY (p.role); -- A8 lensstudio owner
-- A9 how many dev logins do not match devPassword123 right now
SELECT u.id FROM auth.users u
 WHERE u.deleted_at IS NULL AND coalesce(u.is_anonymous, false) = false AND u.email IS NOT NULL
   AND u.encrypted_password IS DISTINCT FROM extensions.crypt('devPassword123', u.encrypted_password);

-- C. Same password for every login (support logins have none, by design).
UPDATE auth.users u
   SET encrypted_password = extensions.crypt('devPassword123', extensions.gen_salt('bf')),
       email_confirmed_at = coalesce(u.email_confirmed_at, now()),
       banned_until = NULL,
       confirmation_token = coalesce(u.confirmation_token, ''),
       recovery_token = coalesce(u.recovery_token, ''),
       email_change_token_new = coalesce(u.email_change_token_new, ''),
       email_change = coalesce(u.email_change, ''),
       updated_at = now()
 WHERE u.deleted_at IS NULL
   AND coalesce(u.is_anonymous, false) = false
   AND u.email IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = u.id AND p.is_platform_support);

-- C2. An email identity for any login that has none.
INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
SELECT gen_random_uuid(), u.id,
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       'email', u.id::text, now(), now(), now()
  FROM auth.users u
 WHERE u.deleted_at IS NULL
   AND coalesce(u.is_anonymous, false) = false
   AND u.email IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = u.id AND i.provider = 'email');

-- D. Check.
DO $$
DECLARE v_bad int;
BEGIN
  SELECT count(*) INTO v_bad
    FROM auth.users u
   WHERE u.deleted_at IS NULL
     AND coalesce(u.is_anonymous, false) = false
     AND u.email IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = u.id AND p.is_platform_support)
     AND u.encrypted_password IS DISTINCT FROM extensions.crypt('devPassword123', u.encrypted_password);
  IF v_bad <> 0 THEN
    RAISE EXCEPTION 'dev_reset_logins_for_takbull_test: % login(s) still on another password', v_bad;
  END IF;
END $$;

-- E. Each test login: 1 row = exists, in that studio, with that role (clients: linked client record).
SELECT 1 FROM auth.users u JOIN public.user_profiles p ON p.id = u.id JOIN public.tenants t ON t.id = p.tenant_id
 WHERE lower(u.email) = 'admin@opalswift.com' AND t.subdomain = 'creativeballet' AND 'super_admin' = ANY (p.role);
SELECT 1 FROM auth.users u JOIN public.user_profiles p ON p.id = u.id JOIN public.tenants t ON t.id = p.tenant_id
 WHERE lower(u.email) = 'parent@ballet.test' AND t.subdomain = 'creativeballet';
SELECT 1 FROM auth.users u JOIN public.user_profiles p ON p.id = u.id JOIN public.tenants t ON t.id = p.tenant_id
 WHERE (lower(u.email), t.subdomain) IN (('owner@ballet.test', 'belladance'), ('owner@photo.test', 'lensstudio'),
       ('owner@beauty.test', 'velvetbeauty'), ('owner@artclass.test', 'artclass'),
       ('owner@photographer.test', 'photographer'), ('owner@sofer.test', 'sofer'),
       ('owner@therapist.test', 'therapist'))
   AND 'tenant_admin' = ANY (p.role);
