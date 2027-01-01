/**
 * Every new feature studios will notice, with the day it went live. Used by the app (gates and
 * "What's new") and by Edge Functions (a feature built from a studio's idea, and the idea flow
 * itself), so it lives here once.
 *
 * "Get new features early" (owner, 16 Dec 2026): a studio with it ON gets each feature on
 * its `liveOn` day. A studio with it OFF (the default) gets it on the 1st of the next month,
 * together with that month's "What's new". Fixes are never listed here: they reach every
 * studio straight away.
 *
 * How to add a feature (see CLAUDE.md, "New features"):
 * 1. Add an entry here with the day it goes live (Israel date, YYYY-MM-DD).
 * 2. Add its words in EN and HE: whats_new.items.<id>.title and .body (short: one line each),
 *    plus .action when `needsAction` is set (what the studio must do).
 * 3. Show the feature only when useIsReleased('<id>') is true, unless `gated` is false.
 * 4. Optional: `tour` names a help guide (features/help/helpTopics) for "Show me".
 * 5. Built from a studio's idea: set `idea` to the idea's id (Platform > Feedback), so the
 *    studio gets "Your idea is now in OpalSwift" on the day the feature reaches it.
 */
export interface Release {
  /** Stable id: i18n key part, so letters, digits and underscores only. */
  id: string;
  /** Israel date the feature went live for early studios (YYYY-MM-DD). */
  liveOn: string;
  /** Help guide id for "Show me" (a guided tour that only points). */
  tour?: string;
  /** The change needs the studio to do something; shown first, in a warning box. */
  needsAction?: boolean;
  /**
   * False when the feature can't wait for the 1st (e.g. the early switch itself, or a change
   * every studio needs at once): it is only listed in "What's new", never held back.
   */
  gated?: boolean;
  /** The studio idea (studio_feedback.id) this feature was built from. */
  idea?: string;
  /**
   * Built, but not yet seen working for real (owner rule 21 Dec 2026: nothing is claimed until
   * it is finished and works). Only OpalSwift's own studio (and the dev website) gets it, so the
   * owner can try it, and "What's new" doesn't mention it. Take the flag off, and set `liveOn`
   * to that day, once it has worked.
   */
  awaitingProof?: boolean;
  /**
   * Only studios whose receipts come from one of these providers (tenants.invoicing_provider)
   * get the feature, and only they see it in "What's new". Leave out for every studio.
   */
  invoicingProviders?: readonly string[];
}

export const RELEASES: readonly Release[] = [
  { id: 'early_features', liveOn: '2026-12-16', gated: false },
  { id: 'owed_to_you', liveOn: '2026-12-16' },
  { id: 'special_price_now', liveOn: '2026-12-16' },
  { id: 'studio_this_week', liveOn: '2026-12-17' },
  { id: 'edit_emails', liveOn: '2026-12-17' },
  // Paying a month in parts (owner, 17 Dec 2026): it fixes money being forgotten, so it can't wait.
  { id: 'part_payments', liveOn: '2026-12-17', gated: false },
  { id: 'own_price', liveOn: '2026-12-17' },
  // Fixed price a month: the studio's own up-front price for the term (owner, 21 Dec 2026).
  { id: 'own_upfront', liveOn: '2026-12-21' },
  // Studio ideas: plan, studio confirms, owner decides, built (owner, 21 Dec 2026).
  { id: 'idea_plans', liveOn: '2026-12-21' },
  // Diary and bookings plan (owner, 21 Dec 2026), phase 1: clients pick a day, then a time.
  { id: 'easy_booking', liveOn: '2026-12-21' },
  // Phase 2: the Diary shows the week or the day. Booking hours, days off and Google Calendar
  // move to Booking settings, so studios are told where they went.
  { id: 'new_diary', liveOn: '2026-12-21', needsAction: true },
  // Phase 3: clients move or cancel their own booking from My bookings, up to the late-cancel time.
  { id: 'client_change_booking', liveOn: '2026-12-21' },
  // Classes, bookings and quotes (owner, 22 Dec 2026): each package says how clients book it.
  { id: 'package_booking_mode', liveOn: '2026-12-22' },
  // Classes, bookings and quotes, step 3 (owner, 22 Dec 2026): a deposit when clients book a time.
  { id: 'booking_deposit', liveOn: '2026-12-22' },
  // Health fund apps (owner, 22 Dec 2026): sports or fitness studios only, off until the studio switches it on.
  { id: 'health_fund_apps', liveOn: '2026-12-22' },
  // Workflow audit (owner, 22 Dec 2026), C2: one Families list. Payer details move onto each
  // family's page and Finance loses its Payers tab, so studios are told where it went.
  { id: 'one_families_list', liveOn: '2026-12-22', needsAction: true },
  // C8: the quote emails (sent, reminder, thank you, gallery ready, review) move from Quotes to
  // Notifications › Automatic emails, beside the class reminders.
  { id: 'automatic_emails_one_place', liveOn: '2026-12-22', needsAction: true },
  // C14 to C17: the parent's account page. One Enrol per person, a "still to pay" bar, and
  // consents under My details (prefilled into enrolment). Parents use this page, so it is listed.
  { id: 'tidier_parent_account', liveOn: '2026-12-22' },
  // C19: the public Classes page groups classes by age, shows places left, and the address once.
  { id: 'class_places_left', liveOn: '2026-12-22' },
  // The studio's own automatic emails (owner, 22 Dec 2026): written once, sent by themselves.
  { id: 'own_auto_emails', liveOn: '2026-12-22' },
  // Record payment asks "How much did they pay?": All of it, or Part of it with what will still
  // be owed (owner, 22 Dec 2026). Nothing studios rely on changes: All of it is the default.
  { id: 'part_payment_choice', liveOn: '2026-12-22' },
  // "I agree to the terms" above Pay on pay links (owner, 22 Dec 2026): card companies ask for it.
  { id: 'terms_before_pay', liveOn: '2026-12-22', needsAction: true },
  // Photograph a receipt: AI fills in a new expense, with the VAT printed on it (owner, 23 Dec 2026).
  // Nothing studios rely on changes: Add expense works as before, with a VAT field added.
  { id: 'receipt_photo', liveOn: '2026-12-23' },
  // "Powered by OpalSwift" under every email and document (owner, 23 Dec 2026): it is on
  // everywhere at once, so studios are only told about it.
  { id: 'powered_by', liveOn: '2026-12-23', gated: false },
  // What the blog articles promise (owner, 23 Dec 2026). Nothing studios rely on changes: three
  // new automatic emails, each with its own switch and words in Notifications › Automatic emails.
  { id: 'most_paid_line', liveOn: '2026-12-23' },
  // Also what a studio's idea asked for, so the studio hears it is in OpalSwift.
  { id: 'appointment_reminder', liveOn: '2026-12-23', idea: '90b2a264-5bf4-4ea0-aa44-4e4b0c0ad4ef' },
  { id: 'quote_nudge', liveOn: '2026-12-23' },
  // Edit words for the automatic payment reminders and project emails (owner, 23 Dec 2026).
  { id: 'edit_automatic_emails', liveOn: '2026-12-23' },
  // Ask for a payment from any client page or Owed to you (owner, 23 Dec 2026: fewest steps to payment).
  { id: 'ask_for_payment', liveOn: '2026-12-23' },
  // One "Card (online)" switch for the whole studio, and a polite ask to add Bit or bank
  // details when clients have no way to pay (owner yes, 24 Dec 2026). Nothing changes by
  // itself: the switch starts on for every studio, as today.
  { id: 'card_switch', liveOn: '2026-12-24' },
  // Notifications for every kind of business (owner, 24 Dec 2026): write to the clients of one
  // package or service. (Showing only what fits how a studio works is a fix, not held back.)
  { id: 'notifications_every_business', liveOn: '2026-12-24' },
  // Edit form on Lead forms: reword every line of the enquiry form and reorder it (owner, 24 Dec 2026).
  { id: 'edit_lead_form', liveOn: '2026-12-24' },
  // Where clients came from (owner, 24 Dec 2026): each studio's own list of sources on leads and
  // clients, "Who sent them", two client import columns and the Leads counts. Nothing studios
  // rely on changes: the ready-made channels stay, and the new fields are optional. Not held
  // back (coordinator for the owner, 24 Dec 2026): a studio's sheet must be re-imported soon.
  { id: 'came_from', liveOn: '2026-12-24', gated: false },
  // Easy-to-find audit (owner yes 24 Dec 2026): actions also where people look first.
  { id: 'easy_to_find', liveOn: '2026-12-24', gated: false },
  // Workflow audit (owner, 24 Dec 2026: "Yes, all three as drawn"): every booking that has taken
  // its time is in Google Calendar, marked "not paid yet" until it is paid. Nothing studios rely on
  // changes: paid bookings go in as before, and nothing is taken out.
  { id: 'calendar_unpaid_bookings', liveOn: '2026-12-24' },
  // Payment screenshots sent by email (owner, 24 Dec 2026). Studios rely on replies reaching their
  // own inbox directly: replies to payment emails now come through OpalSwift ("<client> via
  // OpalSwift") and screenshots are saved on the payment. On for every studio at once, because the
  // email worker and the backend were deployed first (release #268, then deploy-lead-email).
  { id: 'email_reply_screenshots', liveOn: '2026-12-24', needsAction: true, gated: false },
  // Send receipt by email or WhatsApp, or make it now and send it later, never twice (owner, 24 Dec 2026).
  // Nothing studios rely on goes away: receipts for recorded payments still go out on their own.
  // For every studio at once (owner, 29 Dec 2026): receipts are opened and sent from the client's page.
  { id: 'receipt_send_later', liveOn: '2026-12-24', gated: false },
  // Ask OpalSwift about the studio's own records, "Did Maya pay yet?" (owner, 24 Dec 2026). Off until
  // the studio's admin turns it on; nothing studios use today changes.
  { id: 'ask_about_your_studio', liveOn: '2026-12-24' },
  // Every uploaded import sheet kept 30 days for Import again / Replace (owner, 24 Dec 2026).
  { id: 'saved_sheets', liveOn: '2026-12-24' },
  // "How to pay" in one place (easy to find, step 6, 24 Dec 2026; waits the owner's yes).
  { id: 'pay_text', liveOn: '2026-12-24' },
  // One Import page for every sheet (owner, 24 Dec 2026): every Import button opens it; the old
  // import pages stay. For every studio at once (gated false, 27 Dec 2026): studios couldn't find
  // it while they waited for the 1st.
  { id: 'magic_import', liveOn: '2026-12-24', gated: false },
  // "Your receipts" for studios on Takbull: receipt note and email texts, logo steps (owner, 24 Dec
  // 2026). Nothing studios rely on changes: Takbull settings change only when the studio presses Save.
  // Waits for the first real Save on HQ: saving to Takbull with a studio's own keys isn't proven yet.
  { id: 'takbull_receipts', liveOn: '2026-12-24', awaitingProof: true },
  // OpalSwift opens to new studios: self-serve sign-up, 14-day free trial, then the paid plan
  // (owner, 21-26 Dec 2026). Listed for every studio at once (gated false): existing studios only
  // learn that new studios can join (wording OK'd by the owner 26 Dec 2026). Set liveOn to the release day.
  { id: 'open_to_new_studios', liveOn: '2026-12-27', gated: false },
  // Paste a message (owner, 23 Dec 2026, yes 27 Dec): the AI fills in Add a student, a new
  // client in Enrol and New project from a pasted WhatsApp message or email. Nothing studios rely
  // on changes: it is a new button, and Save works as before. Waits to be tried with the real AI
  // on dev (Hebrew and English, short and messy messages) before studios get it. Dev website
  // only, not HQ, until then: PASTE_MESSAGE_ON_LIVE in messageReading.ts.
  { id: 'paste_message', liveOn: '2026-12-27', awaitingProof: true },
  // Open receipt + Receipts for your accountant (month or year download). Waits for the first
  // Takbull copy to land on its payment on HQ.
  { id: 'receipts_for_accountant', liveOn: '2026-12-27', awaitingProof: true },
  // The same download for YPay studios (coordinator for the owner, 29 Dec 2026): every YPay
  // receipt has its own link, and OpalSwift keeps a copy, so nothing waits for the Takbull proof.
  // For YPay studios at once; nothing studios rely on changes (a new box on Finance).
  { id: 'receipts_for_accountant_ypay', liveOn: '2026-12-29', gated: false, invoicingProviders: ['ypay'] },
  // Tidier menus (owner, 26 Dec 2026): Settings opens on All settings in four groups, Your plan
  // gets its own tab and menu line, Notifications is called Messages, page titles sit above the tabs.
  { id: 'tidy_menus', liveOn: '2026-12-27' },
  // Calmer look (owner, 26 Dec 2026, design check): lists that fit a phone, Elegant's clean body
  // font on work pages, one main button per page, What's new in the studio's colours, money
  // figures two to a row, the studio name on two lines, fewer class columns, the same quick
  // buttons on every Home (apps/web/src/lib/calmerLook.ts).
  { id: 'calmer_look', liveOn: '2026-12-27' },
  // Bug emails to the studio admin: "we found it, we're fixing it", then "fixed" once the fix is
  // live (owner, 27 Dec 2026). Rules and the fixed list: bugNotices.ts.
  { id: 'bug_emails', liveOn: '2026-12-28' },
  // Ask OpalSwift about your studio, step 2 (owner yes, 24 Dec 2026): classes, bookings and
  // projects ("Who's in Tuesday ballet?", "Who's booked tomorrow?"). Only where the switch is on.
  { id: 'ask_about_classes_bookings', liveOn: '2026-12-28' },
  // PayPal (owner yes, 24 Dec 2026): the studio's own PayPal.Me link as one more way to pay it
  // directly, opened with the amount filled in, then a screenshot, as for Bit. Nothing studios
  // rely on changes: it starts off for everyone.
  { id: 'paypal', liveOn: '2026-12-27' },
  // Your own columns (owner, 24 Dec 2026, Magic import plan): a client sheet's columns OpalSwift
  // doesn't know are kept under the studio's own names and shown on the client's page. Nothing
  // studios rely on changes: "Leave out" still leaves a column out.
  { id: 'own_columns', liveOn: '2026-12-27' },
  // Answers by email when Ask OpalSwift couldn't answer a studio's question; the owner reads
  // each one and presses Send (owner, 27 Dec 2026). For every studio at once: it's an answer to them.
  { id: 'help_answer_emails', liveOn: '2026-12-28', gated: false },
  // Undo a client import, and "Separate them again" for a sheet row that joined a client the
  // studio had (owner, 24 Dec 2026, Magic import plan). Nothing studios rely on changes.
  { id: 'client_import_undo', liveOn: '2026-12-27' },
  // To do on Finance > Payments (owner yes, 28 Dec 2026): Receipts and Needs recording tabs,
  // Send all for receipts that are ready, and a line on Finance that opens them. Nothing studios
  // rely on changes: All payments is the page as it was, and every other box and button stays.
  // For every studio at once (owner, 29 Dec 2026: "build for everyone").
  { id: 'payments_todo', liveOn: '2026-12-29', gated: false },
  // Use your own AI assistant (owner yes, 28 Dec 2026): a private, read-only Finance link for
  // ChatGPT, Claude or Grok. Nothing changes until a studio makes a link (agentLink.ts).
  { id: 'ai_assistant_link', liveOn: '2026-12-28' },
  // One Import page (owner yes, 28 Dec 2026): Finance's second import tab goes, its saved sheets move to
  // the page that stays, and import is in Settings and the set-up checklist. For every studio at
  // once; the older addresses forward, so studios have nothing to do.
  { id: 'import_one_place', liveOn: '2026-12-29', gated: false },
  // The client's page in the order it is used (owner yes, 29 Dec 2026): contact details, what is
  // coming up, the newest payment with its receipt, then the rest. For every studio at once.
  // Studios are told where Edit, Delete and Payment history went.
  { id: 'client_page_order', liveOn: '2026-12-29', gated: false, needsAction: true },
  // The studio's own words (owner yes, 29 Dec 2026): a list in the set-up and in Settings › How you
  // work to choose Projects, Shoots, Jobs, Appointments or a typed word, used by every page and
  // email in both languages (config/studio-words.ts). For every studio at once.
  { id: 'own_words', liveOn: '2026-12-29', gated: false, tour: 'own_words' },
  // Imported payments (owner yes, 29 Dec 2026): emails save as they are typed, making a receipt no
  // longer sends it, and a client can get no receipts and no sign-in. For every studio at once.
  // Studios are told: sending now takes one more press.
  { id: 'receipts_made_then_sent', liveOn: '2026-12-29', gated: false, needsAction: true },
  // Recording a payment and making its receipt are separate (owner, 29 Dec 2026: "needs to be
  // separated"; first choice "Make it later"). Changes something studios rely on: a payment recorded
  // by hand no longer gets its receipt by itself. Studios are told to pick "Make it now" once if they
  // want that. For every studio at once.
  { id: 'receipt_later', liveOn: '2026-12-29', gated: false, needsAction: true },
  // Receipts (owner, 29 Dec 2026: "prefilled editable", "build for everyone"): one tab for every
  // receipt, the comment to check or change before it is made, and "Email me every receipt" in
  // Finance. For every studio at once.
  { id: 'receipts_tab', liveOn: '2026-12-29', gated: false },
  // Finance › Receipt settings (owner yes, 29 Dec 2026: "perfect get this going"; inline panels
  // 13:33Z "go for it inline then"): when a receipt is made, who is emailed it, and what its comment
  // starts with, plus a choice per client. Changes something studios rely on: the payment form no
  // longer remembers ticks. (The panel Make receipt opened is gone since the same evening: one press
  // makes it and sends nothing.) Studios are told where the settings are. For every studio at once.
  { id: 'receipt_settings', liveOn: '2026-12-29', gated: false, needsAction: true },
  // Forms keep what was typed until it is saved (owner yes, 29 Dec 2026), on the same device. For
  // every studio at once: it changes nothing they do.
  { id: 'typing_kept', liveOn: '2026-12-29', gated: false },
  // "Email to client" and "Email to me" wherever a receipt is sent or a payment recorded, and Search
  // by name on the import page (owner yes, 29 Dec 2026). For every studio at once: both boxes start
  // as it worked before, and stay as the studio leaves them.
  { id: 'receipt_email_boxes', liveOn: '2026-12-29', gated: false },
  // Card payments through the studio's own Takbull account (owner yes, 29 Dec 2026), for studios on
  // a paid plan. For every studio at once: nothing changes for one that already takes cards.
  { id: 'card_onboarding', liveOn: '2026-12-31', gated: false },
  // Leads who agreed to news (owner yes, 29 Dec 2026): the Leads list says who did, and an
  // advertisement can go to them. For every studio at once: nothing they already send changes.
  { id: 'lead_news', liveOn: '2026-12-30', gated: false },
  // The Import page folds (owner yes, 29 Dec 2026): every tab of a sheet is one line, a finished one
  // folds and the next opens, and a tab of totals starts left out. For every studio at once; nothing
  // moves to another page, so studios have nothing to do.
  { id: 'import_folds', liveOn: '2026-12-29', gated: false },
  // Old payments in their own tab (owner, 29 Dec 2026: "not stuck at the bottom under all the
  // imports"): Finance › Old payment receipts, beside Import sheets, shown while a studio has imported
  // payments waiting for a receipt. The same list as before; the Import page and Payments › Receipts still lead to it.
  // For every studio at once: nothing moves away, so studios have nothing to do.
  { id: 'old_payments_tab', liveOn: '2026-12-29', gated: false },
  // Every action where people look for it (owner yes, 29 Dec 2026: "Build and release"): the
  // client's name opens their page, Call / WhatsApp / Email, Ask for and Record a payment, receipt
  // and refund on the screens that lacked them. For every studio at once: only buttons are added.
  { id: 'actions_everywhere', liveOn: '2026-12-29', gated: false },
  // More for bookings at a time (owner yes, 29 Dec 2026: "if enhancing make it enhance for
  // everyone"): a first and last bookable day, a video call link, a question when booking, names
  // per language, letting an unpaid time go, free codes, codes for one email, and money back when
  // a client cancels in time. Everything starts empty or off, so nothing studios rely on changes.
  { id: 'booking_more', liveOn: '2026-12-31' },
  // Receipts (owner, 29 Dec 2026, choice B): a Finance tab with every receipt made. Search by name,
  // dates, sent or not, receipt or refund; open one; download what the list shows or what is
  // ticked. Nothing studios rely on changes: a new tab, every other page stays.
  { id: 'receipts_page', liveOn: '2026-12-29', gated: false },
  // Search by name in every list with filters (owner, 29 Dec 2026: "every filter needs to search
  // by name"): one search box at the top of each list, working with whichever filter is on.
  // Nothing studios rely on changes; lists that had a search keep it. For every studio at once.
  { id: 'search_by_name', liveOn: '2026-12-29', gated: false },
  // Your own ways to be paid (owner, 29 Dec 2026: "add other in payment options, eg zell, custom"):
  // ways the studio names itself (Zelle, Venmo …) next to Bit, PayPal, bank, cash and cheque, and in
  // Record a payment. Nothing studios rely on changes: it starts off for everyone.
  { id: 'own_pay_ways', liveOn: '2026-12-30' },
  // Birthday emails for every studio, not only class studios; the birthday shows on the client's
  // page and comes in with a spreadsheet import (owner yes, 29 Dec 2026). Class studios: unchanged.
  { id: 'birthday_every_studio', liveOn: '2026-12-29' },
  // "Send a test email to me" on every email the studio can edit (owner yes, 29 Dec 2026), beside
  // "Edit email text": the words as typed, an example link, only to the admin. Nothing changes.
  { id: 'email_test_button', liveOn: '2026-12-29' },
  // Ready-made thank-you after a client's first booking and one-year anniversary emails, switched off
  // in every appointments or projects studio's list (owner, 29 Dec 2026). Nothing changes until a
  // studio switches one on.
  { id: 'ready_made_auto_emails', liveOn: '2026-12-29' },
  // A gift in news-and-offers automatic emails: a discount (each client's own one-use code) or an
  // offer (owner, 29 Dec 2026). Off until a studio adds one.
  { id: 'email_gifts', liveOn: '2026-12-29' },
  // Why a receipt can't be made (owner yes, 29 Dec 2026: "there needs to be a clear error/warning
  // why"): on the payment before anything is pressed, at the top for all of them, and after making
  // several. For every studio at once.
  { id: 'receipt_reasons', liveOn: '2026-12-29', gated: false },
  // "Send to me", "Send to client", "Send to both", each one press, and when it was last sent (owner, 29
  // Dec 2026). Old payments start as "don't send to the client": the studio unticks them to send, so
  // it is told. For every studio at once.
  { id: 'receipt_send_buttons', liveOn: '2026-12-29', gated: false, needsAction: true },
  // Receipts in Hebrew or English: one choice for the studio, and one for a client (owner, 29 Dec 2026).
  // Nothing changes until a studio picks another language.
  { id: 'receipt_language', liveOn: '2026-12-29', gated: false },
  // Short how-to emails from OpalSwift to its studios (owner yes, 29 Dec 2026): Settings > Features
  // switches them off. Not held to the 1st: a new studio gets its first one 3 days after joining.
  { id: 'studio_tips', liveOn: '2026-12-30', gated: false },
  // The setup guide's one-tap question (owner yes, 29 Dec 2026). Not held to the 1st: only studios
  // still setting up see it, and those emails follow its answer.
  { id: 'setup_first', liveOn: '2026-12-30', gated: false },
  // Two help guides for every kind of business: nothing to switch on, so nothing to hold back.
  { id: 'excel_and_card_guides', liveOn: '2026-12-30', gated: false, tour: 'import' },
  // The client's address, phone and business number on their receipts (owner yes, 30 Dec 2026: "build
  // and release"). For every studio at once: receipts can't be changed once made.
  { id: 'receipt_client_details', liveOn: '2026-12-30', gated: false },
  // Add client for studios that work by appointment only (owner yes, 31 Dec 2026). Nothing studios
  // rely on changes: a new button beside Import.
  { id: 'add_client_appointments', liveOn: '2026-12-31' },
  // Delete a student: an optional tick to delete their parent too, when no other student is linked
  // to them (owner yes, 31 Dec 2026). Nothing studios rely on changes: the tick starts empty.
  { id: 'delete_parent_too', liveOn: '2026-12-31' },
  // Messages › Compose: "Everyone, including past and imported clients" beside "Everyone with a
  // class or booking now" (owner yes, 31 Dec 2026). Nothing studios rely on changes: a new choice.
  { id: 'message_everyone', liveOn: '2026-12-31' },
  // A fix for every studio at once (coordinator, 31 Dec 2026): the existing Compose choices ("All",
  // a level, a class) now also reach clients booked on it who have no family, who were left out.
  // Studios rely on these choices, so it is said plainly; nothing for them to do.
  { id: 'messages_reach_booked', liveOn: '2026-12-31', gated: false },
  // Ask OpalSwift for every studio, new sign-ups included (owner, 31 Dec 2026), with a help guide on
  // asking about your own records (that switch stays off until the studio turns it on). Not held to
  // the 1st: the 1st is tomorrow, and the studios that already have it must keep it.
  { id: 'ask_opalswift_every_studio', liveOn: '2026-12-31', gated: false, tour: 'ask_about_studio' },
  // Monthly class fees (owner yes, 31 Dec 2026, on the drawing: "on for every studio from the first
  // day"): a month not recorded as paid shows in Owed to you, and the family gets two reminders.
  // Studios must record months paid in cash or by transfer, so they are told, and hear 2 days before
  // the first reminder every month.
  { id: 'monthly_reminder', liveOn: '2026-12-31', gated: false, needsAction: true },
  // When the guides don't answer, Ask OpalSwift looks further, in how OpalSwift works (owner yes,
  // 31 Dec 2026). Held to the 1st like any new feature.
  { id: 'ask_opalswift_looks_further', liveOn: '2026-12-31' },
  // How close an osek patur studio is to the yearly limit, in Finance and on Home, and an email at 70%
  // (owner yes, 31 Dec 2026: "Build it"). Not held to the 1st: a warning only helps in time.
  { id: 'osek_patur_limit', liveOn: '2026-12-31', gated: false },
  // Keep the times next to a booking free (owner, 1 Jan 2027: "once one is booked, remove the one
  // before and after as well"). One tick in Booking settings, off for every studio until ticked.
  { id: 'keep_next_free', liveOn: '2027-01-01' },
];

/** OpalSwift's own studio always gets new features early (owner, 16 Dec 2026). */
export const ALWAYS_EARLY_SUBDOMAINS: ReadonlySet<string> = new Set(['hq']);

/** The 1st of the month on or after a date: a feature live on 16 Dec arrives on 1 Jan. */
export function monthlyArrival(liveOn: string): string {
  const [y, m, d] = liveOn.split('-').map(Number);
  if (d === 1) return liveOn;
  const next = m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 };
  return `${next.y}-${String(next.m).padStart(2, '0')}-01`;
}

/** The day this studio gets the feature. */
export function arrivalFor(release: Release, early: boolean): string {
  return early || release.gated === false ? release.liveOn : monthlyArrival(release.liveOn);
}

/**
 * True when the studio has the feature today. Dates compare as text (YYYY-MM-DD).
 * `ownStudio`: OpalSwift's own studio or the dev website, the only places a feature still
 * awaiting proof shows.
 */
export function isReleasedFor(release: Release, today: string, early: boolean, ownStudio = false): boolean {
  if (release.awaitingProof) return ownStudio;
  return today >= arrivalFor(release, early);
}

/**
 * True when the feature is meant for a studio with this invoicing provider. A release with no
 * `invoicingProviders` is for every studio; an unknown provider (still loading) gets none of the others.
 */
export function reachesProvider(release: Release, provider: string | null | undefined): boolean {
  if (!release.invoicingProviders) return true;
  return !!provider && release.invoicingProviders.includes(provider);
}

/** "What's new" mentions a feature only once it has been seen working. */
export function isAnnounced(release: Release): boolean {
  return release.awaitingProof !== true;
}

/** True when the release with this id has reached the studio today (false for an unknown id). */
export function isReleaseIdFor(id: string, today: string, early: boolean, releases: readonly Release[] = RELEASES): boolean {
  const release = releases.find((r) => r.id === id);
  return release ? isReleasedFor(release, today, early) : false;
}
