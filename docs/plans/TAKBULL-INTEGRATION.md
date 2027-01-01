# Takbull integration plan

Status: being built. PR 1 (client, keys, Test connection) merged as #352; PR 2 (card payments + takbull-ipn) in progress. Owner direction (2026-11-04): Takbull may become the default for new
studios. Source for every Takbull fact below: the official API docs,
https://api.takbull.co.il/ApiDocs (read 2026-11-04). Anything the docs don't state is listed under
"Open questions" and is not designed around.

## What Takbull gives us (confirmed in the docs)

| Need | Takbull | Endpoint |
|---|---|---|
| Card payment on a hosted page or iframe | Yes; card, Bit (21), Apple Pay (32), Google Pay (33) | `GetTakbullPaymentPageRedirectUrl` → `/PaymentGateway?orderUniqId=` |
| Paid notice to our server | Yes (IPN, a GET with query string), **not signed** | IPN → re-check with `ValidateNotification` |
| Payment details (amount, token, document) | Yes | `GetTransaction`, `GetOrder` |
| Saved card, charged later with no client | Yes | token on the transaction; `ChargeToken` |
| Own recurring (standing order) | Yes (DealType 4), plus `CancelSubscription` | not used, see Monthly |
| Instalments | Yes (DealType 2, NumberOfPayments) | |
| Refunds, full and partial, with credit document | Yes (RefundType 1–4) | `Refund` |
| Document with the charge | Yes (`CreateDocument`, `DocumentType` 400/320…) | |
| Standalone document for money taken outside Takbull | Yes (cash, cheque, wire, custom e.g. Bit) | `DocumentApi/Create` |
| Exempt dealer (עוסק פטור) | Yes (BusinessType 3 sets VAT handling) | |
| Open a studio's account from our platform | Yes (affiliate: child merchant, clearing by UPay) | `Account/CreateAccount` |
| Per-studio document settings | Yes (default type, sender name, email text, theme, numbering) | `Account/UpdateDocumentSettings` |
| Sandbox | Test keys from Takbull support (test charges up to 5 ILS) | no separate test host named; docs at `api.takbull.co.il/ApiDocs` |

Owner confirmed: **a business that isn't registered can't take card payments through Takbull.**

## How it fits our code (no copying another provider)

What already exists and Takbull plugs into:

- **Provider registry and factory:** `_shared/payments/registry.ts`, `_shared/payments/index.ts`, `PaymentProvider` in `_shared/payments/types.ts`.
- **Pending payment row before the hosted page:** the payment exists before the client pays, and the notice settles it. This covers job requests (`markJobPaymentRequestPaid`) and enrolments (`finalisePayment`).
- **Monthly billing:**
  - schedules, month amounts, one-off amounts and dunning: `run-monthly-billing`, `_shared/payments/renewal-billing.ts`;
  - saved cards: `payment_method_tokens`;
  - card link for students who have no card yet: `_shared/payments/card-link.ts`.
- **Refunds:** `process-refund` → `refund-provider.ts` → `refundCharge`; amounts from `planRefund`.
- **Documents:**
  - routing: `enqueue-document.ts` `documentRouteFor`;
  - documents that come with a charge: `bundled-document.ts`;
  - what was issued: `document-kind.ts`;
  - our own client email: `send-payment-document-client-email.ts`.
- **Pairing and choices:** `provider-pairing.ts` (web + edge copies), `provision-studio.ts` lists, `PaymentProviderChoice`, `providerLimits.ts`.

### Decisions (proposed; owner to confirm where marked)

1. **Slug `takbull`**, the same slug for payments and invoicing. A studio on Takbull has one company for both.
2. **The payment notice gets its own function, `takbull-ipn`.** `handle-payment-event` is POST-only and recognises providers by the body; Takbull's notice is a GET with query parameters.
   - The function accepts GET and POST and runs without a JWT.
   - It **never trusts the notice**. It looks up the pending payment by `order_reference` (our payment id) and the `uniqId` we stored, calls `ValidateNotification`, then `GetTransaction`. It checks the amount and the order, then settles.
   - It's idempotent, so a replay settles nothing twice.
   - The redirect back to our site only shows a result page.
3. **Monthly fees use our own billing**, with `ChargeToken` for each month. Takbull's own standing order (DealType 4) is not used. Month amounts, one-off months, pausing, dunning and "pay at the studio until a card is saved" all live in our schedules, and two schedulers would charge twice.
   - `takbull` joins `RENEWAL_TOKEN_PROVIDERS` and `CARD_LINK_PROVIDERS`.
   - The monthly-class guard (`guard_offering_recurring_needs_grow`) only blocks ypay and invoice4u, so Takbull studios can make monthly classes without a DB change.
4. **Documents for card payments come with the charge** (`CreateDocument: true`). `documentRouteFor` treats a Takbull charge as `skip_issued_with_charge`.
   - The notice handler stores the invoice id and number with `persistPaymentDocumentFields`, plus the issued document kind.
   - **Payments recorded by hand** (cash, transfer, Bit) and manual refunds go through the queue to a Takbull invoicing adapter that calls `DocumentApi/Create`: `cashes`, `wireTransfers`, `customPayments` (Bit), and `isNegativeDocument` for refunds.
   - So Takbull is **not** bundled-only: Bit / PayBox stays visible for recorded payments, and the no-document notes don't apply.
5. **Which document**, receipt 400 or tax invoice-receipt 320: an explicit studio setting, prefilled from business status and never switched by it. This is the same rule as #340 (Green Invoice). We send it on every request, and also push it as `DefaultDocumentType` through `UpdateDocumentSettings`. **Owner decided:** a Takbull-only column, `tenants.takbull_document_type` (PR 2), like YPay's and Green Invoice's.
6. **Who emails the document (owner decided):** Takbull emails the official document. OpalSwift sends its own confirmation, without a second copy of the document. Our document email only goes out for payments recorded by hand, which Takbull doesn't know about.
7. **Studio keys** (`API_Key`, `API_Secret`) are stored encrypted, like the other providers:
   - saved through a `save_tenant_takbull_credentials` SECURITY DEFINER RPC (listed in `supabase/security/definer-execute.json`);
   - checked by a `verify-takbull-credentials` function, using a read-only call: `GetDocumentSettings`.
8. **Opening a studio's account from our signup** (`CreateAccount`) is a separate, later step (PR 7). Confirmed in the docs (read 2026-11-10):
   - It is authenticated with **OpalSwift's own** `API_Key` / `API_Secret`, the same kind of keys as any merchant: "The parent merchant is always resolved from the API key — never from the request body." There is no separate partner key. Whether an account may open child accounts is set by Takbull on that account (the affiliate agreement); the docs don't say whether the sandbox account has it, so the first dev test shows it.
   - `PackageUniqId` is optional: without it the child gets the free package. `SubscriptionPayer` is `Parent` or `Child` (default `Child`).
   - Required: `Email` (the child's Takbull login, unique), `Password`, `MerchantDetails` with `BusinessType`. Name, business number and bank details are required when the package includes UPay clearing.
   - With `SubscriptionPayer: "Parent"` or the free package, the answer carries the child's `MerchantId`, `ApiKey` and `ApiSecret` at once. In the child-pays flow it returns a payment page (`PaymentRedirectUrl`, `ErrorCode` 600113) and the keys arrive later at `IpnUrl`.
   - OpalSwift's keys are the ones saved in Platform → Billing (`platform_billing_settings`, encrypted), never in `tenants`.
   - The child's keys are stored encrypted with the existing `save`-style RPC path; they are never shown or logged.
   - The owner's ID number and bank details pass straight through to Takbull and are **never stored** by us. This goes on the lawyer list.
   - **Who pays (owner decided):** OpalSwift pays on the parent side, and each studio pays only its own per-transaction fees on its own merchant account. So `SubscriptionPayer: "Parent"`; the package id is configuration (empty = free package), not hardcoded. Takbull's platform price is not confirmed yet.
   - Confirmed in the docs: the UPay clearing account is opened in the studio's own name (its business number, the owner's ID, its own bank account), so the studio is always the merchant.

## The PRs (each hidden from studios until the last)

1. **Client and keys.**
   - What: Takbull HTTP client (headers, errors, timeouts); keys RPC, Settings form and "Test connection"; a `TAKBULL_MOCK` provider for tests and dev (never set in prod).
   - Tests: fakes only.
2. **Card payments.**
   - What: `createCharge` with a pending payment row. Our payment id is `order_reference`; we pass the IPN URL with the tenant, return URLs, products for the document line, and the document type.
   - What: the `takbull-ipn` function (validate → transaction → amount check → settle → document fields → save the card token when asked); first payments for enrolments and bookings.
   - Tests: replay, amount mismatch, unverified notice, late redirect.
3. **Monthly fees.**
   - What: `chargeWithToken` → `ChargeToken`, decided by its own answer, with dunning on failure; `takbull` in the renewal, card-link and monthly-fee lists.
   - How (built):
     - Paid only when the answer has `internalCode` 0 **and** `orderStatus` 3 ("Completed" in the order table under GetOrder). The ChargeToken section doesn't map its statuses, so this one mapping must be confirmed by a sandbox charge before launch (open question 12). The payment settles at once and the plan moves past exactly that month.
     - Refused (`internalCode` not 0, or Takbull rejects the request): the payment fails and the monthly run applies dunning.
     - Anything else, or no answer (timeout, network): fail closed. The payment stays pending, is never marked paid, and that attempt is never sent again (`takbull_orders.charge_key`, unique, one key per attempt).
     - A notice may still come for it (we pass `IPNAddress`). `takbull-ipn` then asks `GetOrder` for the notice's `uniqId`; the order must name our payment as `order_reference` before the usual checks (`ValidateNotification`, `GetTransaction`, amount) settle it. A declined notice counts one dunning attempt, once.
     - ChargeToken gives Takbull's `orderId`, not a transaction number, so the payment keeps `takbull_order_<orderId>` and a refund of it is done in Takbull (unless a notice later settled it with the transaction number).
     - Card link: sending it again reuses the page still waiting to be paid, so one month can't be paid twice.
4. **Refunds.**
   - What: `refundCharge` → `Refund`, full (type 2) or partial (type 4) with document. It needs Takbull's `transactionInternalNumber`, stored as `provider_payment_ref` once the notice settles; `refundDocumentNoteKey` covers Takbull too.
   - How (built):
     - The whole payment, with nothing refunded before, is type 2 with no amount. Anything else, including what is left after a partial refund, is type 4 with `RefundAmount`. Docs: types 1–4, and "Required for partial refund".
     - Takbull's refusal (`internalCode` not 0) reaches the admin and nothing is recorded. A payment with no transaction number is refunded in Takbull and recorded here.
     - A refund made through Takbull queues no document of ours, since Takbull issues it ("with document"). A refund recorded by hand is still queued (the Takbull invoicing adapter is PR 5).
     - The docs don't say which document type types 2 / 4 issue, or when `documentId` is set; neither is relied on.
5. **Documents for recorded payments.**
   - What: the Takbull invoicing adapter (`DocumentApi/Create`); the 400/320 setting; pairing (`takbull` invoicing with `takbull` or offline payments); issued-document-kind mapping; the accountant export.
   - How (built):
     - `TakbullInvoicingProvider` (`invoicing/providers/takbull.ts`) documents cash (`cashes`), bank transfer (`wireTransfers`) and Bit (`customPayments`, `creationDate` required) recorded by hand. The type is the studio's setting (400 / 320). `sendToCustomer: false`, because OpalSwift emails the client for money recorded by hand (decision 6).
     - Refunds recorded by hand: `isNegativeDocument`, 401 for a receipt studio and 330 for a tax invoice-receipt studio (lawyer list row 23, `[[ACCOUNTANT: confirm]]`).
     - Card money is never documented here: a Takbull card payment's document comes with the charge (`documentRouteFor`: `skip_issued_with_charge`). A refund of a Takbull card payment recorded by hand is `not_issued`, to be done in Takbull.
     - Takbull returns the document number and id but no link (none in the docs), so the client email has no link.
     - Pairing: `takbull` invoicing pairs with `takbull` or `offline` payments (web + edge).
     - The accountant export uses the issued document kind; "Takbull" / "תקבול" added to the provider names.
     - `documentDate` is not sent (its format isn't documented), so Takbull dates the document itself.
6. **Online Bit, instalments and project payment links.**
   - What: `PaymentMethodType: 21` with the `IsMobile` deep link in the checkout shells; `DealType: 2` for instalments; `takbull` in `JOB_ONLINE_PAYMENT_PROVIDERS`.
   - How (built):
     - **The Takbull checkout page:** the enrolment checkout shows Takbull's payment page in the hosted-page shell, and waits for the notice like Grow. Until now there was no Takbull shell.
     - **Bit, on a phone only:** "Pay with Bit" makes a Bit order (`PaymentMethodType: 21`, `IsMobile: true`) and opens the link Takbull returns, which opens the Bit app. The docs only describe Bit on a phone (open question 10), so it isn't offered on a computer.
       - Where: the enrolment checkout and the project pay page (`/pay/:token`).
       - Bit is one payment: no instalments with Bit.
     - **Instalments:** unchanged from PR 2. `DealType: 2` with `MaxNumberOfPayments` and `NumberOfPayments: 1`. The docs don't say what `MaxNumberOfPayments` does (open question 10); at worst the client pays in one go.
     - **Project payment links:** `takbull` in `JOB_ONLINE_PAYMENT_PROVIDERS` (web + edge). `takbull-ipn` already settles the request (PR 2).
7. **Open the studio's Takbull account from signup** (after the owner's agreement and legal review).
   - What: `CreateAccount`, prefilled from the studio profile (name, business number, business status → BusinessType, address, phone, email, MCC from the field); the account notice; `UpdateDocumentSettings`.
8. **Make it the default.**
   - New registered studios get `takbull` / `takbull`.
   - Studios **not registered** get pay at the studio and no documents. The wizard needs business status, prefilled exempt dealer and editable, because Takbull requires a registered business.
   - Takbull first in the provider choice, with its confirmed "can't do" lines (none known yet).
   - Docs: `PAYMENTS-AUDIT.md`, the guides, the lawyer list (Takbull as a sub-processor; onboarding data).
   - Existing studios keep their provider; nothing is removed.
   - Owner rules (7 Dec 2026): a live studio makes its own payment switch (nothing moves it); a new studio sees Takbull pre-selected in the setup wizard and must keep it or pick another; HQ (the studio that runs OpalSwift) goes first, through a reviewed prod-task after release, then Creative Ballet.
   - How (built, draft):
     - **Launch switch:** `platform_billing_settings.takbull_launched`, off. Read by `is_takbull_launched()` (anon + authenticated, returns only true / false). Turned on only by a reviewed prod-task once OpalSwift's own Takbull account is live. While it is off, nothing changes: the wizard still shows Takbull as "Coming soon".
     - **Wizard:** once launched, Takbull is listed first and chosen, with Takbull documents, and the step says "We've chosen Takbull for you. Keep it, or pick another way." The owner can pick YPay or pay at the studio. With monthly fees, a note says OpalSwift can't charge them through Takbull yet (#360); it never blocks.
     - **Server:** `provision_studio` accepts `takbull` for payments and documents only while the switch is on. It changes no existing studio.
     - **Settings → Payments:** a studio whose payments or documents are Takbull sees the Takbull keys form on every site, without "(testing)". Settings still never offers Takbull to an existing studio as a new choice.
     - Not built: the business-status question in the wizard (a studio that isn't registered can't take cards through Takbull; owner-confirmed, support email 2026-11-08). For now the studio owner picks pay at the studio.

9. **On the live website, for paying studios** (owner, 29 Dec 2026: "takbul needs to be on"; "not for trials"; five drawings approved). This replaces the wizard and launch switch of PR 8.
   - **One switch, in code:** `CARD_ONBOARDING_LIVE` (web) and `card_onboarding_live()` (database), kept equal by a test. `is_takbull_launched()` gives the same answer; `platform_billing_settings.takbull_launched` is no longer read.
   - **Who may open an account:** `card_account_open_for(studio)`: on a paid plan, or ticked "Card account without a paid plan" in Platform → Features while its free time lasts. `takbull-open-account` asks it before anything is sent; the studio's screens ask the same through `my_card_account_open()`.
   - **Costs:** OpalSwift pays to open the account and its monthly cost (`cardAccountCosts.ts`, HQ's screens only, left out of Ask OpalSwift's index). The studio pays UPay 1.4% plus VAT of each card payment (`CARD_FEE_PERCENT`).
   - **The package id** is typed in Platform → Billing. Without it nothing is opened, because Takbull would open a free account that takes no cards.
   - **Takbull's half-way answers:** 600111 (UPay's part failed) keeps the keys, receipts work and OpalSwift is emailed. 600125 (paid, not finished) is sent once more; if that doesn't finish it, OpalSwift asks Takbull's support.
   - **Never paid for twice:** Takbull charges OpalSwift's card when it opens an account, so `begin_takbull_account(studio)` lets one request through at a time. Only the codes Takbull's docs give for "no" let the studio correct its details and try again. After anything else (no answer in time, HTTP 5xx, 600125, 600126, an unexplained code, no keys, keys not saved) nothing more is sent for 3 days: the studio is asked to wait, and OpalSwift is emailed at once and daily. A database read that fails opens nothing.
   - **A studio that saved its own Takbull keys** is never opened a second account, and neither is one whose plan payment was declined at every try.
   - **When a studio stops paying:** card payments stay on for the 28 days its client pages still take bookings (owner, 31 Dec 2026: one gentle pause for every studio), and OpalSwift pays for the account until then. After that the daily run (`settle_card_accounts`) switches card payments through that account off and emails OpalSwift to stop paying for it, again each day until the email went. The account stays the studio's, and payments through another provider aren't touched. A new plan emails OpalSwift to start again.
   - **"Connect payments"** in the setup guide, and the "What's left" email, tick from one rule, `private.card_provider_connected(studio)`: the keys of the studio's own provider are saved, wherever that provider keeps them.
   - **Connected receipts software stays** (owner, 30 Dec 2026): once a studio's YPay or Takbull keys are saved, it can switch receipts off and on, but not to other software (`guard_invoicing_software`). Before that it can still pick another. OpalSwift can change it, and opening a card account moves the receipts to that account, as its screen says.
   - **Only Takbull can confirm these lines, so check them before release** (owner, 30 Dec 2026: "only ever write correct checked things"): a studio that leaves keeps the account and its receipts; it can pay Takbull itself, or close the account; OpalSwift can stop paying for one account. They are `card_payments.before.leaving_text`, `plan_end.*` and `stopped.text`.
   - **Sign-up** asks "Already using invoicing software?" (No, YPay, Takbull, something else). Every new studio starts with cash, cheque, Bit and bank transfer; a studio with its own Takbull connects it in Settings and turns cards on itself.
   - **A business number makes Takbull the starting choice** (owner, 30 Dec 2026): typed at sign-up it ticks card payments, typed later in Settings › Legal it does the same in the database (`private.default_takbull_for_business_number`). It only sets the wish (`card_payments_state = 'wanted'`): no account is opened, and a trial still waits for a paid plan. YPay, its own Takbull, other software, an untick and "Not now" all win. Studios that already had a number are left as they are.
   - Before merging: rename the migration `card_accounts_paying_studios` so its date is later than the newest one in main. `supabase db push` refuses a migration dated before one already applied.

## What changes elsewhere

- **Pairing** (web + edge must agree): add `takbull` everywhere a provider list lives:
  - `PAIRABLE_INVOICING_PROVIDERS`;
  - the switch-until-first-payment lists;
  - `monthlyFeesSupported`;
  - `STUDIO_PAYMENT_PROVIDERS` / `STUDIO_INVOICING_PROVIDERS`;
  - the registry slug enums.
- **Bit:** card-side Bit becomes possible online. Recorded Bit stays as it is.
- **Demo seed and fixtures:** a Takbull studio.
- **Lawyer list:** Takbull as a data sub-processor (privacy policy, DPA), and the onboarding pass-through of ID and bank data. `[[LAWYER: confirm]]`

## OpalSwift's own billing of studios (owner decision; plan 2026-11-10; B1 #407 and B2 #411 merged, B3 built; all dev only)

OpalSwift bills studios for their plan (trial, then paid) as a **Takbull merchant**, with its own Takbull account. There is no Grow account for OpalSwift. This replaces the Grow parts of `docs/plans/opalswift-billing-plan.md` (its prices, costs and market sections still stand).

Owner decisions that apply: trial 1 month; founders free until the end of 2026; plans Project and Studio, no add-ons; prices not confirmed (nothing below hardcodes a price).

### How it works

- **OpalSwift's keys:** saved encrypted in the database (`platform_billing_settings`, the same way a studio's keys are), entered or replaced by the platform owner in Platform → Billing, decrypted only by the service role. On dev they are the Takbull sandbox keys, copied inside the database from the studio where the owner saved them. On prod nothing is saved until the owner launches billing, and charging has its own switch (off), so nothing can charge on prod by accident. Not an edge secret, so it has only one copy.
- **Card:** the studio adds a card on a Takbull payment page of OpalSwift's account (`DealType` 6, token). The docs describe no card save without a charge, so the card is saved with the **first charge** (the first month, at trial end), not at sign-up. The token comes back on the redirect and in the IPN (`CardExternalToken`, last 4 digits, expiry). Not confirmed: a ₪0 card check.
- **Monthly charge:** a daily job charges each due studio's token with `ChargeToken`. Success is `internalCode` 0 **in the ChargeToken answer itself**, with an order status that isn't failed, cancelled, removed or abandoned, so it does not wait for a payment notice (the docs don't say ChargeToken sends one). ChargeToken answers with Takbull's `orderId`, not a transaction number, so there is nothing to pass to `GetTransaction`; the `orderId` is stored on the payment. A month with a successful charge is never charged again (unique index), and a charge that got no answer (timeout, network) stays pending and blocks that month until someone checks it, rather than risk a second charge.
- **Failed charge:** retry on days 3 and 7 after the due date, email the studio's admins each time (from OpalSwift, replies to support), and a closable banner on the admin dashboard. The studio keeps working (never block the flow). After the last retry: banner only, until the studio adds a new card (owner decision 1).
- **Switch and testing:** the daily job (`run-platform-billing`, 04:41 UTC) charges nothing unless the platform owner turned monthly charging on in Platform → Billing. On the dev website each studio row with a card has "Charge now (testing)", which charges that studio's next month at once (date and retries skipped, the founder and free-until rules kept).
- **Receipt:** `CreateDocument` on the charge, issued by OpalSwift's account to the studio's business (name and business number from its legal profile).
- **Founders:** no charge before 2027-01-01 for a studio marked founder.
- **Data (platform-only, no studio access):** `studio_subscriptions` (one per studio: plan, status, trial end, next charge, token reference, failed attempts) and `platform_payments` (one per charge, unique per studio and month). The token is stored encrypted like the studio keys.

### Steps (each a PR, dev only and hidden until the owner launches)

| Step | What | Test on dev with the sandbox keys |
|---|---|---|
| B1 | OpalSwift's keys (encrypted in the database), the billing tables, Platform → Billing (dev website only): keys, Test connection, each studio's billing details | Keys check (`GetDocumentSettings` with the platform keys) |
| B2 | "Add a card" page for a studio admin (dev only): Takbull page on OpalSwift's account, first charge of ₪1 on dev, token saved | A ₪1 charge with the test card; the token is saved |
| B3 | The daily job: `ChargeToken` for due studios, retries, emails, banner | Turn monthly charging on, then "Charge now (testing)" for Lens Studio: a ₪1 charge, one receipt, the next charge moves on a month |
| PR 7 (built) | Open the studio's Takbull account (`CreateAccount`, `SubscriptionPayer: "Parent"`), dev only: Settings → Payments → "Open my Takbull account (testing)". Business details prefilled from the legal details (behind "Details we filled in for you"); the owner types the Takbull password, their ID number and the bank account, which go to Takbull only. The package id is set in Platform → Billing (empty = the free package). On success the keys are saved encrypted (`save_opened_takbull_account`) and the studio's payments and invoicing switch to Takbull. Lawyer list row 33 | One child account on the sandbox; its keys saved encrypted; Test connection passes for the new studio. If Takbull refuses, ask Takbull to enable account opening on the sandbox account |

### Owner decisions (2026-11-10)

1. **After the last failed retry:** banner only; the studio keeps working (during beta).
2. **The studio's Takbull login (PR 7):** the owner types the Takbull password on our page; we pass it to Takbull and never store it.
3. **The Takbull login email:** the studio's business email, prefilled and editable.

## Takbull support's answers (email, 2026-11-08)

Takbull support answered most of the open questions by email. These are support's statements, not the API docs, so a feature that depends on one is checked in the sandbox before it is turned on. Prices and the partner offer are not kept in this public repo; the owner has them.

- **Unregistered business:** can't open card processing. An account needs valid business details, owner details and bank details. (Matches the owner's earlier note, and PR 8's plan: pay at the studio and no documents.)
- **Exempt dealer to licensed dealer:** yes, on the same account, as an update to the account details. No new account.
- **Studio accounts (PR 7):** opening a child account needs the studio's details, the owner's details, business details and bank details. The API creates the child account and returns its API keys. The partner's own account needs a regular package.
- **Chargebacks:** usually the business that runs the account carries them, and settles with its client.
- **Logo:** each child account has its own document settings, including branding, and payment pages can be set per account.
- **Allocation numbers (מספר הקצאה):** supported, but not on by default. They're set up through a separate module.
- **Payment notices:** retried if our server doesn't answer. Takbull recommends always confirming with a second check call, which `takbull-ipn` already does (`ValidateNotification`, and `GetOrder` for token charges).
- **Sandbox:** test keys, a test card and a demo login were sent to the owner. Test charges are limited to 5 ILS. They are for testing only and are never kept in this repo.

## Takbull's own integration guide (checked 2026-12-21)

Takbull publishes a guide for building with Claude (https://takbull.co.il/claude/). Every rule in it was checked against the code and the ApiDocs (https://api.takbull.co.il/ApiDocs, read 2026-12-21). What each rule maps to:

| Takbull's rule | How OpalSwift meets it |
|---|---|
| Keys only on the server | Each studio's `API_Key` / `API_Secret` are stored encrypted in the database and used only in Edge Functions (`_shared/payments/takbull/credentials.ts`). OpalSwift's own keys are in `platform_billing_settings`. No key is in the browser, the repo or `.env` files. |
| Amount and currency from our own data | The payment row (amount, currency) is written before the order is sent; the order uses those values (`providers/takbull.ts`). |
| Check HTTP errors, `responseCode` 0 and a `uniqId` | `TakbullClient.getPaymentPageRedirectUrl` throws otherwise; the pending payment is then marked failed. |
| Save `uniqId` before returning the page | `setTakbullOrderRef` runs before the page address is returned. |
| No duplicate payable orders | The same charge asked for again within 15 minutes (Pay pressed twice, back, reload) gets the same unpaid page (`findReusableTakbullOrder`). Bit orders, project payment requests and pay links always get a new order. |
| `DisplayType` "iframe", `PostProcessMethod` "1" | Used for the card page inside the enrolment checkout. Pages opened on their own (project payment requests, pay links, Bit on a phone) keep `redirect` / `0`, so the client is sent back. |
| Accessible window, `allow="payment"`, focus trap, Escape, labelled close, focus returned | `TakbullPaymentShell` (uses the app's `Modal`, a native `<dialog>`). |
| Check `event.origin`, `event.source`, `paymentreplay`, matching `uniqId`; heights as numbers or numeric strings; listeners removed | `readTakbullResult` and `takbullFrameHeight` in `TakbullPaymentShell.tsx`. Nothing from the message is logged. |
| `InternalCode` 0 is only a hint | The window closes and asks our server at once; "paid" shows only when `get-payment-status` says so. Polling stops after 2 minutes with a clear message and a Try again button. |
| Public GET callback, no login, untrusted input | `takbull-ipn` (no JWT, see `config.toml`). It finds our payment by `order_reference`, and refuses a notice naming a different `uniqId`. |
| `ValidateNotification`, then `GetTransaction` with amount, currency and charge type | `processTakbullIpn`. Paid only when `ValidateNotification.internalCode` is 0 and `GetTransaction` has `statusCode` 0, `status` 1, `transactionType` 10 or 60, our amount and our currency. |
| No guessing undocumented statuses; fail closed | ValidateNotification's `orderStatus` / `tranSactionStatus` have no documented values, so they are not read. Only `GetTransaction.status` 2 (declined) or 6 (failed) marks a payment failed. Anything else stays pending. |
| Idempotent, duplicate notices, either arrival order | The settle is a conditional update (`status = 'pending'`), so a repeated or racing notice settles once. The browser never settles anything. |

**Server-only secrets and settings.** None are new. Studio keys: Settings → Payments (encrypted in the database). OpalSwift's keys: Platform → Billing. `TAKBULL_API_BASE` (optional, default `https://api.takbull.co.il`) and `TAKBULL_MOCK` (dev and tests only) are listed in `.env.example`.

**Callback addresses.** These are sent on every order (`IPNAddress`), so nothing is set in Takbull's dashboard: `<SUPABASE_URL>/functions/v1/takbull-ipn` (studio payments) and `<SUPABASE_URL>/functions/v1/platform-billing-ipn` (OpalSwift billing studios).

**Docs facts confirmed on 2026-12-21:**
- `GetTransaction.status`: 1 Approved, 2 Declined, 3 partially refunded, 4 pending, 5 refunded, 6 failed. `statusCode` 0 means a successful transaction. `transactionType`: 10 Charge, 20 Refund, 30 chargeback/cancellation, 60 Token/J2, 70 Suspended.
- `ValidateNotification` returns `orderStatus` and `tranSactionStatus` with no listed values. (Get Order lists `orderStatus` values, but the docs don't say they apply here.)
- Payment page message (`PostProcessMethod` 1): `InternalCode`, `InternalDescription`, `transactionInternalId`, `uniqId`, inside `{ message: "paymentreplay", value }`. The page also posts its height on load.
- No per-order business name or logo, on the page or on documents. Branding belongs to the account. Separate branding needs a separate (child) account.
- Webhooks (SuccessPayment, FailedPayment, PendingOrder, AbandonedOrder, NewInvoice) exist, signed with `X-Takbull-Signature` (HMAC-SHA256). They are not used; the per-order IPN is.

**Before launch: sandbox tests not yet run.** These need the sandbox keys on dev, and nobody may call the integration ready until they pass: success; decline; pending; cancel; closing the window or the browser mid-payment; the same notice twice; a wrong amount; a message from another origin or window; a notice with a different `uniqId`; Takbull not answering (timeout); the window on a phone. Also to confirm in the sandbox: how long an unpaid Takbull page stays payable (we reuse one for up to 15 minutes).

## Open questions (still for Takbull)

2. Can the owner's ID and bank details be entered on a Takbull-hosted page instead of passing through us? (Not answered.)
3. A saved card's expiry and decline behaviour for `ChargeToken`. (Support offered to explain this.)
5. Linking deposit and balance receipts to one invoice. (Support offered to look at the exact case.)
6. The allocation number module: what it costs and how to turn it on.
9. Does `ChargeToken` send a payment notice to `IPNAddress`? Is `DocumentType` honoured on `ChargeToken`, or only the account's `DefaultDocumentType`? (Can also be checked in the sandbox.)
10. Bit on a computer: does Takbull's page show Bit (for example, a QR code)? And on the card page, does `MaxNumberOfPayments` let the client choose up to that many instalments?
11. Fees for Bit, Apple Pay and Google Pay, and whether they differ from card.
12. On `ChargeToken`, is `orderStatus` 3 the answer for a charge that went through, and what do 0 and 2 mean there? Until confirmed in the sandbox, only 3 is treated as paid; anything else stays pending.

The sample keys in the docs' examples look like real keys. Takbull should confirm they aren't live.
