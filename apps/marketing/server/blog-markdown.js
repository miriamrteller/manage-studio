// Turns an app post's Markdown into the article's HTML, the way the blog app's
// brief describes: tables in a sideways-scrolling box, "> [!TIP]"-style boxes,
// "stats" and "chart" blocks, ids on every H2, lazy pictures, YouTube as a
// thumbnail. Raw HTML inside the Markdown is cleaned (no scripts, no event
// handlers, no frames, no javascript: links), and the pages also send a
// Content-Security-Policy that runs only our own script, so a post can never
// run code on opalswift.com.
import { Marked } from "marked";
import { markdownEmailLinks } from "../../../packages/shared/src/markdownEmailLinks.ts";

const TABLE_NAME = { en: "Table, scrolls sideways", he: "טבלה, אפשר לגלול לצדדים" };
/** A table in its sideways-scrolling box: the keyboard can scroll it, and an empty corner isn't read as a heading. */
export function tableBox(table, lang) {
  const name = TABLE_NAME[lang] ?? TABLE_NAME.en;
  return `<div class="tw" role="group" tabindex="0" aria-label="${name}">${table.replace(/<th([^>]*)>\s*<\/th>/g, "<td$1></td>").replace(/<th>/g, '<th scope="col">')}</div>`;
}

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const CALLOUTS = {
  SUMMARY: { cls: "sum", he: "עיקרי הדברים", en: "Key takeaways" },
  TIP: { cls: "tip", he: "טיפ", en: "Tip" },
  NOTE: { cls: "note", he: "כדאי לדעת", en: "Good to know" },
  WARNING: { cls: "warn", he: "שימו לב", en: "Watch out" },
  IMPORTANT: { cls: "imp", he: "חשוב", en: "Important" },
  CAUTION: { cls: "caution", he: "זהירות", en: "Careful" },
};
const SOURCE_HEADINGS = /^(sources|מקורות)$/i;

/** An id for a heading, from its text (letters in any language, digits, hyphens). */
export function headingId(text, used) {
  const base = String(text).toLowerCase().replace(/<[^>]*>/g, "").replace(/&[a-z#0-9]+;/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "").trim().replace(/\s+/g, "-").slice(0, 80) || "section";
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  used.add(id);
  return id;
}

const SAFE_URL = /^(https?:|mailto:|\/|#)/i;
const safeUrl = (u) => (SAFE_URL.test(String(u ?? "").trim()) ? String(u).trim() : "");

/** A YouTube video id from a watch, short or embed address. */
export function youtubeId(url) {
  const m = /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/.exec(String(url));
  return m ? m[1] : null;
}
export const youtubeBox = (id, title) =>
  `<button type="button" class="yt" data-yt="${id}" aria-label="${esc(title || "YouTube")}"><img src="https://i.ytimg.com/vi_webp/${id}/maxresdefault.webp" alt="${esc(title || "YouTube")}" loading="lazy" decoding="async" width="1280" height="720"><span class="play" aria-hidden="true"></span></button>`;

/**
 * Cleans raw HTML: drops elements that run code or load other pages, event
 * handlers, javascript:/data: links and srcdoc. YouTube frames become a thumbnail.
 */
export function cleanHtml(html, alt = "") {
  let s = String(html ?? "");
  s = s.replace(/<iframe\b[^>]*\bsrc\s*=\s*["']?([^"' >]+)[^>]*>(?:[\s\S]*?<\/iframe>)?/gi, (_, src) => {
    const id = youtubeId(src);
    return id ? youtubeBox(id, alt) : "";
  });
  s = s.replace(/<(script|iframe|object|embed|frame|frameset|applet|form|base|meta|link|noscript|template|svg|math)\b[\s\S]*?(<\/\1\s*>|$)/gi, "");
  s = s.replace(/<\/?(script|iframe|object|embed|frame|frameset|applet|form|input|button|textarea|select|base|meta|link|noscript|template|svg|math)\b[^>]*>/gi, "");
  s = s.replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  s = s.replace(/\s+(srcdoc|formaction)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  s = s.replace(/\s(href|src|action|xlink:href|poster|background)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi, (m, attr, _v, a, b, c) => {
    const url = (a ?? b ?? c ?? "").replace(/[\u0000-\u0020]/g, "");
    return /^(javascript|vbscript|data):/i.test(url) ? "" : m;
  });
  s = s.replace(/expression\s*\(|url\s*\(\s*["']?\s*javascript:/gi, "");
  s = s.replace(/<img\b(?![^>]*\bloading=)/gi, '<img loading="lazy" decoding="async"');
  return s;
}

function numberText(value, unit) {
  const n = Number(value);
  const shown = Number.isFinite(n) ? n.toLocaleString("en-US") : esc(value);
  if (!unit) return shown;
  if (/^[₪$€£¥]$/.test(unit)) return `${unit}${shown}`;
  if (unit === "%") return `${shown}%`;
  return `${shown} ${esc(unit)}`;
}

function source(o, lang) {
  if (!o.source) return "";
  const label = lang === "he" ? "מקור" : "Source";
  const url = safeUrl(o.source_url);
  return `<p class="src">${label}: ${url ? `<a href="${esc(url)}" rel="noopener">${esc(o.source)}</a>` : esc(o.source)}</p>`;
}

export function statsBlock(text, lang) {
  let o;
  try { o = JSON.parse(text); } catch { return ""; }
  const items = Array.isArray(o?.items) ? o.items.slice(0, 4) : [];
  if (!items.length) return "";
  return `<div class="stats">${items.map((i) => {
    const n = Number(i.value);
    const v = Number.isFinite(n) ? n : null;
    return `<div class="stat"><b><bdi>${esc(i.prefix ?? "")}<span class="num"${v !== null ? ` data-to="${v}"` : ""}>${v !== null ? v.toLocaleString("en-US") : esc(i.value)}</span>${esc(i.suffix ?? "")}</bdi></b><span>${esc(i.label ?? "")}</span></div>`;
  }).join("")}</div>${source(o, lang)}`;
}

export function chartBlock(text, lang) {
  let o;
  try { o = JSON.parse(text); } catch { return ""; }
  const bars = Array.isArray(o?.bars) ? o.bars.filter((b) => Number.isFinite(Number(b.value))) : [];
  if (!bars.length) return "";
  const max = Math.max(...bars.map((b) => Math.abs(Number(b.value)))) || 1;
  return `<figure class="chart">${o.title ? `<figcaption>${esc(o.title)}</figcaption>` : ""}${bars.map((b) => {
    const pct = Math.round((Math.abs(Number(b.value)) / max) * 1000) / 10;
    return `<div class="row"><span class="l">${esc(b.label)}</span><span class="track"><span class="fill" style="width:${pct}%"></span></span><bdi class="v">${numberText(b.value, o.unit)}</bdi></div>`;
  }).join("")}${source(o, lang)}</figure>`;
}

/** Markdown → { html, h2s } for one article. */
export function renderArticle(markdown, { lang = "he", title = "" } = {}) {
  const used = new Set();
  const h2s = [];
  const md = new Marked({ gfm: true, async: false }, markdownEmailLinks);
  md.use({
    renderer: {
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens);
        const level = Math.min(Math.max(depth, 2), 4); // the post title is the only H1
        if (level !== 2) return `<h${level}>${inner}</h${level}>\n`;
        const text = inner.replace(/<[^>]*>/g, "");
        const id = headingId(text, used);
        if (!SOURCE_HEADINGS.test(text.trim())) h2s.push({ id, text });
        return `<h2 id="${id}">${inner}</h2>\n`;
      },
      blockquote({ tokens }) {
        const first = tokens[0];
        const m = first && first.type === "paragraph" ? /^\[!([A-Z]+)\][ \t]*\n?/.exec(first.raw) : null;
        const kind = m && CALLOUTS[m[1]];
        if (!kind) return `<blockquote class="pull">\n${this.parser.parse(tokens)}</blockquote>\n`;
        const rest = first.raw.slice(m[0].length).trim();
        const body = (rest ? md.parse(rest) : "") + this.parser.parse(tokens.slice(1));
        return `<aside class="box ${kind.cls}"><p class="lbl">${kind[lang] ?? kind.en}</p>${body}</aside>\n`;
      },
      code({ text, lang: info }) {
        const k = String(info ?? "").trim().toLowerCase();
        if (k === "stats") return statsBlock(text, lang);
        if (k === "chart") return chartBlock(text, lang);
        return `<pre dir="ltr"><code>${esc(text)}</code></pre>\n`;
      },
      table(token) {
        const head = token.header.map((c) => `<th>${this.parser.parseInline(c.tokens)}</th>`).join("");
        const rows = token.rows.map((r) => `<tr>${r.map((c) => `<td>${this.parser.parseInline(c.tokens)}</td>`).join("")}</tr>`).join("\n");
        return `${tableBox(`<table><thead><tr>${head}</tr></thead><tbody>\n${rows}\n</tbody></table>`, lang)}\n`;
      },
      image({ href, title: t, text }) {
        const src = safeUrl(href);
        if (!src) return "";
        const id = youtubeId(src);
        if (id) return youtubeBox(id, text || title);
        return `<img src="${esc(src)}" alt="${esc(text || title)}"${t ? ` title="${esc(t)}"` : ""} loading="lazy" decoding="async">`;
      },
      link({ href, title: t, tokens }) {
        const url = safeUrl(href);
        const inner = this.parser.parseInline(tokens);
        if (!url) return inner;
        const ext = /^https?:/i.test(url) && !/^https:\/\/(www\.)?opalswift\.com/i.test(url);
        return `<a href="${esc(url)}"${t ? ` title="${esc(t)}"` : ""}${ext ? ' rel="noopener"' : ""}>${inner}</a>`;
      },
      html({ text }) {
        return cleanHtml(text, title);
      },
    },
  });
  const html = md.parse(String(markdown ?? ""));
  return { html, h2s };
}

/** "In this article" box, before the first H2, when there are 4 or more. */
export function withContents(html, h2s, lang) {
  if (h2s.length < 4) return html;
  const label = lang === "he" ? "במאמר הזה" : "In this article";
  const box = `<nav class="toc" aria-label="${label}"><p class="lbl">${label}</p><ol>${h2s.map((h) => `<li><a href="#${h.id}">${esc(h.text)}</a></li>`).join("")}</ol></nav>\n`;
  const at = html.indexOf("<h2");
  return at < 0 ? html : html.slice(0, at) + box + html.slice(at);
}
