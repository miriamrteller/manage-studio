> **Draft, not legal advice. Have an Israeli lawyer review before publishing.**
> Hebrew version: [04-opalswift-privacy-policy.he.md](04-opalswift-privacy-policy.he.md).

# OpalSwift Privacy Policy

Last updated: 31 December 2026

This policy covers personal information that **OpalSwift** (a registered business; free beta), Jerusalem, Israel ("**OpalSwift**", "we") handles **for itself**: about studio owners, admins and staff who use the platform, people who sign up or contact us, and visitors to `opalswift.com`.

It does **not** cover information that studios keep about their own clients (parents, students, photography clients). For that, each studio is responsible and has its own privacy policy; OpalSwift only processes it on the studio's behalf under a [data processing agreement](02-dpa.en.md).

Privacy contact: OpalSwift, hello@opalswift.com.

## 1. What we collect and why

| Information | Why |
|---|---|
| Name, email, phone, studio name, role | Creating and managing your account, signing you in, contacting you about the service |
| The `from` tag on the sign-up link you used, if there was one (for example `?from=status`) | Seeing which post or page brought you to sign up. We keep it with your studio and in our own customer list |
| Sign-in data (email one-time codes / magic links, session tokens) | Security and keeping you signed in |
| Billing details (plan, payments, invoices) | Charging fees and keeping accounting records, once fees apply |
| Support messages | Helping you |
| Enquiries through the contact form on `opalswift.com`: your name, email and message | Answering you and following up on your enquiry, because you asked us to contact you. We email each enquiry to ourselves and keep it in our own customer list (OpalSwift's account on the platform) |
| The email you leave in the box beside "Try it free" on `opalswift.com`, or give for the sign-up link: your email, the page and language, how far your sign-up got, and your name once you give it | Setting up your free trial and answering you. We keep it in our own customer list (OpalSwift's account on the platform). If you tick the box for news, we also keep the words you agreed to, the time, your IP address and browser as a record, and email you one reminder, tips and offers until you stop them |
| Technical data (IP address, browser, time of request, error messages) | Running and securing the service, preventing abuse, fixing faults. Kept in hosting-provider logs for a short period |
| Records of actions in your studio account (audit log) | Security and accountability |
| Marketing preference | Product news **only if you opt in**. Service and security messages are sent regardless |

You are not legally required to give us this information, but we cannot open an account without your name and email.

We do **not** use advertising trackers, and we do not sell personal information. We count visits to our website and app with Cloudflare Web Analytics. It shows us which pages are visited and how fast they load, the page a visitor came from, and their country, type of device, browser and operating system. According to Cloudflare, it uses no cookies or browser storage to do this, and does not fingerprint visitors.

## 2. Who we share it with

Only service providers who help us run the platform: Supabase (database and sign-in; EU, Frankfurt), Cloudflare (hosting, email, encrypted backups), Resend (sending email, including contact-form enquiries), GitHub (backup job and code), and if you use them, Twilio (SMS/WhatsApp) and Google (calendar); Anthropic (AI, USA), which receives only what a studio admin sends to an AI helper, such as a question, a receipt photo or a pasted client message; and Sentry (error monitoring, EU region, configured to exclude IP addresses and personal details). A problem report sent to Sentry includes a screenshot only if a studio admin chooses to attach one; the admin can black out details first, or send a snapshot with all text and images hidden. A screenshot may still show personal data visible on that screen. Some are US companies and may access data from outside Israel; we rely on transfers allowed by Israeli regulations (EU adequacy / Convention 108 countries, and the providers' written undertakings). We also disclose information if the law requires it.

## 2a. Google Calendar (only if you connect it)

A studio admin can connect the studio's Google Calendar under **Bookings → Diary**. Connecting is optional, and nothing else in OpalSwift needs it. If you connect it, OpalSwift uses your Google data only to run the calendar sync for your studio:

- **Your Google account's email address**, to show which account is connected.
- **The busy times in your calendar**, so that times you are busy elsewhere are not offered to clients. We ask Google only for busy and free times, not for the details of your events, and we do not store them.
- **Adding and removing events.** When a client's booking takes a time in your diary, paid or not, we add an event to your calendar with the package name, the client's name and the client's email address (added as a guest). Until it is paid, the event's title says "not paid yet". If the booking is cancelled, we remove that event.
- **Sign-in tokens** that Google gives us so the sync keeps working. They are stored encrypted in our database (EU, Frankfurt) and are never shown in the app.

We do not sell your Google data, use it for advertising, or share it with anyone except as needed to run the sync, for security, or if the law requires it. Our staff do not read it, except with your permission, for security, or if the law requires it. We do not use it to train AI models. Our use of information received from Google APIs follows the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including its Limited Use requirements.

You can disconnect at any time under **Bookings → Diary → Disconnect**. We then cancel our access with Google and delete the stored tokens. Events already added stay in your calendar until you delete them. You can also remove OpalSwift's access in your Google account at [myaccount.google.com/permissions](https://myaccount.google.com/permissions).

## 3. How long we keep it

- Account data: while the account is open and up to 24 months after, unless you ask us to delete it sooner and we do not need it for a legal reason.
- Website enquiries and emails left for a free trial: up to 24 months after our last contact with you, unless you ask us to delete them sooner.
- Billing records: as long as tax law requires (7 years).
- Technical logs: per the hosting provider's retention (short-term); our own audit log for 24 months.
- Backups: nightly backups 30 days, monthly backups about 13 months.
- A studio that stops paying: its data and its logins are deleted 48 hours after it closes (90 days after paying stops, or 120 after a declined card); one encrypted copy is kept 13 months after that.

## 4. Your rights

You may ask to see (§13 Privacy Protection Law) and correct or delete (§14) your information, and withdraw marketing consent at any time. Write to hello@opalswift.com. We answer within 21 days. You may also complain to the Privacy Protection Authority.

## 5. Security

See our [Information Security Procedure summary](11-security-procedure.en.md): tenant data isolation in the database, encryption in transit, encrypted secrets, nightly encrypted backups, least-privilege access, and an incident response plan.

## 6. Changes

We will post updates here and email account owners about significant changes.

**Language.** This document is published in English and Hebrew. If the two versions differ, the English version prevails.

---

### Awaiting lawyer review (see [AWAITING-LAWYER-REVIEW](AWAITING-LAWYER-REVIEW.md))
- [[LAWYER: confirm]] OpalSwift is now a registered business (owner, 21 Dec 2026), so "not yet registered" was replaced. The registered business name and number are still to be added once the owner says how they are shown.
- [[LAWYER: confirm]] §1, the contact-form enquiries row (purpose; kept in OpalSwift's own customer list).
- [[LAWYER: confirm]] §1, the row about the email left beside "Try it free" and §3, how long it is kept (items L4 and L9).
- [[LAWYER: confirm]] §1, the sign-up link `from` tag (item L9).
- [[LAWYER: confirm]] §1, the sentence on counting visits with Cloudflare Web Analytics (item L9).
- [[LAWYER: confirm]] §2, Anthropic (AI) added as a provider, including client messages a studio admin pastes to fill in a form (item L7).
- [[LAWYER: confirm]] §2, Resend added as a provider, and the Sentry screenshot sentence (matches the DPA).
- [[LAWYER: confirm]] §2a, Google Calendar: what Google data is used, kept and deleted, and the Limited Use statement.
- [[LAWYER: confirm]] §2a, Google Calendar: events are now added for every booking that takes a time, paid or not (marked "not paid yet" until paid), not only paid ones.
- [[LAWYER: confirm]] §3, a studio that stops paying: deleted 48 hours after it closes, one encrypted copy kept 13 months (owner, 31 Dec 2026; item L9).
- [[LAWYER: confirm]] §3, the retention period for website enquiries (24 months after the last contact; owner decision).

### Sources relied on
- Privacy Protection Law 5741-1981 as amended by Amendment 13: §11 (notice at collection), §§13–14 (access, correction).
- Privacy Protection (Transfer of Data to Databases Abroad) Regulations 5761-2001, regs. 2–3.
- Communications Law §30A (marketing consent).
