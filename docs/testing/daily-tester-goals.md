# Daily tester goals

How these are used: [DAILY-TESTER.md](DAILY-TESTER.md). Each goal is given to
the tester in the words of the **Goal** column only. "Done when" is for the
reviewers, never shown to the tester.

Studios on dev (all features on), password in the dev logins note:

- **Classes**: `creativeballet` (parents pay for children), `belladance`, `artclass`
- **Projects**: `lensstudio`, `photographer`, `sofer`
- **Appointments**: `velvetbeauty`, `therapist`

**Day** says which morning the goal runs (Israel time). Goals marked *every
day* run each morning. **Seen** marks goals that come from something the
owner found by hand; they never leave the list.

## Every day

| # | Who, where | Goal | Done when |
| --- | --- | --- | --- |
| S1 | Owner, any studio | Find a client by typing part of their name in the search. | Results keep updating while typing 5+ letters fast, deleting and typing again. Seen: #1141 |
| P1 | Owner, each way of working in turn | Ask a client for a payment. | Link made in the fewest taps from the client's page and from Owed to you, amount prefilled. |
| P2 | Client, from P1's link | Pay what you owe. | Opens straight to their own payment, no sign-in, nothing to fill in, reaches the card page. |
| M1 | Owner, a different studio each day | Open every menu area and every tab in it. For each, say what you expect to find before opening it. | Each page is what its name promised and sits in the area a new user would expect; no two tabs mean the same thing; nothing important only reachable from Settings or a link. Seen: #1110 |

## Sunday: classes

| # | Who, where | Goal | Done when |
| --- | --- | --- | --- |
| C1 | Owner, creativeballet | Add a new class on Tuesdays at 5pm. | Class shows on the timetable and in the enrol page. |
| C2 | Parent (made up), creativeballet | Sign your daughter up for a class and pay. | Reaches the card page; child and parent details asked once. |
| C3 | Owner, creativeballet | Take attendance for today's class. | Found from the class or Home; saved without a Save hunt. |
| C4 | Owner, creativeballet | Move a pupil to another class. | Pupil in the new class, gone from the old, money unchanged. |
| C5 | Owner, belladance | Give a sibling discount. | Discount shows on the second child's price. |
| C6 | Owner, artclass | Sell a 10-class pass. | Pass on sale; a client can buy it. |
| C7 | Teacher, belladance | See who is in your class today. | Teacher page shows only their classes. |
| C8 | Owner, creativeballet | Send a reminder to parents who haven't enrolled yet. | Email editable before sending; goes to the right people only. |
| C9 | Owner, any classes studio | Turn off classes, because you don't teach classes any more. | Saved at once; Classes leaves the menu after reload. Seen: #1081 |

## Monday: projects

| # | Who, where | Goal | Done when |
| --- | --- | --- | --- |
| J1 | Owner, lensstudio | A new enquiry came in. Send them a quote. | Quote uses the package matching their answer; client gets a link. |
| J2 | Client (made up), lensstudio | Accept the quote and pay the deposit. | Reaches the card page; contract (if any) prefilled. |
| J3 | Owner, photographer | Send a client their gallery. | One Gallery button in the email, straight to their gallery. |
| J4 | Client, photographer | Order prints from your gallery. | Order reaches payment or the pay-direct page. |
| J5 | Owner, sofer | Record that a client paid you in cash for a project. | Shows as paid on the project, the client and Finance. |
| J6 | Owner, lensstudio | See what's coming up this week. | Found from Home in one tap. |

## Tuesday: appointments

| # | Who, where | Goal | Done when |
| --- | --- | --- | --- |
| A1 | Client (made up), velvetbeauty | Book a facial for next week. | Deposit asked at booking, reaches card page. |
| A2 | Owner, velvetbeauty | Move a client's appointment to another day. | Moved; client told; the old time is free again. |
| A3 | Owner, therapist | Change the hours you're available on Fridays. | Booking page shows only the new hours. |
| A4 | Owner, therapist | Add a new kind of session with a price. | Bookable on the client's booking page. |
| A5 | Owner, velvetbeauty | See who's booked today and who hasn't paid. | Both answers on one screen from Home. |

## Wednesday: money

| # | Who, where | Goal | Done when |
| --- | --- | --- | --- |
| F1 | Owner, any studio | Who owes you money, and how much? | Owed to you found from Home; totals match the clients' pages. |
| F2 | Owner, any studio | Record a payment someone made by bank transfer. | Owed amount drops everywhere it shows. |
| F3 | Owner, any studio | Record an expense with a receipt photo. | Expense saved with the amount read from the photo. |
| F4 | Owner, any studio | Find which payments still need a receipt. | A filter or list for exactly that, found from Finance. Seen: #1144 |
| F5 | Owner, any studio | Get all of last month's receipts for your accountant. | One download for the month. |
| F6 | Owner, any studio | Give one client a special price. | New price used on their next payment request. |

## Thursday: people and leads

| # | Who, where | Goal | Done when |
| --- | --- | --- | --- |
| L1 | Owner, any studio | Add a new client by hand. | Saved; nothing asked twice; findable by search. |
| L2 | Owner, any studio | Bring in your clients from a spreadsheet. | Found where a new user first looks (Clients, or Finance for money); clients imported; doubles asked about politely, once. Seen: #1110 |
| L3 | Owner, any studio | Change a question on your enquiry form. | New question shows on the public form. |
| L4 | Visitor, any studio | Send the studio an enquiry. | Lead appears in Leads for the owner. |
| L5 | Owner, any studio | Email all your clients about a holiday closure. | Email editable before sending; history shows it. |
| L6 | Owner, any studio | Delete a client who asked to be removed. | Gone from every list; money records kept as the law needs. |

## Friday: settings and first day

| # | Who, where | Goal | Done when |
| --- | --- | --- | --- |
| W1 | Visitor, website, phone | Try the example studio, then close it. | Closes with its Close button and with Back. Seen: #1103 |
| W2 | New owner, dev sign-up | Open a new studio and get it ready for clients. | Everything known is prefilled; fewest steps to a working studio. |
| W3 | Owner, any studio | Change your studio's colours and logo. | Shows on the client pages and emails. |
| W4 | Owner, any studio | Switch the app to Hebrew, then back to English. | Every screen follows; nothing stays in the other language. |
| W5 | Owner, any studio | Let clients pay by Bit. | Bit offered on the next payment link. |
| W6 | Owner, any studio | Ask the app a question ("did Test Cohen pay?"). | Answer is right and comes from the studio's own data. |
| W7 | Visitor, website example studio (each field in turn), local demo build | Look around the example studio: open every menu area and every Settings tab. | No page says something couldn't be loaded or shows an error; anything a visitor can't try says so kindly. Seen: Extra features, 28 Dec 2026 (#1150) |

## Saturday

No run. Saturdays are left free.
