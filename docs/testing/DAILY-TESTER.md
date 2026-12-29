# Daily tester: clicking through every workflow by hand

The owner asked for this on 28 Dec 2026, because she kept finding things we
had missed that are obvious the moment you open the app and try it.

Every morning, after the bug check, the tester uses the **dev** site like a
real person would. It is given a goal in plain words ("take a payment from a
client") and nothing else: no page address, no hints. It clicks, types and
reads, on a phone and on a desktop, in English and in Hebrew. Two reviewers
then judge what it saw.

The goals are in [daily-tester-goals.md](daily-tester-goals.md).

## Why the earlier checks missed things

1. Audits ran on local demo copies, because sessions couldn't reach the live
   or dev site. Some features were switched off in those copies, so real
   screens went unseen.
2. Automatic tests check that a button exists. They don't check that a person
   would find it, or that it keeps working once you type into it (the search
   box that froze after one letter).
3. Nobody acted like a new user with a goal and no hints.

## Where it runs

- **Dev only**: `https://opalswift-app-dev.miriamrteller.workers.dev`, with the
  seeded `.test` logins ([dev logins](../deployment/DEV-PROD-PIPELINE.md)).
  Never live: working through a goal makes clients, payments and emails.
- People it makes up are called "Test …" with an `@journeys.test` email, so
  no email reaches anyone. Card payments stop at the card page. Nothing is
  ever paid.
- At most **300 page opens a day**. Live and dev share Cloudflare's daily
  request limit (the 24 Dec 2026 outage).
- If dev can't be reached, the run says so in one line and stops. It never
  falls back to a demo copy and reports that as "checked".

## How one goal is worked through

1. Sign in as the person the goal names (studio owner, parent, client,
   teacher), at a studio whose way of working fits the goal.
2. Start on that person's home page. Look only at what is on the screen.
3. Do what a new user would: read the menu, pick the most likely place, try
   it. Type real-looking text into every field it uses, several letters at a
   time, and wait for results.
4. Write down every tap and every page, with a screenshot of each screen.
5. If it gets lost, it may try up to 3 other places. Then it marks the goal
   "couldn't find it" and records where it looked first. **That first guess is
   the most useful thing in the report**: it shows where people expect the
   action to be.
6. After the action, check that it really happened and shows everywhere it
   belongs: reload, look in the menu, open the other places that show the
   same record.
7. Close every dialog it opened with the visible Close button, and on a phone
   also with Back.

Each day's goals alternate between phone in Hebrew and desktop in English.
The next week swaps them, so every goal is seen both ways every two weeks.

## Reviewer 1: the look (visual UI)

For every screenshot:

- Can every word be read? Dark text on a dark background, light on light,
  text on top of a picture, text that is too small.
- Is anything cut off, squeezed, overlapping or off the screen on a phone?
  Tables that need sideways scrolling to see the main button.
- Measure it, don't only look: on every screen, and after every panel or form
  opens, check that no button or tab has words wider than itself (the Diary
  Move times, 29 Dec 2026). A side panel on a desktop is as narrow as a phone.
- Is there one clear main button, and does it look like the other main
  buttons in the app?
- Hebrew: does the page read right to left, with arrows, icons and number
  order the right way round? Do dates, times and amounts look Hebrew?
- Any raw code or internal word on screen (`account_holder`, `active`,
  `pending_payment`, `undefined`, `NaN`, an empty `{}`)?
- Empty pages and loading: does an empty list say what to do next? Does a
  spinner ever stay forever?
- No pictures of people anywhere.

## Reviewer 2: the flow (user workflow)

For every goal:

- **Right place**: was it where a new user first looked? If not, where did
  they look, and should the action also be there? (Owner rule: add a place,
  never take one away.)
- **Pages in the wrong place**: does every page sit in the menu area its
  name belongs to? Any tab in a place nobody would look (the import page
  near the logo settings), any two tabs whose names mean the same ("Import"
  and "Import sheets" side by side)?
- **Too many steps**: count the taps and pages from the person's home page to
  done. Then write the shortest way it could be done, and flag the gap. For
  anything that ends in money, compare with the rule in CLAUDE.md ("Fewest
  steps possible to payment"). The count is kept for every goal; if it goes
  up from one day to the next, that is a finding even if nothing looks wrong.
- **Redundant steps**: flag every step that asks the person for no real
  decision. For example: a page whose only button is Next, a "Are you sure?"
  for something that can be undone, a question the app already knows the
  answer to, the same detail asked twice, a choice with only one option, a
  Save button after a switch, or having to go back to a list to reach the
  next obvious action.
- **Speaks for itself**: could it be done without help text or instructions?
  Does every button say what happens when you press it? Are there two buttons
  that could mean the same thing?
- **Prefilled**: was anything asked that the app already knows?
- **Never blocked**: did any warning, tick or required field stand in the way
  when the owner didn't ask for it?
- **Did it stick**: after saving and reloading, is the change there, and does
  the rest of the app follow it (menu, other pages)?
- **Typing works**: search and other fields keep working after several
  letters, fast typing and deleting.
- **Can I get out**: every dialog, drawer and example closes on a phone, with
  its Close button and with Back.
- **Polite**: every question the app asks is polite and short (owner rule,
  24 Dec 2026).

## What happens with what it finds

- Each finding gets a level from the bug scale in CLAUDE.md (Critical, High,
  Medium, Low), the goal, the device and language, and the screenshot.
- **Bugs** (something broken or wrong) are fixed under the bug-fix rules in
  CLAUDE.md: fix with its own test, then prevention.
- **Layout or flow changes** (move it, add a place, fewer steps, new wording)
  go to the owner as a short proposal with a drawing, and wait for her yes.
- The daily report is short and only goes to the owner when something was
  found. A day with nothing found is noted in the thread checklist only.
- A goal that keeps finding nothing for 4 weeks moves to once a fortnight. A
  goal that finds something stays daily until it is fixed and seen fixed.

## Proving it works: the owner's own finds

Before the tester counts as working, it must catch the five things the owner
found herself in December 2026, on the code as it was before each fix:

| Find | Goal | Code before the fix |
| --- | --- | --- |
| Search froze after one letter | S1 | before #1141 |
| No way to see which payments still need a receipt | F4 | before #1144 |
| Example studio couldn't be closed on a phone | W1 | before #1103 |
| Turned Classes off, but it stayed in the menu | C9 | before #1081 |
| The import page sat where nobody would look | L2, M1 | before #1110 |

If it would have missed any of them, the goals or reviewers are changed until
it wouldn't. Each new thing the owner finds by hand later is added as a goal
in the same way.
