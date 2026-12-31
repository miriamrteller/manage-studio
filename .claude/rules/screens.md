---
paths:
  - "apps/web/**"
  - "apps/marketing/**"
---

# Screens

- **Look:** `DESIGN_SYSTEM.md`. Colours come from the studio's own, through CSS variables and class names: never a hex colour in a component.
- **Hebrew and English:** the direction comes from the language on `<html>` and is never saved. Use `ms-`, `pe-`, `start`, `end`, never left and right. Wrap mixed text in `<bdi>`. Look at every change in both.
- **Words** live in the language files, in both languages, and never in a component.
- **Words are true** (`CLAUDE.md`, rule 14). For each sentence ask: which code does this, for this kind of studio, with every switch on or off? "Automatically", "always", "never", "every" and a number of days each need an answer. If the feature is missing or broken, tell the owner; don't hide it in softer words.
- **A promise about changing something** goes in `true-words.ts` with the code that saves it. **A place to go** is written "Settings → Look & logo", with the menu's own names. When you rename or move a page or tab, or change what a setting can do, change every line that names it: `true-words-guard.test.ts` lists them.
- **Phone first:** check at 375 pixels wide, and that nothing scrolls sideways.
- **WCAG 2.2 AA:** works with the keyboard alone, focus always visible and never hidden behind a bar, buttons at least 24 × 24 pixels, every field labelled, errors said out loud, nothing that needs dragging without another way, and no puzzle or memory test to sign in.
- **Four states for everything that loads:** loading, empty, failed (with "Try again"), and done. A failed read never looks like an empty list.
- **Saving:** show that it is saving, saved or not saved. A second press does nothing new. What was typed stays when it fails.
- **Lists** use the shared table and its one search box (`components/shared/table`). They page, or say that there are more.
- **Reading data** goes through a service file and `queryKeys`, never straight from a component.
- **Types:** no `any`; no `!` to silence a maybe-empty value. A `switch` over kinds covers every kind.
- **No new file over 500 lines.** Split by what a part does, before it gets there.
- **Every action where people look for it:** see `scripts/ci/screen-actions.mjs` and the pipeline rules in `CLAUDE.md`.
