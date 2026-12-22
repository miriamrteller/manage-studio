-- DEV ONLY (run by the dev-task workflow on the dev project, never on prod).
--
-- 22 Dec 2026: owner@photo.test is still refused on the dev site ("Invalid login credentials")
-- although 20261222082438_dev_reset_logins_for_takbull_test showed its password matches
-- devPassword123. Supabase Auth only finds a password login when the row also has
-- aud = 'authenticated', the zero instance_id, is_sso_user = false and the email exactly as typed
-- (lower case, no spaces). A shows which of those is wrong (1 row = yes, 0 rows = no; nothing
-- names data). B puts those fields right for every dev .test login. C checks.
-- Made-up .test addresses only (the repository is public).

-- A. Diagnose owner@photo.test.
SELECT 1 FROM auth.users WHERE email = 'owner@photo.test';                                              -- A1 email exact
SELECT 1 FROM auth.users WHERE lower(trim(email)) = 'owner@photo.test';                                 -- A2 email loose
SELECT 1 FROM auth.users WHERE lower(trim(email)) = 'owner@photo.test' AND aud = 'authenticated';       -- A3 aud
SELECT 1 FROM auth.users WHERE lower(trim(email)) = 'owner@photo.test'
   AND instance_id = '00000000-0000-0000-0000-000000000000'::uuid;                                     -- A4 instance
SELECT 1 FROM auth.users WHERE lower(trim(email)) = 'owner@photo.test' AND is_sso_user = false;         -- A5 not SSO
SELECT 1 FROM auth.users WHERE lower(trim(email)) = 'owner@photo.test' AND role = 'authenticated';      -- A6 role
SELECT 1 FROM auth.users WHERE lower(trim(email)) = 'owner@photo.test'
   AND encrypted_password LIKE '$2%';                                                                   -- A7 bcrypt hash
SELECT 1 FROM auth.identities i JOIN auth.users u ON u.id = i.user_id
 WHERE lower(trim(u.email)) = 'owner@photo.test' AND i.provider = 'email'
   AND i.provider_id = u.id::text;                                                                      -- A8 identity id
SELECT u.id FROM auth.users u WHERE lower(trim(u.email)) = 'owner@photo.test';                          -- A9 count of rows

-- B. Put the sign-in fields right for every dev .test login.
UPDATE auth.users u
   SET email = lower(trim(u.email)),
       aud = 'authenticated',
       role = 'authenticated',
       instance_id = '00000000-0000-0000-0000-000000000000'::uuid,
       is_sso_user = false,
       encrypted_password = extensions.crypt('devPassword123', extensions.gen_salt('bf', 10)),
       updated_at = now()
 WHERE u.deleted_at IS NULL
   AND lower(trim(u.email)) LIKE '%.test'
   AND NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = u.id AND p.is_platform_support);

-- C. Check: owner@photo.test now matches on every field Supabase Auth uses.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM auth.users
     WHERE email = 'owner@photo.test' AND aud = 'authenticated' AND is_sso_user = false
       AND instance_id = '00000000-0000-0000-0000-000000000000'::uuid
       AND encrypted_password = extensions.crypt('devPassword123', encrypted_password)) THEN
    RAISE EXCEPTION 'dev_fix_test_logins_auth_fields: owner@photo.test still not right';
  END IF;
END $$;
