# WhatsApp (Meta WhatsApp Cloud API)

OpalSwift has **one** WhatsApp number that sends automatic messages for every
studio (owner, 23 Dec 2026). Each message names the studio. The founder chat on
the website is a **different** number, used in the WhatsApp Business app.

Why two numbers: a number registered on the Cloud API can't be used in the
WhatsApp app, and using both on one number ("coexistence") is only for Meta
Solution Partners and Tech Providers.
[Phone numbers](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/phone-numbers) ·
[Coexistence](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users)

## Code

| Part | Where |
|---|---|
| Template wording (EN + HE), number format, request bodies | `packages/shared/src/whatsapp.ts` |
| Send a template, check webhook signatures | `supabase/functions/_shared/whatsapp-cloud.ts` |
| Sending from the app (`channel: "whatsapp"`) | `supabase/functions/send-notification` |
| Delivery statuses, STOP replies | `supabase/functions/whatsapp-webhook` |
| Send templates to Meta for approval | `scripts/whatsapp-templates.mjs` |

A message goes only to a client whose `contact_preferences.whatsapp_opted_in`
is true. Meta requires opt-in that names the business.
[Get opt-in](https://developers.facebook.com/documentation/business-messaging/whatsapp/getting-opt-in)

Without `WHATSAPP_ACCESS_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID`, nothing is sent
and the log says "WhatsApp is not set up".

## Set-up (once)

Steps from [Meta's get-started guide](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started).

1. Meta App Dashboard: create an app with the use case "Connect with customers
   through WhatsApp", in OpalSwift's business portfolio.
2. WhatsApp > API Setup: connect or create the WhatsApp Business account, add
   the sending number (it must not be on WhatsApp; it must take a call or SMS
   with a code), and set its display name.
3. Business Settings > System users: create a system user, give it the app and
   the WhatsApp account (full control), and make a token with
   `whatsapp_business_messaging` and `whatsapp_business_management`.
4. Supabase Edge secrets (prod): `WHATSAPP_ACCESS_TOKEN` (the token),
   `WHATSAPP_PHONE_NUMBER_ID` (API Setup), `WHATSAPP_APP_SECRET`
   (App settings > Basic), `WHATSAPP_VERIFY_TOKEN` (a long random string).
5. App > WhatsApp > Configuration: Callback URL
   `https://<project>.supabase.co/functions/v1/whatsapp-webhook`, Verify token
   = `WHATSAPP_VERIFY_TOKEN`, then subscribe to the `messages` field.
6. Templates: `pnpm -C packages/shared build`, then
   `WHATSAPP_ACCESS_TOKEN=… WHATSAPP_BUSINESS_ACCOUNT_ID=… node scripts/whatsapp-templates.mjs --submit`.
   Review can take up to 24 hours.
   [Templates](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview)
7. Billing Hub: add a payment method.
   [Pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)

## Limits and costs (Meta)

- A new business portfolio can message 250 different people a day outside open
  chats. Business verification raises it to 2,000, then it grows automatically.
  The limit is shared by all numbers in the portfolio.
  [Messaging limits](https://developers.facebook.com/documentation/business-messaging/whatsapp/messaging-limits)
- Meta charges per delivered message, by category and the recipient's country.
  From 1 October 2026, utility templates are charged even inside an open chat,
  and each number gets 1,000 free service (reply) messages a month.
  [Pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)
