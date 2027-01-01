> **Draft, not legal advice. Have an Israeli lawyer review before publishing.**
> Hebrew version: [05-cookie-storage-notice.he.md](05-cookie-storage-notice.he.md).

# Cookie and Local Storage Notice

Last updated: [[DATE]]

OpalSwift (and every studio site on `*.opalswift.com`) uses **only storage that is needed for the site to work**. There are **no advertising or social-media trackers**, and no third-party fonts loaded for tracking. We counts visits with Cloudflare Web Analytics. For each visit it records the page, the country, how fast the page loads, the page the visitor came from, and the type of device, browser and operating system. According to Cloudflare, it sets no cookies and does not track or fingerprint individual visitors. Because of that we do not show a cookie banner; this notice tells you what is stored.

## What is stored on your device

| Name / type | Where | Purpose | How long |
|---|---|---|---|
| `sb-…-auth-token` (and PKCE code verifier) | Local storage | Keeps you signed in (Supabase authentication) | Until you sign out or the session expires |
| `language` | Local storage | Remembers your chosen language (Hebrew/English) | Until you clear it |
| `nav-drawer-pinned`, `dashboard-layout-…`, `settings-draft-…` | Local storage | Admin screen preferences and unsaved settings drafts (never passwords or secrets) | Until you clear it / save the form |
| `enrolment-resume:…`, `enrollmentIntent`, `enrolmentResumeKey`, `portalEngagementId` | Session storage | Lets you continue an enrolment after signing in | Until you close the tab |
| `manageStudio.authCallbackUrl`, `gcal-oauth-done:…` | Session storage | Returns you to the right page after sign-in / Google Calendar connection | Until you close the tab |

## Third parties on payment pages

When you pay, the payment form is provided by the studio's payment provider (for example YPay or Stripe). That provider may set its own cookies for security and fraud prevention on its form. Stripe's script, if the studio uses Stripe, sets fraud-prevention cookies. These are governed by the provider's own policy.

Our hosting provider, Cloudflare, may set a strictly necessary security cookie (for example for bot protection) ([[CHECK Cloudflare dashboard: whether Bot Fight Mode / `__cf_bm` is active]]).

## Your choices

You can clear local and session storage and cookies in your browser settings. If you do, you will be signed out and preferences reset.

If we ever add other analytics or marketing tools, we will update this notice and ask for your consent first where required.

---

### How this was checked
Cloudflare Web Analytics (31 Dec 2026): Cloudflare adds its counter script (`static.cloudflareinsights.com/beacon.min.js`) to the pages it serves, so it is not in `package.json`; seen on opalswift.com, app.opalswift.com and studio sites. What it records: [Cloudflare's list of dimensions](https://developers.cloudflare.com/web-analytics/data-metrics/dimensions/) (country, host, path, referer, device type, browser, operating system). No cookies or fingerprinting: [cloudflare.com/web-analytics](https://www.cloudflare.com/web-analytics/) ("does not use any client-side state, such as cookies or localStorage"; "We also don't 'fingerprint' individuals via their IP address, User Agent string, or any other data").
Code review of `apps/web` on [[DATE OF REVIEW — 2026-11-01]]: no analytics or tracking packages in `package.json`; fonts are self-hosted (`@fontsource/*`, no Google Fonts requests); `src/lib/monitoring.ts` wires Sentry error monitoring (EU region, approved, listed in the DPA). As bundled, the Sentry SDK uses no browser storage and sets no cookies (checked in the built SDK code) — re-check after SDK upgrades. Storage keys listed above come from `src/lib/supabase.ts`, `src/contexts/LanguageContext.tsx`, `src/components/**`, `src/features/enrolment/lib/*`, `src/lib/authCallback.ts`, `src/pages/GoogleCalendarCallbackPage.tsx`.

### Awaiting lawyer review (see [AWAITING-LAWYER-REVIEW](AWAITING-LAWYER-REVIEW.md))
- [[LAWYER: confirm]] The sentence on counting visits with Cloudflare Web Analytics, which replaces "no analytics trackers" (item L9).
- [[LAWYER: confirm]] Grow is no longer named as an example payment provider (owner, 23 Dec 2026: OpalSwift no longer uses Grow). Nothing else in the passage changed. (Row 72)

### Sources relied on
- Israel has no cookie-specific statute. Collecting personal data through storage is governed by the Privacy Protection Law 5741-1981 (as amended by Amendment 13), §11 (notice when collecting). *Verify with lawyer whether any Privacy Protection Authority guidance on cookies/tracking applies.*
