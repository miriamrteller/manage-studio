# Self-serve studio signup (free beta)

"Start free beta" on app.opalswift.com lets a studio owner create their own studio, with no card and no payment. It is **off** until you switch it on.

## How it works

1. **Start.** On app.opalswift.com/create-studio the owner enters their name and email. We email a confirmation link. The email comes from the existing auth email hook and is OpalSwift-branded. The account exists from now on, but it has **no studio and no profile**, so it can't see or change anything.
   - Someone who came from the email box on opalswift.com finds their email filled in ([MARKETING-SITE.md](MARKETING-SITE.md#the-email-box)). Anyone else sees the same optional tick for news here.
   - Sending the link makes them a lead in HQ's Leads, or moves on the lead they already are (`send-auth-email/signup-lead.ts`).
2. **Confirm.** The link brings them back to /create-studio, signed in. They go through the setup wizard (the same one used at /platform/onboard), in self-serve mode:
   - Studio: name, language, country
   - Type
   - Payments and documents (card providers are connected later in Settings)
   - Colours (OpalSwift default)
   - Address (live availability check; reserved names are refused)
   - Review, with a required checkbox: Terms of Service, DPA and OpalSwift Privacy Policy
3. **Create.** The `provision-studio` Edge Function (action `self_serve`) calls `create_self_serve_studio`. In one transaction, that function:
   - creates the studio
   - makes the account its admin
   - stores the terms acceptance in `legal_acceptances`: version, language, time, IP and browser
4. **Done.** The owner sees the "Next: finish setup" checklist and a **Go to your studio** button. The button signs them in on `https://<address>.opalswift.com`, using the existing `/auth/session-handoff` route.

New studios start as `sub_status = 'trialing'` with no `trial_ends_at`, which means a free beta. Every studio has this status today, with the same features. `tenants.signup_source = 'self_serve'` marks them. Your Studios list on app.opalswift.com shows the source, status and creation date of each studio.

### Links to share

Share the main page, with a tag that says where the link was posted: `https://opalswift.com/?from=status`. People look around first and press "Try it free" when they are ready (owner, 1 Jan 2027).

`app.opalswift.com/signup` links that are already out open that main page too, and keep their `?from=` and `?lang=`. So do `/create-studio` links with the tags given out for sharing, `status` and `swap` (`SHARED_LINK_TAGS` in `apps/web/src/lib/sharedSignupLink.ts`). The form still opens from:
- every "Try it free" button and the email box on opalswift.com, which go to `/create-studio`
- a link made for one person: an email already filled in (`#email=`, as in the reminder email), a private code (`?offer=`), the private test link (`?private=1`), the confirmation email
- "Sign up" inside the app, and any link pressed on an opalswift.com page
- any link with `start=1`. The website's `visit-tag.js` adds it when it puts a visitor's tag on a sign-up button, so `?from=status&start=1` opens the form

A sign-up link can carry `?from=<tag>` (for example `?from=status` or `?from=swap`). The tag is kept through the confirmation email, saved on the new studio as `tenants.signup_from`, and shown on that studio's lead in HQ's Leads as the campaign and in the "New lead" email to HQ ("Came from"). A missing or invalid tag is ignored; sign-up still works. Migration: `20261231083500_signup_from_tag.sql`.

## Server-side rules

The database and the Edge Function enforce these rules. The browser cannot get around them.

- The email must be confirmed (`auth.users.email_confirmed_at`).
- One studio per account. An account that already has a profile is refused: it already has a studio, or it is the platform owner.
- The address must be valid, not reserved (`is_reserved_subdomain`) and not taken.
- The terms must be accepted.
- The service has to be switched on: `SELF_SERVE_SIGNUP_ENABLED=true`. While it is off, only a confirmed account whose address is on the private list `SELF_SERVE_PRIVATE_EMAILS` (a secret, comma-separated, the exact address with any `+` part) may create a studio.
- If `TURNSTILE_SECRET_KEY` is set, a Turnstile token is required.

## Test it on the live site before it opens

The platform owner can sign up as a new studio on the live site while sign-up stays closed to everyone else:

1. **Supabase → Edge Functions → Secrets:** add `SELF_SERVE_PRIVATE_EMAILS` = the test address (for example a Gmail address with `+test1`, never signed in before). Nothing else changes.
2. Open `https://app.opalswift.com/create-studio?private=1` and sign up with that address. Without `?private=1` the page still goes to sign-in, and any other address is refused by the server.
3. To try the OpalSwift plan before prices are live: **Platform → Features**, that studio, switch on "Show the OpalSwift plan page to this studio before prices go live". It pays test amounts of ₪1.
4. Afterwards, delete the secret.

## Give one studio longer for free

For a friend trying OpalSwift, once they have signed up: **Platform → Features**, choose their studio, **Free until**, press **3 more months** or pick a day, then Save. The studio is free to the end of that day, then asked to choose a plan at the price it signed up for.

## Switch it on

1. **Supabase → Authentication → Sign In / Providers:** "Allow new users to sign up" must be ON (it already is, from the platform-owner setup).
2. **Supabase → Authentication → URL Configuration → Redirect URLs:** keep `https://app.opalswift.com/**`.
3. **Supabase → Edge Functions → Secrets:** add `SELF_SERVE_SIGNUP_ENABLED` = `true`.
4. **GitHub → Settings → Environments → production → Variables:** add `VITE_ENABLE_SELF_SERVE_SIGNUP` = `true`.
5. Run **deploy-prod**.

To switch it off again, set both values to `false` (or delete them) and deploy. Studios that already exist are not affected.

## CAPTCHA (Cloudflare Turnstile)

Turnstile is free, and the project already uses Cloudflare. Every form that calls Supabase sign-in or sign-up shows the check when `VITE_TURNSTILE_SITE_KEY` is set, and sends its token:
- studio login (password, magic link, email code and its resend)
- client signup by email
- the enrolment "send me a new link" form
- the current-password check when changing a password
- the self-serve start page

Code verification needs no token.

On the start page and the wizard's Review step the check runs out of sight and never holds the button (`useCaptcha().pass()`): a press waits for it and then goes by itself. Cloudflare shows its box only when it wants a tick, and the page then says so. If the check can't load, fails, or says nothing for 10 seconds after the press (an internet filter), our server sends the same email instead, within its own hourly limits (`_shared/sign-in-code-without-check.ts`). The email typed in the website's box is saved to HQ's Leads before any of this.

Do the steps in this order. Turning on Supabase CAPTCHA before the site key is live would stop every sign-in.

1. **Cloudflare → Turnstile → Add widget:**
   - Hostnames: `opalswift.com` (this covers `app.` and every studio subdomain), plus each studio's custom domain, for example `app.creativeballetacademy.com`
   - Mode: Managed

   Copy the **site key** and the **secret key**.
2. **GitHub → Settings → Environments → production → Variables:** add `VITE_TURNSTILE_SITE_KEY` = the site key. Run **deploy-prod**, then check that the login page shows the check.
3. **Supabase → Edge Functions → Secrets:** `TURNSTILE_SECRET_KEY` = the secret key. From then on, creating a self-serve studio needs a passed check, which the wizard runs on the Review step.
4. **Supabase → Authentication → Attack Protection → Enable CAPTCHA protection:**
   - Provider: Turnstile
   - Secret key: the same secret key

   From then on, Supabase refuses sign-ins and sign-ups without a passed check.

deploy-web passes both web settings to the build from the production environment's variables: `VITE_ENABLE_SELF_SERVE_SIGNUP` and `VITE_TURNSTILE_SITE_KEY`. A variable that isn't set builds as empty, so the feature stays off and no check is shown.

**To turn CAPTCHA off:** switch off Supabase CAPTCHA (step 4) **first**, then remove the site key and deploy.

Other limits on abuse:
- Supabase's own email rate limits (Authentication → Rate Limits)
- the confirmed-email rule
- one studio per account
- reserved names
