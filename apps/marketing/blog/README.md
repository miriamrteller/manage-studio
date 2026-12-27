# The OpalSwift blog

Articles for opalswift.com/blog (Hebrew) and opalswift.com/en/blog (English).
`scripts/build-blog.mjs` turns them into pages at deploy time, scheduled ones
too, and the site shows each article from its publish time with no further
deploy (`server/blog-schedule.js`). Until then its pages answer 404 and no list,
author page or sitemap shows it. (Its words and cover are in this public repo
and in `/blog/file-posts.json` before then, as they always were in git.)

## One article = one folder

```
blog/posts/<slug>/
  he.md       Hebrew
  en.md       English
  cover.png   1200 x 630, no people
  notes.md    optional, never published: lawyer or accountant notes
```

The folder name is the address: `/blog/<slug>` and `/en/blog/<slug>`.

Each `.md` starts with:

```
---
title: The title (up to 90 characters)
description: One or two sentences for Google (up to 170 characters)
author: yoni
publish: 2026-12-24 08:00
coverAlt: What the cover shows, in this language
---
```

`publish` is Israel time and is the date readers see. It is always the real
day the article goes up, never an earlier one. Optional: `ownStory: true` for
an article about OpalSwift's own story (no outside sources needed),
`taxOrLegal: true` (see below), `updated: 2027-01-03 08:00` (the real day the
facts were last changed or checked; readers and Google see it), and
`related: slug, slug` (articles to show first under "More articles"; the newest
fill the rest).

Title and first paragraph: use the words people type into Google, and answer
the question straight away.

## Authors

Both are pen names of the OpalSwift team, based on real personalities, and
every page says so. No photos of people, no made-up life stories,
qualifications or "when I ran my studio" lines. Details in `authors.mjs`.

Articles go up at 08:00, 12:00, 16:00 or 20:00, at most one per time, so up to
four a day (owner, 28 Dec 2026). Ruth can also use 18:00.

- **Yoni T.** Writes in Hebrew first. Concise, straightforward, no-nonsense,
  clear and fun. Real facts shown clearly (a small table, a worked example).
  No emojis, no exclamation marks. Covers: clean and geometric.
- **Ruth S.** Writes in English first. Creative and emotive, high quality,
  sees the beauty in simplicity. Opens with a small scene, carries one image through.
  Covers: soft painted still life.

The other language is a natural version of the article, not a word-for-word
translation.

## Rules the build enforces

The deploy (and PR CI) fails if an article:
- is missing either language, the cover, a title, description or cover text;
- has a different author or publish time in the two languages, or a time that isn't one of the author's slots;
- has a `[[...]]` mark in published text (lawyer marks go in `notes.md`);
- names a payment or invoicing provider;
- mentions a price or shekels (until launch: `PRICES_ON_SITE` in the script), except official amounts in a `taxOrLegal` article;
- breaks the author's checkable style (emojis; exclamation marks for Yoni);
- has no `## Sources` / `## מקורות` section with a link a reader can open (unless `ownStory: true`);
- is `taxOrLegal: true` without `notes.md` naming its item (L or A number) in `docs/legal/AWAITING-LAWYER-REVIEW.md`.

## Checked by a person before it goes in

A reader who didn't write the article:
1. Opens every source and confirms each claim says what the source says, or removes it.
2. Checks that every OpalSwift feature mentioned is live today.
3. Checks the author's style (list above) and that both languages read naturally.
4. Checks that example names and numbers are marked as made up, and nothing is presented as a real customer, quote or statistic.

Tax or legal points: the reader is told, in the author's own voice near the
start and at the end, that this is general information and they should check the
current rules themselves or with an adviser. The article is not held for the
lawyer or accountant; its claims get an item in `docs/legal/AWAITING-LAWYER-REVIEW.md`, or join one already there.

## Try it

```
node scripts/build-blog.mjs --check                          # check every article
node scripts/build-blog.mjs --now=2027-01-01T09:00:00+02:00  # build as if it were then (writes public/blog, not committed)
```
