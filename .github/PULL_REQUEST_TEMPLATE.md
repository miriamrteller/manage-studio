**Before:** what happened until now, as a person using the app sees it.

**After:** what happens with this change.

**How:** one short paragraph. The repo is public: no names, keys, or how to misuse a weakness.

## Six questions
<!-- A sentence each. "None: only wording" is fine; an empty answer stops the check. -->
- **Twice** (what if it runs twice, or two at the same time?):
- **Bad input** (what does the server refuse, and where is that checked?):
- **Failures** (what does the person see when the database or a service fails?):
- **Tests** (which cover the normal way, a refusal, a failure and a second press?):
- **Private details** (what personal data does this touch, log or send?):
- **Second look** (money, sign-in, privacy or database: who else read it, and what did they find?):

## Bug fix only (CLAUDE.md, "Bug fixes")
- Severity (1 critical, 2 high, 3 medium, 4 low):
- Test named after the bug:
- Why it wasn't caught, and the prevention PR that follows:
- Same mistake elsewhere: checked / found in:

## Screens only (WCAG 2.2 AA, English and Hebrew, phone and computer)
- [ ] Works with the keyboard alone, and the focus is always visible
- [ ] Every field has a label, and an error is said out loud (`aria-live="polite"`)
- [ ] Text contrast at least 4.5:1, and buttons at least 24 × 24 pixels
- [ ] Headings don't skip a level, and nothing takes the focus when the page opens
