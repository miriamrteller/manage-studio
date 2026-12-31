# Single source of truth

Every value and every rule has one home. Everything else reads it from there.
When two places work the same thing out, they drift apart, and a family is
shown one amount, charged another and reminded of a third.

`apps/web/src/__tests__/single-source-of-truth.test.ts` fails when a copy
comes back, and names the file and line.

## The standard

1. **Stored once.** A fact lives in one table column. Other tables point to it
   (a foreign key), never copy it.
2. **Worked out once.** A rule (a price, a discount, an amount owed) is one pure
   function in `packages/shared`. The web app imports it as `@shared/…`; Edge
   Functions import the built copy from `supabase/functions/_shared/email-dist`
   (`pnpm email:bundle`). Database functions that must apply the same rule have
   a test that compares them with the shared function.
3. **Shown once.** Formatting (money, dates, languages) has one function.
4. **A record of what was agreed is not a copy.** A receipt, an order line's
   price at the time of sale, or the term price a family was shown, is kept on
   purpose and must not change when the price list changes. Name such columns
   for what they are, and never use them as the current price.
5. **Guarded.** Each rule here has a check in the test above.

## Homes

| What | Home |
| --- | --- |
| Formatting money | `formatCurrency` in `packages/shared/src/format.ts` |
| Email addresses in Markdown (legal pages, blog, lawyer pack) | `markdownEmailLinks` in `packages/shared/src/markdownEmailLinks.ts`, given to every `new Marked(…)` |
| App language to locale | `localeFor` in `packages/shared/src/format.ts`, which reads each language's locale from `packages/shared/src/i18n/languages.ts` |
| Minor and major units, amount boxes, provider amounts | `packages/shared/src/money.ts` |
| What an enrolment is charged (discounts, first payment, each month) | `packages/shared/src/classCharge.ts` |
| Term pricing | `packages/shared/src/termPricing.ts` |
| Deposit and balance split | `packages/shared/src/jobPayments.ts` |
| What clients owe | Rules: `packages/shared/src/owed.ts`. Amounts: the `owed` Edge Function (`supabase/functions/_shared/owed/load-owed.ts`), which all screens read through `useOwed` |
| Class checkout request and answer | `packages/shared/src/checkout.ts` |
| Payment ways (cash, bank transfer, Bit, cheque) and the pay-direct rules | `packages/shared/src/paymentMethods.ts` |
| Payment request statuses | `packages/shared/src/jobPayments.ts` |
| Which payment requests are still to pay, and what is outstanding, paid or requested | `packages/shared/src/jobPaymentRequestState.ts` |
| Studio shop cart total | `shopCartTotalMinor` in `packages/shared/src/shopCart.ts` |
| Which providers pair and what each can do (card links, monthly fees, project payment links) | `packages/shared/src/providerPairing.ts` |
| Which months of a class fee are open, who is reminded and on which days | `packages/shared/src/monthlyFees.ts` (read by `supabase/functions/_shared/collections/monthly-fees.ts`) |
| Payment screenshot size and image types | `packages/shared/src/paymentMethods.ts` |
| Receipts sent per request from Finance import | `packages/shared/src/importedReceipts.ts` |
| Which tax document was issued, and each provider's document codes | `packages/shared/src/documentKind.ts` |
| VAT rate on a date, and the VAT in a paid amount | `packages/shared/src/vat.ts` |
| Enrolment statuses, and which are open, cancellable or block a second enrolment | `packages/shared/src/enrolmentStatuses.ts` |
| Client portal, photo order and SmugMug callback addresses | `packages/shared/src/appPaths.ts` |
| Photo shop and feedback storage buckets | `packages/shared/src/storageBuckets.ts` |
| Lead channels | `packages/shared/src/leadChannels.ts` |
| Feedback kinds (bug, idea, help) | `packages/shared/src/feedback.ts` |
| Self-serve sign-up marker | `packages/shared/src/selfServeSignup.ts` |
| A sign-up lead: its steps, the pages it can come from, and the words and version of the tick for news (the website's `start-box.js` keeps the same words; `start.test.mjs` compares them) | `packages/shared/src/signupLead.ts`, words in `packages/shared/src/i18n/copy-*.json` |
| Assistant reply and prefill shapes | `packages/shared/src/assistantReply.ts` |
| Class trial states and a lead's trial summary | `packages/shared/src/trials.ts` |
| Busy calendar time | `packages/shared/src/calendar.ts` |
| SmugMug galleries and "Check gallery" lines | `packages/shared/src/smugmug.ts` |
| Where a client goes after signing a job contract | `packages/shared/src/jobNextStep.ts` |
| Whether checkout shows the waiver to sign | `packages/shared/src/enrolmentWaiverGate.ts` |
| Israeli holidays: what is shaded and what has no classes | `packages/shared/src/lib/holidays.ts` |
| Age on a date, who is under 18, class age bands | `packages/shared/src/age.ts` (the database's `is_minor` uses the same 18 years) |
| Studio time zone, the studio's date, month and hour at an instant, and when a studio date starts | `packages/shared/src/studioTime.ts` |
| The languages (English, Hebrew): each one's name, text direction, locale, fallback, plural forms and whether it is live; and which language a code or locale is | `packages/shared/src/i18n/languages.ts` (adding one: `docs/architecture/ADDING-A-LANGUAGE.md`; `two-languages-guard.test.ts` stops new code assuming two) |
| The default currency, and which currency a price is in (its own, else the studio's, else the default) | `packages/shared/src/currency.ts` |
| Photo shop cart total | `private.photo_cart_digital` in the database; `photoCartTotal` in `packages/shared/src/photoShop.ts` shows it in the cart, checked on the same carts |

## Done

**Prices and amounts (first step).**

- A class's first payment was worked out in seven places. Two emails (the
  enrolment payment link and the unpaid reminder) and Record a payment left out
  term pricing, so for a term-priced class they showed the old class price.
  All now use `enrolmentFirstPayment`.
- Owed to you showed a failed monthly payment as the class price, ignoring the
  student's own monthly amount and term payments. It now uses `pickMonthAmount`.
- **A client's own price a month** (owner, 17 Dec 2026) is stored once, on
  `engagements.own_monthly_minor`. `classCharge.ts` reads it for the first
  payment, each month and the up-front price (`withOwnMonthlyPrice`, rounded
  down); its SQL twin is `private.set_engagement_own_price`. The student page's
  old "Still to pay" box now adds up the same items as Owed to you instead of
  the raw class price, and a missed monthly payment's reminder asks for that
  month, not the first payment.
- **Months paid in parts** are worked out once, in the database view
  `enrolment_month_balances` (each payment's `paid_for_period` and
  `period_due_minor`). Owed to you, Record a payment and the monthly plan read it.
- Eight money formatters became one. Amounts with agorot now always show two
  decimals (₪350.50, not ₪350.5).
- About 45 hand-written ×100 and ÷100 conversions, in the app, the emails and
  the payment provider adapters, now use `money.ts`.

**What is owed (second step).**

- Owed to you, a client's Owes box, the clients list and Home worked out what
  is owed in the browser, with their own copy of the charge rules. They now all
  read one answer from the `owed` Edge Function, which uses the same loaders as
  checkout and monthly billing. So a term-priced class waiting for payment now
  shows its term payment, and a failed month includes a one-off month amount.

**Shapes and lists the app and the server share (third step).**

- Checkout's request and answer were written twice, in the app and in the Edge
  Functions, with a "keep in sync" note. They now live in `checkout.ts`.
- The ways a studio is paid outside its card provider were listed in eight
  places (Record a payment, imported receipts, invoicing, the pay-direct
  settings and pages). The rule for which pay-direct ways a client sees was
  written twice, slightly differently. All now use `paymentMethods.ts`.
- Payment request statuses were listed twice; now in `jobPayments.ts`.
- A guard fails when a type or list is declared in both `apps/web` and
  `supabase/functions`. The ones still written twice are listed in the guard
  and the list may only shrink.

**Discount totals (fourth step).**

- An enrolment's discount totals (`discount_minor`, `first_discount_minor`) and
  a payment request's (`discount_minor`) were stored beside the lines they add
  up. They are now generated columns worked out from `discount_lines`, so they
  can never disagree, and nobody can write them. Production had no row where
  they disagreed, so no amount changes.

**Photo shop cart total (fifth step).**

- The price of a photo shop cart is worked out by the database when the order
  is made, and by the client cart before. The database rule is now one function,
  `private.photo_cart_digital`, and both are run on the same carts
  (`supabase/tests/photo-shop/carts.json`), so they cannot drift apart.
- The studio shop cart total was added up in two pages; now `shopCartTotalMinor`.

**The month due (sixth step).**

- Which month a monthly schedule is collecting is `dueMonth(next_billing_date)`
  (`packages/shared/src/classCharge.ts`): the date moves on only once the month
  is paid. The card link, a recorded monthly fee, Owed to you and the
  failed-payment reminder all use it (Owed to you used the last attempt's date).
- The failed-payment reminder showed the first payment; it now shows that
  month's amount (`resolveDueMonthAmount`), the same as the charge.
- Still to align: the monthly charge run names its month from today's date
  (`currentPeriodYmJerusalem`). They agree while a charge runs in its billing date's month.

**Photo shop prices per shoot (owner's choice, 17 Dec 2026).**

- Each shoot's prices (`job_photo_shops`, for example `price_per_photo_minor`)
  start from the studio's defaults and then belong to that shoot. Changing the
  defaults does not change a shoot already set up. They are a record (rule 4),
  not a copy.

**Provider lists and limits (seventh step).**

- Which payment and invoicing providers work together, and which can take card
  links or project payment links, were written in the app and again on the
  server. They now live in `packages/shared/src/providerPairing.ts`.
- The payment screenshot size limit and image types, and how many imported
  receipts go in one request, were also written twice; each now has one home.

**VAT (eighth step).**

- The VAT rate and the split of a paid amount into before-VAT and VAT now live
  in `packages/shared/src/vat.ts`. The demo had its own 18% in three places; it
  now uses the same rule, and stores payments as the real app does (no split
  on the payment; the split comes from the document issued).

**Payment request totals (ninth step).**

- Which payment requests are still to pay (pending or sent) was written out in
  about twenty places, and what is outstanding, paid and requested was added up
  in eight. The request state rules move from the server to
  `packages/shared/src/jobPaymentRequestState.ts`, with `outstandingMinor`,
  `paidMinor` and `requestedMinor`, and every screen, function and the demo
  use them.

**Tax document kinds (tenth step).**

- The kinds of tax document (receipt, tax invoice-receipt, credit note) were
  listed on the server and again in the shared schemas. They now live in
  `packages/shared/src/documentKind.ts` with each provider's document codes,
  and the schema is built from that list.
- A new guard check fails when the server declares its own copy of anything
  `packages/shared` already has. Eight older copies are listed to remove next
  (the holiday calendar, the email language type, time formatting, HTML escaping).

**Server copies of shared code (eleventh step).**

- The server's own `EmailLanguage` type (twice) and `escapeHtml` now come from
  `packages/shared`. The class reminders' time format is its own rule ("4:30"
  for afternoon classes), so it is now named `formatClassTime`.
- Still copied: the holiday calendar (`supabase/functions/_shared/holidays.ts`).
  The shared one imports `@hebcal/core` by its bare name, which most functions
  cannot resolve, so moving it needs the bundle to point that import at the
  npm package first.

**Language to locale (twelfth step).**

- `language === 'he' ? 'he-IL' : 'en-GB'` was written out about 60 times in the
  app, the server and the email templates. They all use `localeFor` now. One
  server email wrote English times in the American style (`en-US`); it now
  matches the rest.

**Formatters and locales (thirteenth step).**

- `apps/web/src/utils/formatters.ts` (a second date, phone and number
  formatter) and the two locale helpers (`lib/language-helper.ts`,
  `lib/locale-helper.ts`) were no longer used, apart from a tenant `locale`
  worked out from the studio's default language. Three project screens used it
  for prices, so they showed the studio's language rather than the reader's.
  They now use `localeFor` like every other screen, and the unused files are
  deleted.

**Shared constants (fourteenth step).**

- The app and the server each declared the client portal address, the SmugMug
  callback address, the photo shop bucket, the lead channels, the feedback
  kinds, the self-serve sign-up marker and the enrolment statuses that block a
  second enrolment. Each now has one home in `packages/shared`, and the
  enrolment status list feeds the engagement schema too.
- The portal address was also typed out in about 15 links and emails. They all
  use `CLIENT_PORTAL_PATH` or `photoOrderPaymentPath` now, and a guard keeps
  those addresses and the shared bucket names in their homes (the route tables
  list every page and are left as they are).

**Shared shapes and the waiver check (fifteenth step).**

- The last ten shapes declared in both the app and the server (assistant
  replies, class trials, busy calendar time, SmugMug galleries and gallery
  checks, the step after signing a job contract) now have one home each. The
  guard's "still to move" list is empty, so nothing may be declared in both
  again.
- Whether checkout shows the waiver to sign was decided twice: once in the app
  and once in the server ("mirrors" the app). Both now gather their rows and
  ask `resolveEnrolmentWaiverGateFromRows`. New tests pin the app's answers for
  each case, and pass on the old and new code.

**Holiday calendar (sixteenth step).**

- The server's copy of the holiday calendar (`_shared/holidays.ts`) is deleted.
  Booking slots, class reminders, trials and term prices now use
  `packages/shared/src/lib/holidays.ts` through the bundle, which
  `scripts/copy-email-bundle.mjs` points at the npm `@hebcal/core` pinned in
  `supabase/functions/import_map.json`. The guard's list of server copies is
  empty, so a new copy fails the test.

**Ages (seventeenth step).**

- Age was worked out in five places and "under 18" in about eight, two ways:
  by calendar (like the database's `is_minor`) and by `18 × 365.25` days, which
  can disagree on the days around an 18th birthday. The class age band check
  was also written in the app, the server and the demo.
- They all use `packages/shared/src/age.ts` now: `ageAt`, `isMinor`,
  `isAdultAge`, `fitsAgeBand`, `personAgeAtSeasonStart` and
  `ageRangeToDobBounds`, counted by calendar like the database. Tests pin the
  birthday edges (including 29 February), and a guard keeps age sums in this
  home.

**Studio time (eighteenth step).**

- `'Asia/Jerusalem'` was typed about 50 times, under six names
  (`FORM_TIME_ZONE`, `ISRAEL_TIME_ZONE`, `TIMEZONE`, `BUSY_DAY_TIME_ZONE`,
  `RELEASE_TIME_ZONE`, `JERUSALEM_TZ`), and "today's date in Israel" was
  written about 15 times (`todayIn`, `todayInJerusalem` three times,
  `israelToday` twice, `israelDate` twice, `jerusalemDate` twice,
  `studioToday` twice, `isoDateInJerusalem` twice, and inline).
- All use `STUDIO_TIME_ZONE`, `studioDate`, `studioMonth` and
  `studioDateAndHour` in `packages/shared/src/studioTime.ts` now, and a guard
  keeps the zone and the date sums there.
- Nine places (class cards, the home page and two payment emails) picked
  their own `'en-IL'` locale, which the locale guard did not catch. They use `localeFor`
  like the rest, and the guard now catches any `en-XX`.
- December 2026 audit: four places still cut a payment's UTC timestamp to a
  date (Green Invoice receipt payment date, Payments log filter, accountant
  export, `get_finance_summary`). A payment just after midnight Israel time
  landed on the day before. They use `studioDate` and `studioDayStart` (and
  `AT TIME ZONE 'Asia/Jerusalem'` in SQL) now, and a second guard bans
  `new Date().toISOString().slice(0, 10)`, `paidAt.slice(0, 10)` and
  `T00:00:00` day boundaries without a zone.

**Languages (nineteenth step).**

- The type `'he' | 'en'` was written about 150 times, under 25 names
  (`EmailLanguage`, `AppLanguage`, `LegalLang`, `Lang` five times,
  `CsvLanguage`, `LeadFormLang`, the six email shell languages and more).
- "Which language is this code or locale" was written about 100 times, in
  three ways (`startsWith('he')`, `=== 'he' ? 'he' : 'en'`, and
  `=== 'he' || === 'en'`), plus `languageFromLocale`, `parseEmailLanguage`,
  `readerLanguage` and `isValidEmailLanguage`.
- All use `Language`, `isLanguage`, `parseLanguage`, `languageOf` and
  `otherLanguage` in `packages/shared/src/i18n/languages.ts` now, including
  the generated email shells, and a guard keeps the type and the rule there.
- `languageOf` reads the first two letters, so a locale such as `he-IL` now
  counts as Hebrew everywhere. Before, a few places compared the whole value
  and would have treated it as English.

**Currency (twentieth step).**

- The fallback `?? 'ILS'` (or `|| 'ILS'`, `.default('ILS')`) was written
  about 90 times, often with its own `.toUpperCase()`.
- All use `DEFAULT_CURRENCY` and `currencyOf` in
  `packages/shared/src/currency.ts` now: `currencyOf(offering.currency,
  tenant.currency)` takes the first code given, in capitals, else the
  default. A guard keeps the fallback there.
- An empty currency now falls through to the next one instead of being used.
- Left as they are: what a payment provider itself only accepts (Tranzila,
  Grow, YPay, Invoice4U, Takbull's platform fees), the shekel spotted in an
  imported file, Israel's currency when a studio sets up, and demo data rows.
  The CRM contacts contract's own default (`USD`) is now
  `CONTACTS_RESPONSE_DEFAULT_CURRENCY`, so it no longer shares the name.

## Next

To choose: the next area of the app to check for values written twice.
