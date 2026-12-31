/**
 * Ask OpalSwift's "app map" search: for a question, the few pages whose name or
 * wording match it best, so the assistant can say where a thing is, how it is
 * done, and offer to open that page. The map is built from the app's code
 * (_shared/app-map.ts): every admin page, the teachers' page and the pages
 * clients see, each with its parts (dialogs, forms, panels) and their words.
 * Plus the menu names this admin already sees; no studio data. No extra model
 * call: plain word matching.
 */
import { z } from "npm:zod@4.6.7";
import { APP_PAGES, type AppPage, SKIN_WORDING, type WordingGate } from "./app-map.ts";
import type { Language } from "./email-dist/i18n/languages.js";
import { resolveStudioWords, type StudioWords, withStudioWords } from "./email-dist/config/studio-words.js";
import { cardOnboardingShown } from "./email-dist/cardOnboarding.js";
import { platformPlanOpen, SETUP_FOR_SALE } from "./email-dist/platformPlan.js";
import { FEATURES } from "./email-dist/config/feature-registry.js";
import { ALWAYS_EARLY_SUBDOMAINS, isReleasedFor, RELEASES } from "./email-dist/releases.js";
import { studioDate } from "./email-dist/studioTime.js";

/** Pages passed with one question. */
export const MAX_PAGES = 4;
/** Characters of page wording per page: the best page gets more, as it is the most likely place. */
const PAGE_CHARS = 1500;
const BEST_PAGE_CHARS = 3000;

/** The pages in this admin's menu, with the names they see (the app sends them). */
export const menuSchema = z
  .array(z.object({ path: z.string().max(120), label: z.string().trim().min(1).max(80) }))
  .max(80);
export type MenuPage = z.infer<typeof menuSchema>[number];

export type PageKind = AppPage["kind"];
export type PagePart = { part: string; shared: boolean; en: string[]; he: string[] };
/** A page this admin can be told about: their menu name for it, and its parts in this business's wording. */
export type MapPage = { path: string; label: string; kind: PageKind; parts: PagePart[] };
export type FoundPart = { part: string; words: string[] };
export type FoundPage = { path: string; label: string; kind: PageKind; parts: FoundPart[] };

/** Words found in a part used on many pages count for less: the page is less likely the place. */
const SHARED_PART_WEIGHT = 0.5;

const STOP_WORDS = new Set([
  // English
  "a", "an", "and", "are", "as", "at", "be", "by", "can", "could", "do", "does", "for", "from", "get", "has", "have",
  "how", "i", "if", "in", "is", "it", "its", "me", "my", "of", "on", "or", "our", "please", "should", "so", "that", "the",
  "their", "them", "then", "there", "they", "this", "to", "want", "was", "we", "what", "when", "where", "which", "who",
  "why", "will", "with", "would", "you", "your", "find", "see", "page", "opalswift",
  // Hebrew
  "איך", "מה", "את", "של", "על", "אני", "לי", "זה", "זאת", "יש", "אפשר", "איפה", "עם", "גם", "או", "אם", "כדי", "למה",
  "אצלי", "שלי", "לא", "כן", "רוצה", "צריך", "צריכה", "אותו", "אותה", "הם", "הן", "היא", "הוא", "אנחנו", "מתי", "כל",
  "מי", "אילו", "איזה", "איזו", "האם", "יכול", "יכולה", "יכולים", "לעשות", "עושים", "אחר", "אחרת", "אחרים", "אחרות", "עוד",
  "בבקשה", "שלכם", "שלנו", "אותי", "אותם", "פה", "כאן",
]);
/** A heading, field name or button, not a long hint. */
const SHORT_LINE = 40;
/** Characters of each matching part sent first, before any part gets more. */
const PART_GLANCE_CHARS = 200;
const HEBREW_PREFIXES = "והבלמשכ";
const FINAL_LETTERS: Record<string, string> = { "כ": "ך", "מ": "ם", "נ": "ן", "פ": "ף", "צ": "ץ" };

/** Hebrew final letters as the same letter anywhere else in a word ("כסף" in "כספים"). */
const NOT_FINAL: Record<string, string> = { "ך": "כ", "ם": "מ", "ן": "נ", "ף": "פ", "ץ": "צ" };
/** Text as it is searched: lower case, Hebrew final letters as ordinary ones. */
export function searchable(text: string): string {
  return text.toLowerCase().replace(/[ךםןףץ]/g, (c) => NOT_FINAL[c]);
}
// Stop words as they are searched ("איך" is "איכ").
for (const w of [...STOP_WORDS]) STOP_WORDS.add(searchable(w));

/**
 * Hebrew without the vowel letters ו and י after a word's first letter, so a word is found in
 * its other forms: "חיבורי" and "לחבר" both match "חבר"; "כרטיסייה" matches "כרטיסיות".
 */
function skeleton(text: string): string {
  return text.replace(/([\u05d0-\u05ea])([\u05d0-\u05ea]+)/g, (_m, first: string, rest: string) => first + rest.replace(/[וי]/g, ""));
}
/** Marks a form that is looked for in the text's Hebrew skeleton. */
const SKELETON = "~";
/** Marks a form that is looked for only at the start of a word (after ו, ה, ב, ל… ). */
const WORD_START = "^";

function atWordStart(text: string, stem: string): boolean {
  for (let i = text.indexOf(stem); i !== -1; i = text.indexOf(stem, i + 1)) {
    let j = i;
    while (j > 0 && i - j < 3 && HEBREW_PREFIXES.includes(text[j - 1])) j--;
    for (let k = j; k <= i; k++) if (k === 0 || !/\p{L}/u.test(text[k - 1])) return true;
  }
  return false;
}

/** The forms of one word to look for: "classes" → "class", "והשיעורים" → "השיעורים", "שיעורים". */
export function wordForms(raw: string): string[] {
  const word = searchable(raw);
  const forms = new Set([word]);
  // "owes" → "owe" (as in "owed"), not "class" → "clas".
  if (/^[a-z]+[^s]s$/.test(word) && word.length === 4) forms.add(word.slice(0, -1));
  if (/^[a-z]+$/.test(word) && word.length > 4) {
    if (word.endsWith("ies")) forms.add(`${word.slice(0, -3)}y`);
    else if (word.endsWith("es")) forms.add(word.slice(0, -2));
    else if (word.endsWith("s")) forms.add(word.slice(0, -1));
    if (word.endsWith("ing")) forms.add(word.slice(0, -3));
    if (word.endsWith("ed")) forms.add(word.slice(0, -2));
  }
  // One prefix letter (ו, ב, ל…), then a ה after it ("והעונה" → "העונה" → "עונה").
  if (word.length >= 4 && HEBREW_PREFIXES.includes(word[0])) {
    const once = word.slice(1);
    forms.add(once);
    if (once.length >= 4 && once[0] === "ה" && word[0] !== "ה") forms.add(once.slice(1));
  }
  // Hebrew singular and plural share a stem: "עונה" / "עונות", "תשלום" / "תשלומים"; and
  // "הנחת אחים" is "הנחה".
  for (const form of [...forms]) {
    const m = form.match(/^([\u05d0-\u05ea]{2,})(ה|ת|ות|ימ|י)$/);
    if (!m) continue;
    // A short stem only at the start of a word: "עונ" is "עונות", not "לטעון".
    if (m[1].length >= 4) forms.add(m[1]);
    else if (m[1].length === 3) forms.add(WORD_START + m[1]);
    if (m[2] === "ת" || m[2] === "י") forms.add(`${m[1]}ה`);
  }
  const kept = [...forms].filter((f) => f.length >= 3 || (f === word && f.length >= 2));
  // The same forms without vowel letters, looked for in the text without them.
  for (const f of kept) {
    if (!/^[\u05d0-\u05ea]+$/.test(f)) continue; // also skips the word-start forms
    const bare = skeleton(f);
    if (bare.length >= 4 && bare !== f) kept.push(SKELETON + bare);
  }
  return kept;
}

/** The words of a question worth looking for (no "how", "the", "איך"). */
export function questionWords(text: string): string[][] {
  const words = searchable(text).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
  return [...new Set(words)].slice(0, 20).map(wordForms);
}

const SKELETONS = new Map<string, string>();
/** Whether a text (already searchable) holds one of a word's forms. */
export function matches(text: string, forms: string[]): boolean {
  for (const f of forms) {
    if (f[0] === WORD_START) {
      if (atWordStart(text, f.slice(1))) return true;
      continue;
    }
    if (f[0] !== SKELETON) {
      if (text.includes(f)) return true;
      continue;
    }
    let bare = SKELETONS.get(text);
    if (bare === undefined) {
      if (SKELETONS.size > 20_000) SKELETONS.clear();
      bare = skeleton(text);
      SKELETONS.set(text, bare);
    }
    if (bare.includes(f.slice(1))) return true;
  }
  return false;
}

/**
 * Client pages that belong to one area of the admin: shown only when that area is in this
 * admin's menu (no booking page for a studio without bookings). Other client pages always count.
 */
const CLIENT_PAGE_AREAS: [prefix: string, adminArea: string][] = [
  ["/book", "/admin/bookings"],
  ["/photos", "/admin/shop/photos"],
  ["/dashboard/portal/photo-order", "/admin/shop/photos"],
  ["/photo-order", "/admin/shop/photos"],
  ["/shop", "/admin/shop/studio"],
  ["/quote", "/admin/projects"],
  ["/pay", "/admin/projects"],
  ["/enrol", "/admin/classes"],
  ["/classes", "/admin/classes"],
  ["/trial", "/admin/classes"],
  ["/teach", "/admin/classes/teachers"],
];

function inArea(path: string, area: string): boolean {
  return path === area || path.startsWith(`${area}/`) || path.startsWith(`${area}?`);
}

/**
 * This kind of business's own words for a page's parts (the base wording for the others), with
 * what this studio calls its work (projects, jobs, ...) as its admin sees it.
 */
function inStudioWording(skin: string, page: AppPage, studioWords: StudioWords): PagePart[] {
  const own = SKIN_WORDING[skin] ?? { en: {}, he: {} };
  return page.parts.map((p) => ({
    part: p.part,
    shared: p.shared === true,
    en: p.en.map((w) => withStudioWords(own.en[w] ?? w, studioWords, "en")),
    he: p.he.map((w) => withStudioWords(own.he[w] ?? w, studioWords, "he")),
  }));
}

/**
 * The pages this admin can be told about: the admin pages in their menu, plus pages opened
 * from one of those (a person's page, the client import) under that menu name, plus the
 * teachers' page and the pages their clients see (for the areas in their menu). An admin page
 * not in the menu is left out (a feature the studio hasn't got). With no menu (an older app),
 * every page counts, admin pages named by their address. Every kind of business gets the
 * pages, in its own wording where it has one.
 */
/** Whether a hidden feature's switch is on for this studio; hidden wording is left out until then. */
export type GateOpen = (gate: WordingGate) => boolean;
const ALL_CLOSED: GateOpen = () => false;

/** Where the studio stands for new features: its "Get new features early" switch, and its address. */
export type StudioReleases = { switchOn: boolean; subdomain?: string | null; today?: string };

/**
 * The switches as this studio sees them on the live site (the same rules the app uses):
 * card set-up once CARD_ONBOARDING_LIVE, the OpalSwift plan once prices are live or the
 * plan test is on for this studio, and a new feature once the studio has its release.
 */
export function gatesFor(features: readonly string[], studio: StudioReleases = { switchOn: false }): GateOpen {
  const planOpen = platformPlanOpen(features.includes(FEATURES.platform.planTest));
  // The same rule as the app's useIsReleased: OpalSwift's own studio gets everything early.
  const own = ALWAYS_EARLY_SUBDOMAINS.has((studio.subdomain ?? "").toLowerCase());
  const early = studio.switchOn || own;
  const today = studio.today ?? studioDate();
  return (gate) => {
    switch (gate) {
      case "card_onboarding": return cardOnboardingShown(false);
      case "platform_plan": return planOpen;
      // Set-up is offered by email only while SETUP_FOR_SALE is false (owner, 23 Dec).
      case "setup_for_sale": return SETUP_FOR_SALE && planOpen;
    }
    const release = RELEASES.find((r) => `release:${r.id}` === gate);
    // An unknown id is not held back, as in the app: a typo must never hide a live feature.
    return release ? isReleasedFor(release, today, early, own) : true;
  };
}

export function pagesFor(
  skin: string,
  menu: MenuPage[] | null | undefined,
  open: GateOpen = ALL_CLOSED,
  studioWords: StudioWords = resolveStudioWords({}, skin),
): MapPage[] {
  const hasMenu = !!menu && menu.length > 0;
  const labels = new Map((menu ?? []).map((m) => [m.path, m.label]));
  const menuPaths = [...labels.keys()].map((path) => path.split("?")[0]);
  const out: MapPage[] = [];
  for (const [path, page] of Object.entries(APP_PAGES)) {
    const parts = inStudioWording(skin, { ...page, parts: page.parts.filter((p) => !p.gate || open(p.gate)) }, studioWords);
    if (parts.length === 0) continue;
    if (page.kind !== "admin") {
      const area = CLIENT_PAGE_AREAS.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`))?.[1];
      if (hasMenu && area && !menuPaths.some((p) => inArea(p, area))) continue;
      const who = page.kind === "teacher" ? "Teachers' page" : "Clients' page";
      out.push({ path, label: `${who} (${path})`, kind: page.kind, parts });
      continue;
    }
    if (!hasMenu) {
      out.push({ path, label: path, kind: "admin", parts });
      continue;
    }
    const own = labels.get(path);
    if (own) {
      out.push({ path, label: own, kind: "admin", parts });
      continue;
    }
    const parentLabel = menuParentLabel(path, labels);
    if (parentLabel) out.push({ path, label: `${parentLabel} (${path})`, kind: "admin", parts });
  }
  return out;
}

/** The studio home: every admin address starts with it, so it is no page's parent. */
const HOME_PATH = "/admin";

/**
 * The menu name of the page a sub-page is opened from (/admin/people/families → Students), or
 * undefined. Home is never a parent: a page that is not in the menu and not under a menu
 * area (once, Notifications at /admin/notifications) is left out rather than named "Home",
 * which sent people to the Home page to look for it.
 */
function menuParentLabel(path: string, labels: Map<string, string>): string | undefined {
  if (path.includes("?")) return undefined;
  for (let parent = path.slice(0, path.lastIndexOf("/")); parent.length > HOME_PATH.length; parent = parent.slice(0, parent.lastIndexOf("/"))) {
    const label = labels.get(parent);
    if (label) return label;
  }
  return undefined;
}

/**
 * The best pages for a question, best first, at most MAX_PAGES. A page scores for each
 * question word in its name (most) or its wording, rarer words counting more, words in a
 * part shared by many pages counting less. The page the admin is on is always one of them
 * (in the last place if it doesn't score among the best): a question is most often about
 * that page, which once went unanswered because it didn't (13 Dec 2026). Each page comes
 * with the parts whose words match the question first.
 */
export function findPages(
  question: string,
  language: Language,
  skin: string,
  menu: MenuPage[] | null | undefined,
  route?: string | null,
  open: GateOpen = ALL_CLOSED,
  studioWords?: StudioWords,
): FoundPage[] {
  const pages = pagesFor(skin, menu, open, studioWords).map((p) => {
    const lines = p.parts.flatMap((part, partIndex) =>
      part[language].map((word) => ({ partIndex, word, text: searchable(word), weight: part.shared ? SHARED_PART_WEIGHT : 1 })),
    );
    return { ...p, name: searchable(p.label), lines };
  });
  const words = questionWords(question);
  if (pages.length === 0) return [];

  const idf = words.map((forms) => {
    const df = pages.filter((p) => matches(p.name, forms) || p.lines.some((l) => matches(l.text, forms))).length;
    return df === 0 ? 0 : Math.log(1 + pages.length / df);
  });
  const scored = pages.map((p) => {
    let score = 0;
    words.forEach((forms, i) => {
      if (idf[i] === 0) return;
      const hits = p.lines.reduce((sum, l) => sum + (matches(l.text, forms) ? l.weight : 0), 0);
      const inName = matches(p.name, forms) ? 3 : 0;
      const inWords = hits > 0 ? Math.max(0.5, 1 + Math.log(hits) / 2) : 0;
      score += idf[i] * (inName + inWords);
    });
    // Several question words in one short line of the page, a field or a button
    // ("End Date" for "the end date of the season").
    let together = 0;
    for (const l of p.lines) {
      if (l.text.length > SHORT_LINE) continue;
      const n = words.filter((forms, i) => idf[i] > 0 && matches(l.text, forms)).length;
      if (n > together) together = n;
    }
    if (together > 1) score += 2 * (together - 1);
    if (score > 0 && route && p.path.split("?")[0] === route) score += 0.5;
    return { p, score };
  });

  const best = scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.p.path.localeCompare(b.p.path))
    .slice(0, MAX_PAGES);
  const here = currentPage(scored, route);
  if (here && !best.includes(here)) best.splice(MAX_PAGES - 1, 1, here);

  return best.map(({ p }, rank) => {
    const budget = rank === 0 ? BEST_PAGE_CHARS : PAGE_CHARS;
    // Which words to send: the parts of the page that match the question best first, and in each
    // part its best-matching lines first, to the budget. Taking matching lines in page order
    // filled the budget with the page's first parts and left out the part the question was
    // about (31 Dec 2026: "What other payment integrations can I connect to?" found the payments
    // page but never sent its provider choice, which names YPay and Takbull).
    const lineIdf = words.map((forms) => {
      const df = p.lines.filter((l) => matches(l.text, forms)).length;
      return df === 0 ? 0 : Math.log(1 + p.lines.length / df);
    });
    const lineScore = (l: { text: string }) => words.reduce((sum, forms, i) => sum + (matches(l.text, forms) ? lineIdf[i] : 0), 0);
    const partScore = p.parts.map((part, partIndex) => {
      // Each question word counts once per part, found in its lines or in the part's own name.
      const text = [searchable(part.part), ...p.lines.filter((l) => l.partIndex === partIndex).map((l) => l.text)];
      const covered = words.reduce((sum, forms, i) => sum + (text.some((t) => matches(t, forms)) ? lineIdf[i] || 1 : 0), 0);
      return covered * (part.shared ? SHARED_PART_WEIGHT : 1);
    });
    const ranked = p.lines
      .map((l, index) => ({ l, index, score: lineScore(l) }))
      .sort((a, b) => partScore[b.l.partIndex] - partScore[a.l.partIndex] || a.l.partIndex - b.l.partIndex || b.score - a.score || a.index - b.index);
    const chosen = new Set<(typeof p.lines)[number]>();
    let used = 0;
    const take = (l: (typeof p.lines)[number]) => {
      if (chosen.has(l) || used + l.word.length > budget) return;
      chosen.add(l);
      used += l.word.length + 3;
    };
    // First a short look at every part that matches: its best line and its short lines (the
    // options, fields and buttons that say what the part offers), so one long part can't
    // crowd out the others. Then the rest, best first, to the budget.
    const glance = new Map<number, number>();
    for (const { l, score } of ranked) {
      if (partScore[l.partIndex] === 0) continue;
      const spent = glance.get(l.partIndex) ?? 0;
      const first = spent === 0 && score > 0;
      if (!first && (l.text.length > SHORT_LINE || spent + l.word.length > PART_GLANCE_CHARS)) continue;
      glance.set(l.partIndex, spent + l.word.length);
      take(l);
    }
    for (const { l } of ranked) take(l);
    // Back in the page's own order, under the part each word is in.
    const parts: FoundPart[] = [];
    p.parts.forEach((part, partIndex) => {
      const kept = p.lines.filter((l) => l.partIndex === partIndex && chosen.has(l)).map((l) => l.word);
      if (kept.length > 0) parts.push({ part: part.part, words: kept });
    });
    return { path: p.path, label: p.label, kind: p.kind, parts };
  });
}

/**
 * The page the admin is on, from its address: the page at that address (the best-scoring
 * tab when several share it, as Settings' tabs do), else the page it was opened from
 * (/admin/people/<id> → /admin/people). Never Home for an address below it.
 */
function currentPage<T extends { p: { path: string }; score: number }>(scored: T[], route?: string | null): T | undefined {
  if (!route) return undefined;
  const base = (s: T) => s.p.path.split("?")[0];
  const start = route.replace(/\/+$/, "") || "/";
  for (let path = start; path; path = path.slice(0, path.lastIndexOf("/"))) {
    if (path !== start && path === HOME_PATH) return undefined;
    const found = scored.filter((s) => base(s) === path).sort((a, b) => b.score - a.score || a.p.path.localeCompare(b.p.path));
    if (found.length > 0) return found[0];
  }
  return undefined;
}

const PAGE_FOR: Record<PageKind, string> = { admin: "admin", teacher: "teachers", client: "clients" };

/** The found pages as they go to the model, after the question's own page line. */
export function pagesText(pages: FoundPage[]): string {
  if (pages.length === 0) return "";
  const body = pages
    .map((p) => {
      const lines = p.parts.map((part) => `${part.part}: ${part.words.join(" | ")}`).join("\n");
      return `<page path="${p.path}" name="${p.label.replaceAll('"', "'")}" for="${PAGE_FOR[p.kind]}">\n${lines}\n</page>`;
    })
    .join("\n");
  return `Pages of this studio's app that may be relevant, from the app's code (menu name, who uses the page, and the parts of the page, such as its dialogs and forms, with the words each shows):\n${body}\n`;
}
