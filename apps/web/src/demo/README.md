# Browser-only demo build

A clickable demo of the photographer version that runs entirely in the browser:
no Supabase, no Cloudflare, no emails, no payments.

```sh
VITE_DEMO_MODE=true pnpm --filter web build   # output: apps/web/dist-demo/
```

`dist-demo/` is a static site with relative asset paths and hash routing, so it
works from any URL (it is published as a claude.ai Artifact).

## How it works

`vite.config.ts` only adds the `demo-mode` plugin when `VITE_DEMO_MODE=true`:

- imports of `src/lib/supabase.ts` resolve to `src/demo/supabase.ts`, an
  in-memory client (`fakeSupabase.ts`) seeded from `seed.ts`;
- `src/lib/resolveTenantSubdomain.ts` resolves to a version that always returns
  the demo photographer tenant;
- `react-router-dom`'s `createBrowserRouter` becomes `createHashRouter`, and
  `window.location.href = '/…'` navigations become hash navigations;
- `@stripe/stripe-js` is stubbed, so the page makes no external requests;
- the HTML entry becomes `src/demo/main.tsx`, which adds the demo bar
  (banner, Photographer/Client switch, sent-messages outbox, gallery and
  invoice previews).

Without the flag nothing in `src/demo/` is imported, and the production build
output is byte-identical.

## Ballet studio demo

`VITE_DEMO_MODE=true VITE_DEMO_STUDIO=ballet` builds the same demo for a dance
studio ("Pirouette Dance Studio") into `dist-demo-ballet/`. The plugin only
swaps `seed.ts` for `ballet/seed.ts`; the demo code is shared. The studio takes
payment in person (`payment_provider 'offline'`, `invoicing_provider 'none'`),
and its waiver is the child health declaration from
`docs/legal/07b-health-declaration-child` (Hebrew and English). The demo bar
switch reads Studio / Parent.

## Appointment studios

`VITE_DEMO_STUDIO=appointments` (beauty room), `=therapist` and `=trainer` are the studios whose
clients book a time online. Each one's `seed.ts` only describes the studio: its services and
prices, clients, bookings, hours and colours. `appointments/build.ts` turns that into the
example data for all three. Service and client names can be given in English and Hebrew; the
example then opens in the language the website asked for (`?lang=`).

## The 1-minute tour

`tour/` walks a visitor through the same story in every example studio: the studio
adds something clients can book, a client books it and pays with a pretend card (the
app's own test card page, `confirm-mock-payment` in `dance.ts`), and the studio sees
it paid. It starts with `?tour=1`, or when the website's side panel asks for it
(`opalswift-tour` messages), and reports its steps to that panel with the demo's
progress (`embed.ts`). Steps live in `tour/tours.ts`, one tour per `VITE_DEMO_STUDIO`;
buttons are found by the app's own words, so a new field's example studio needs only
its tour added there.

The field pages show a 20-second video of each tour (`apps/marketing/public/try-video/`).
They are recorded again every week (`.github/workflows/tour-videos.yml`), and replaced only
when a tour's screens changed. By hand: `node apps/marketing/scripts/build-try.mjs`, then
`node apps/marketing/scripts/record-tour-videos.mjs`.

The example studios' features are what a real studio like them gets by default
(`features.ts`, from `featureDefinitions.generated.ts`, which CI checks against the database),
plus the seed's own `enabled_features` for features a studio switches on itself.

The in-browser database keeps whole rows, like the real one: a column nobody filled in holds
the database's default or null (`tableDefaults.generated.ts`, checked by CI the same way).
New in-browser versions of server code add rows with `insertRow`, never by pushing to a table.

## Files

| File | Purpose |
|---|---|
| `fakeSupabase.ts` | Query builder (filters, embeds, counts, writes), auth, rpc, functions |
| `seed.ts` | Studio, packages, clients, shoots at every stage, leads, payment requests (dates relative to today) |
| `rpcs.ts`, `functions.ts` | In-browser versions of the RPCs and Edge Functions the photographer screens call |
| `extensions.ts` | Later features (payment requests, gallery gating, quotes) |
| `rls.ts` | Simulated row-level security for the client view |
| `dance.ts` | Dance flows: enrolment checkout (pay at the studio), record-payment, age review, cancel, enrolment/waiver link emails |
| `guestEnrolment.ts` | A new family or adult signing up for a class, signed in or not |
| `ballet/seed.ts` | Ballet studio fixtures: season, classes by age, families, enrolments in every state, cash payments |
| `appointments/build.ts` | Example data for every appointment studio, from a short description |
| `appointments/`, `therapist/`, `trainer/` `seed.ts` | The beauty room, therapist and personal trainer |
| `images/` | Demo photos, `manifest.ts`, `CREDITS.md` (Unsplash License; no people) |

Append `?demo-debug` before the `#` to log every fake query to the console.
