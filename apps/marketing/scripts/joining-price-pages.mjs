#!/usr/bin/env node
// The running launch offer is in the page itself, not only added by a script.
//
// Bug, 30 Dec 2026: joining-price.js writes the January offer when a page opens, so anything that
// reads the page without running scripts (search engines, link previews, a browser or filter that
// blocks scripts) was told the normal prices, ₪199 a month and ₪2,388 a year, during the offer.
// At deploy time this writes the offer into every page with a price card. All dates, amounts and
// words come from public/joining-price.js. The page's normal words are kept in data-normal-*, and
// joining-price.js puts them back in the browser, so an old copy is still right after the last day.
// Pages in git stay as they are. A scheduled deploy-marketing run deploys again when the live page
// carries an offer that has ended (or lacks one that runs).
//
//   node scripts/joining-price-pages.mjs [folder]      write the offer into public/ (or <folder>)
//   node scripts/joining-price-pages.mjs --stale-on=https://opalswift.com
//        print stale=true if the live home page doesn't carry today's offer
//   node scripts/joining-price-pages.mjs --verify-live=https://opalswift.com
//        after a deploy: fail unless the live home page, unscripted, says today's prices
//   --now=2027-02-01T00:10:00+02:00                    pretend it is that time (tests)
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { htmlFiles } from "./email-off.mjs";

const PUBLIC = resolve(dirname(fileURLToPath(import.meta.url)), "../public");

/** The offer's table and words, from the same file the browser runs. */
const context = vm.createContext({});
vm.runInContext(readFileSync(join(PUBLIC, "joining-price.js"), "utf8"), context);
const { today, words, boxLines } = context.joiningOffer;

const esc = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
/** Both languages in attributes and Hebrew as the text, like every line on the site. */
const said = (t) => `data-he="${esc(t.he)}" data-en="${esc(t.en)}"`;

/** The page with the offer that runs at `now` written into it; the same page when none runs. */
export function withOffer(html, now) {
  const offer = today(now);
  if (!offer || !html.includes("data-bill-scope") || html.includes("data-offer-until=")) return html;
  const w = words(offer);
  // Every change must find its place, or the page would quietly keep the normal price.
  const change = (what, times, pattern, to) => {
    let found = 0;
    html = html.replace(pattern, (...m) => { found += 1; return to(...m); });
    if (found !== times) throw new Error(`joining-price-pages: found ${found} of ${times} ${what}`);
  };
  const cards = html.split("data-bill-scope").length - 1;
  const lines = (name) => html.split(`data-joining-line="${name}"`).length - 1;
  const heroes = lines("hero");
  const finals = lines("final");
  const faqs = html.split("data-joining-faq").length - 1;

  change("price amounts", 2 * cards,
    /(<div [^>]*data-bill-show="(?:year|month)"[^>]*><span )data-en="([^"]*)" data-he="([^"]*)">[^<]*</g,
    (_, open, en, he) => `${open}${said(w.price)} data-normal-he="${he}" data-normal-en="${en}">${esc(w.price.he)}<`);
  change("price notes", 2 * cards,
    /(<p class="bill-note" data-bill-show="(year|month)"(?: hidden)? )data-he="([^"]*)" data-en="([^"]*)">[^<]*</g,
    (_, open, bill, he, en) => {
      const note = bill === "year" ? w.yearNote : w.monthNote;
      return `${open}${said(note)} data-normal-he="${he}" data-normal-en="${en}">${esc(note.he)}<`;
    });
  const box = boxLines(w, true).map(([tag, cls, t]) => `<${tag} class="${cls}" ${said(t)}>${esc(t.he)}</${tag}>`).join("");
  change("Yearly / Monthly switches", cards, /<div class="bill-switch"(?:(?!<\/?div)[\s\S])*<\/div>/g,
    (all) => `${all}<div class="joining" data-offer-until="${offer.lastDay}">${box}</div>`);
  change("hero lines", heroes, /(<p [^>]*data-joining-line="hero") hidden([^>]*)></g,
    (_, open, rest) => `${open} data-normal-hidden ${said(w.hero)}${rest}>${esc(w.hero.he)}<`);
  change("closing lines", finals, /(<p data-joining-line="final" )data-he="([^"]*)" data-en="([^"]*)">[^<]*</g,
    (_, open, he, en) => `${open}${said(w.finalBox)} data-normal-he="${he}" data-normal-en="${en}">${esc(w.finalBox.he)}<`);
  change("FAQ answers", faqs, /<details data-joining-faq hidden>/g, () => "<details data-joining-faq data-normal-hidden>");
  return html;
}

export function writeOffer(dir, now) {
  let changed = 0;
  for (const f of htmlFiles(dir)) {
    const html = readFileSync(f, "utf8");
    const out = withOffer(html, now);
    if (out !== html) { writeFileSync(f, out); changed += 1; }
  }
  return changed;
}

/** Why a page's own text doesn't match the offer that runs at `now`, or null when it does. */
export function wrongOffer(html, now) {
  const carries = html.match(/data-offer-until="([^"]*)"/)?.[1] ?? null;
  const runs = today(now)?.lastDay ?? null;
  return carries === runs ? null : `the page carries ${carries ? `the offer until ${carries}` : "no offer"}, and ${runs ? `the offer until ${runs}` : "no offer"} runs today`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const now = arg("now") ? new Date(arg("now")) : new Date();
  const home = async (site) => {
    const res = await fetch(`${site.replace(/\/$/, "")}/?offer=${Date.now()}`, { signal: AbortSignal.timeout(20e3) });
    if (!res.ok) throw new Error(`${site} → ${res.status}`);
    return res.text();
  };
  if (arg("stale-on")) {
    // A site that can't be read now is left to the next run: deploying would not help it.
    const wrong = await home(arg("stale-on")).then((html) => wrongOffer(html, now), (e) => {
      console.log(`::warning::could not read the live prices: ${e.message}`);
      return null;
    });
    console.log(wrong ? `deploy needed: ${wrong}` : "the live page's prices match today's offer");
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `stale=${wrong ? "true" : "false"}\n`);
  } else if (arg("verify-live")) {
    let wrong;
    for (let attempt = 0; attempt < 9; attempt += 1) {
      if (attempt) await new Promise((r) => setTimeout(r, 10e3));
      wrong = await home(arg("verify-live")).then((html) => wrongOffer(html, now), (e) => e.message);
      if (!wrong) break;
    }
    if (wrong) { console.log(`::error::The live home page's own text has the wrong prices: ${wrong}`); process.exit(1); }
    console.log("the live home page's own text has today's prices");
  } else {
    const dir = resolve(process.argv.slice(2).find((a) => !a.startsWith("--")) ?? PUBLIC);
    console.log(`joining price: ${writeOffer(dir, now)} page(s) in ${dir}`);
  }
}
