# Adding a language

OpalSwift is written in English and Hebrew. This guide says how to add another
language (for example French, Russian or Spanish) and what must stay as it is.

## The language list

Every language is one entry in `LANGUAGES` in
`packages/shared/src/i18n/languages.ts`:

| Field | What it is |
| --- | --- |
| `code` | ISO 639-1 code, as stored in the database and used in `?lang=` links (`fr`) |
| `nativeName` | The name in the language itself, as a picker shows it (`Français`) |
| `englishName` | The name in English, for docs and logs |
| `direction` | `ltr` or `rtl` |
| `locale` | The Intl locale for dates, times, numbers and money (`fr-FR`) |
| `fallback` | The language shown for a key not translated yet (`en`), or `null` |
| `live` | Shown to studios and clients. Leave it `false` until the language is checked |
| `legalApproved` | A lawyer approved the legal documents in this language |

Everything reads from this list: the screens' direction (`directionOf`), dates
and money (`localeOf`, `localeFor`), which wording loads (`i18n.ts`), email
wording (`packages/shared/src/i18n/email.ts`), `?lang=` links and the saved
choice (`parseLiveLanguage`). Never write `language === 'he'` or `'en' | 'he'`:
`two-languages-guard.test.ts` fails when a file gains such a line.

## Steps

1. **Add the entry** with `live: false` and `legalApproved: false`. TypeScript
   then lists every place that needs the new language's files.
2. **Screens' wording.** Add `apps/web/src/i18n/<code>.json`, the vertical
   overlays in `apps/web/src/i18n/verticals/` and `bundles.<code>.ts`, and its
   loader in `i18n.ts`. Keys not translated yet show in the fallback language.
3. **Emails.** Add `email-templates-<code>.json`,
   `email-form-documents-<code>.json` and
   `email-templates-photographer-<code>.json` in `packages/shared/src/i18n/`
   and list them in `EMAIL_WORDING` in `email.ts`. Add `copy-<code>.json`
   (wording server code writes, read with `copy()` in `copy.ts`) and list it
   in `COPY`. Then `pnpm email:bundle`.
   Then give the language its studio words in
   `packages/shared/src/i18n/studio-word-grammar.ts`: every word a studio can
   choose (projects, shoots, jobs, appointments and so on) and how the language
   writes "a", "the" and "my" around it. Texts say `%project%`,
   `%a_project%`, `%the_projects%` and so on, never a fixed word:
   `studio-words-guard.test.ts` checks it.
4. **Plural forms.** Counted wording (`lesson_one`, `lesson_other`) needs a key
   for each form the language has (`pluralFormsOf`): Russian has
   `_one`, `_few`, `_many`, `_other`; French and Spanish have `_many` for
   very large numbers. `language-files.test.ts` lists what is missing.
5. **Database.** Before the language can be saved for a studio, a person or an
   email, the database must accept its code. Add it, in a new migration, to
   `public.is_language()` (and to `public.is_legal_language()` only once a
   lawyer has approved its legal documents). Every language column and function
   calls these two; `sql-languages-one-list.test.ts` checks they match
   `LANGUAGES` and that no migration writes the codes by hand.
6. **Check it.** A native speaker reads prices, payments, sign-up and every
   email before it goes live. Machine translation alone is not enough there.
7. **Show it.** Today the language switch is a Hebrew/English toggle. A third
   live language needs a picker: draw it for the owner first. Then set
   `live: true` and add the feature to the release list
   (`packages/shared/src/releases.ts`).

## Legal documents stay in Hebrew and English

Terms, privacy policies, the DPA, the cookie notice, waivers, health
declarations and contracts (`docs/legal`, `packages/shared/src/legal`) are
**not** translated by us. They show in Hebrew or English until a lawyer
approves a translation. Only then set `legalApproved: true`, mark the new files
`[[LAWYER: confirm]]` and add them to `docs/legal/AWAITING-LAWYER-REVIEW.md`.

## Still assuming two languages (to do before a third goes live)

- **Wording written in the code.** `inline-wording-baseline.json` lists each
  file that still writes Hebrew (and its English twin) inline. New wording
  goes in the translation files: `inline-wording-guard.test.ts` fails when a
  file gains such a line. Email wording is pinned word for word by
  `client-email-wording.test.ts` while it moves.

- **Screens.** `two-languages-baseline.json` lists each file that still
  compares with `'he'`, lists `'en' | 'he'`, swaps the two (`otherLanguage`) or
  reads a `_he` column. Lower a file's number when you fix it.
- **Text studios write in both languages.** Lead forms (`title_he`,
  `intro_he`), skins (`name_he`, `hint_he`), expense categories, print
  products, the lead thank-you email (`subject_he`, `body_he`) and class
  reminders (`wear_he`) keep one column or key per language. A third language
  must not need a new column each time; this moves to one value per language
  in a single field, without losing what studios wrote.
- **Marketing site** (`apps/marketing`) is separate work.
