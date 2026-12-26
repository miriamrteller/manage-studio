# Separate logins for every studio

Owner rule (26 Dec 2026): studios are entirely unrelated. The same email can be a client,
teacher or owner at any number of studios, and nothing is shared between them. Method chosen by
the coordinator on the owner's words: a separate login per studio (option A in the plan doc).

## The model

- One login = one Supabase Auth user = one `user_profiles` row = one studio (unchanged).
- Auth's email (unique per project) holds a **studio login key**:
  `s-<48 hex of sha256("<tenant id>:<email>")>@login.opalswift.com`
  (`packages/shared/src/studioLogin.ts`, SQL twin `private.studio_login_key()`).
- The real email is `user_profiles.email`. It is the only place code reads a login's email from.
- send-auth-email delivers every Auth email to the profile's real email (key → profile by user id).
- The platform owner keeps a real-email login with no studio.

## Steps (each its own PR, each safe on its own)

1. **Read the real email from the profile everywhere.** The ~11 SQL functions and ~44 app/function
   places that read `auth.users.email` / `user.email` read `user_profiles.email` instead. Today the
   two are equal, so nothing changes for anyone. Guard test: no new code reads the Auth email.
2. **send-auth-email delivers to the profile's email** (falls back to the Auth email, so old-form
   logins keep working).
3. **Sign-in pages use the key.** A studio page tries the key first, then (only while old-form
   logins exist) the plain email when that login belongs to this studio. Password, code, link and
   Forgot password all go through one helper. app.opalswift.com: owners' door (thread "Choose how
   app.opalswift.com sign-in works"), server-side, one email per studio.
4. **New logins are made in key form** (client logins, teachers, invites, self-serve sign-up).
   Self-serve: the login is moved to its new studio's key when the studio is created.
5. **Change login email** moves both the key and the profile email.
6. **Existing logins move** (prod task, dry run first, only after the plain-words plan is approved):
   per login, set Auth email to its key. Ids stay, so history stays attached.
   Undo: set Auth email back to the profile email (same task, `undo` mode).

Nothing here touches payment links, which never need a sign-in.
