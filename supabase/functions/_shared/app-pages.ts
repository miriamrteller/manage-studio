/**
 * Ask OpalSwift's "app map" search: for a question, the few admin pages whose
 * name or wording match it best, so the assistant can say where a thing is and
 * offer to open that page. Only the app's own wording (_shared/app-map.ts) and
 * the menu names this admin already sees; no studio data. No extra model call:
 * plain word matching.
 */
import { z } from "npm:zod@4.6.7";
import { APP_MAP, type AppPageWords } from "./app-map.ts";
import type { AssistantLanguage } from "./assistant.ts";

/** Pages passed with one question. */
export const MAX_PAGES = 4;
/** Characters of page wording per page, so a question costs at most ~1,500 more tokens. */
const PAGE_CHARS = 1500;

/** The pages in this admin's menu, with the names they see (the app sends them). */
export const menuSchema = z
  .array(z.object({ path: z.string().max(120), label: z.string().trim().min(1).max(80) }))
  .max(80);
export type MenuPage = z.infer<typeof menuSchema>[number];

export type FoundPage = { path: string; label: string; words: string[] };

const STOP_WORDS = new Set([
  // English
  "a", "an", "and", "are", "as", "at", "be", "by", "can", "could", "do", "does", "for", "from", "get", "has", "have",
  "how", "i", "if", "in", "is", "it", "its", "me", "my", "of", "on", "or", "our", "please", "should", "so", "that", "the",
  "their", "them", "then", "there", "they", "this", "to", "want", "was", "we", "what", "when", "where", "which", "who",
  "why", "will", "with", "would", "you", "your", "find", "see", "page", "opalswift",
  // Hebrew
  "איך", "מה", "את", "של", "על", "אני", "לי", "זה", "זאת", "יש", "אפשר", "איפה", "עם", "גם", "או", "אם", "כדי", "למה",
  "אצלי", "שלי", "לא", "כן", "רוצה", "צריך", "צריכה", "אותו", "אותה", "הם", "הן", "היא", "הוא", "אנחנו", "מתי", "כל",
]);
/** A heading, field name or button, not a long hint. */
const SHORT_LINE = 40;
const HEBREW_PREFIXES = "והבלמשכ";
const FINAL_LETTERS: Record<string, string> = { "כ": "ך", "מ": "ם", "נ": "ן", "פ": "ף", "צ": "ץ" };

/** The forms of one word to look for: "classes" → "class", "והשיעורים" → "השיעורים", "שיעורים". */
export function wordForms(word: string): string[] {
  const forms = new Set([word]);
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
  // Hebrew singular and plural share a stem: "עונה" / "עונות", "תשלום" / "תשלומים".
  for (const form of [...forms]) {
    const m = form.match(/^([\u05d0-\u05ea]{3,})(ה|ות|ים)$/);
    if (!m) continue;
    forms.add(m[1]);
    // "תשלומים" → "תשלום": the singular ends in a final letter.
    const last = m[2] !== "ה" ? FINAL_LETTERS[m[1][m[1].length - 1]] : undefined;
    if (last) forms.add(m[1].slice(0, -1) + last);
  }
  return [...forms].filter((f) => f.length >= 3 || (f === word && f.length >= 2));
}

/** The words of a question worth looking for (no "how", "the", "איך"). */
export function questionWords(text: string): string[][] {
  const words = text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
  return [...new Set(words)].slice(0, 20).map(wordForms);
}

const matches = (text: string, forms: string[]) => forms.some((f) => text.includes(f));

/**
 * The pages this admin can open: the ones in their menu, plus pages opened from one of
 * those (a person's page, the client import) under that menu name. A page the app map
 * doesn't know is left out; so is anything not in the menu (a feature the studio hasn't got).
 * With no menu (an older app) every page of this kind of business counts, named by its address.
 */
export function pagesFor(skin: string, menu: MenuPage[] | null | undefined): { path: string; label: string; words: AppPageWords }[] {
  const map = APP_MAP[skin] ?? {};
  if (!menu || menu.length === 0) return Object.entries(map).map(([path, words]) => ({ path, label: path, words }));
  const labels = new Map(menu.map((m) => [m.path, m.label]));
  const out: { path: string; label: string; words: AppPageWords }[] = [];
  for (const [path, words] of Object.entries(map)) {
    const own = labels.get(path);
    if (own) {
      out.push({ path, label: own, words });
      continue;
    }
    const parentLabel = menuParentLabel(path, labels);
    if (parentLabel) out.push({ path, label: `${parentLabel} (${path})`, words });
  }
  return out;
}

/** The studio home: every admin address starts with it, so it is no page's parent. */
const HOME_PATH = "/admin";

/**
 * The menu name of the page a sub-page is opened from (/admin/people/import → Students), or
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
 * question word in its name (most) or its wording, rarer words counting more. The page
 * the admin is on gets a small nudge, for "what is this page?".
 */
export function findPages(
  question: string,
  language: AssistantLanguage,
  skin: string,
  menu: MenuPage[] | null | undefined,
  route?: string | null,
): FoundPage[] {
  const pages = pagesFor(skin, menu).map((p) => ({
    ...p,
    name: p.label.toLowerCase(),
    texts: p.words[language].map((w) => w.toLowerCase()),
  }));
  const words = questionWords(question);
  if (pages.length === 0 || words.length === 0) return [];

  const idf = words.map((forms) => {
    const df = pages.filter((p) => matches(p.name, forms) || p.texts.some((t) => matches(t, forms))).length;
    return df === 0 ? 0 : Math.log(1 + pages.length / df);
  });
  const scored = pages.map((p) => {
    let score = 0;
    words.forEach((forms, i) => {
      if (idf[i] === 0) return;
      const hits = p.texts.filter((t) => matches(t, forms)).length;
      const inName = matches(p.name, forms) ? 3 : 0;
      const inWords = hits > 0 ? 1 + Math.log(hits) / 2 : 0;
      score += idf[i] * (inName + inWords);
    });
    // Several question words in one short line of the page, a field or a button
    // ("End Date" for "the end date of the season").
    let together = 0;
    for (const t of p.texts) {
      if (t.length > SHORT_LINE) continue;
      const n = words.filter((forms, i) => idf[i] > 0 && matches(t, forms)).length;
      if (n > together) together = n;
    }
    if (together > 1) score += 2 * (together - 1);
    if (score > 0 && route && p.path.split("?")[0] === route) score += 0.5;
    return { p, score };
  });

  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.p.path.localeCompare(b.p.path))
    .slice(0, MAX_PAGES)
    .map(({ p }) => {
      // The words that match the question first, then the page's other words in order, to the budget.
      const all = p.words[language];
      const hit = all.filter((_, i) => words.some((forms) => matches(p.texts[i], forms)));
      const rest = all.filter((w) => !hit.includes(w));
      const chosen: string[] = [];
      let used = 0;
      for (const w of [...hit, ...rest]) {
        if (used + w.length > PAGE_CHARS) continue;
        chosen.push(w);
        used += w.length + 3;
      }
      return { path: p.path, label: p.label, words: chosen };
    });
}

/** The found pages as they go to the model, after the question's own page line. */
export function pagesText(pages: FoundPage[]): string {
  if (pages.length === 0) return "";
  const body = pages
    .map((p) => `<page path="${p.path}" name="${p.label.replaceAll('"', "'")}">\n${p.words.join(" | ")}\n</page>`)
    .join("\n");
  return `Pages of this studio's app that may be relevant (menu name, and the words shown on each page):\n${body}\n`;
}
