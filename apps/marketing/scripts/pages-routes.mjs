// How Cloudflare Pages answers an address on opalswift.com, worked out from the
// files in a built site folder, so tests can check that every address we give
// Google (links, canonical, hreflang, og:url, sitemap) is served as it is,
// with no redirect and no 404.
//
// Rules (auto-trailing-slash, the default):
// https://developers.cloudflare.com/workers/static-assets/routing/advanced/html-handling
// https://developers.cloudflare.com/pages/configuration/serving-pages/
//   /file        200 from file.html          /file.html, /file/   → redirect /file
//   /folder/     200 from folder/index.html  /folder, /folder/index.html → redirect /folder/
//   _redirects entries are redirects. Anything else is a 404 here, so the check reports it.
//   (Live, the nearest 404.html above the address answers with a real 404: public/try/ has one.
//   Elsewhere there is none, and Pages answers with the home page.)
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

export const SITE = "https://opalswift.com";

function isFile(root, p) {
  const f = join(root, p);
  return existsSync(f) && statSync(f).isFile();
}

/** "200", "redirect <to>" or "404" for a site path such as /blog/x. */
export function route(root, path) {
  const rules = existsSync(join(root, "_redirects"))
    ? readFileSync(join(root, "_redirects"), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => l.split(/\s+/))
    : [];
  for (const [from, to] of rules) if (from === path) return `redirect ${to}`;
  if (path === "/") return isFile(root, "index.html") ? "200" : "404";
  if (/\/index\.html$/.test(path) && isFile(root, path)) return `redirect ${path.replace(/index\.html$/, "")}`;
  if (path.endsWith(".html") && isFile(root, path)) return `redirect ${path.slice(0, -5)}`;
  if (path.endsWith("/")) {
    if (isFile(root, `${path}index.html`)) return "200";
    if (isFile(root, `${path.slice(0, -1)}.html`)) return `redirect ${path.slice(0, -1)}`;
    return "404";
  }
  if (isFile(root, `${path}.html`)) return "200";
  if (isFile(root, `${path}/index.html`)) return `redirect ${path}/`;
  if (isFile(root, path)) return "200";
  return "404";
}

/** The address a built file is served at: blog.html → /blog, index.html → /. */
export function servedAt(rel) {
  if (rel === "index.html") return "/";
  if (rel.endsWith("/index.html")) return `/${rel.slice(0, -10)}`;
  return `/${rel.replace(/\.html$/, "")}`;
}

function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

/**
 * Every address on the site that isn't served as it is: [{ from, ref, kind, answer }].
 * Checks links (href, src, action) in HTML and JS, canonical/hreflang/og:url,
 * JSON-LD urls and the sitemap; external hosts, /api/ and in-page anchors are skipped.
 * Also: a page's canonical, where it has one, must be its own address, and the
 * sitemap must not list a page whose canonical points elsewhere.
 */
export function addressProblems(root) {
  const problems = [];
  const check = (from, ref, kind) => {
    let path = ref.trim();
    if (path.startsWith(SITE)) path = path.slice(SITE.length) || "/";
    else if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\$\{|\{)/i.test(path) || !path) return;
    path = path.split("#")[0].split("?")[0];
    if (!path || path.startsWith("/api/")) return;
    if (!path.startsWith("/")) {
      // a relative link resolves against the page's own folder
      const dir = servedAt(from).replace(/[^/]*$/, "");
      path = new URL(path, `${SITE}${dir}`).pathname;
    }
    const answer = route(root, path);
    if (answer !== "200") problems.push({ from, ref, kind, answer });
  };
  const canonicals = new Map();
  for (const file of walk(root)) {
    const rel = relative(root, file).split("\\").join("/");
    if (!/\.(html|js)$/.test(rel)) continue;
    // The "Try it" example studios are the app's own build (scripts/build-try.mjs).
    if (rel.startsWith("try/")) continue;
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/\s(?:href|src|action)=["']([^"']*)["']/g)) check(rel, m[1], "link");
    for (const m of text.matchAll(/<meta property="og:url" content="([^"]+)"/g)) check(rel, m[1], "og:url");
    for (const m of text.matchAll(/"(?:url|mainEntityOfPage|@id)":"(https:\/\/opalswift\.com[^"]*)"/g)) check(rel, m[1], "json-ld");
    const c = text.match(/<link rel="canonical" href="([^"]+)"/);
    if (rel.endsWith(".html") && c) {
      canonicals.set(rel, c[1]);
      if (c[1] !== `${SITE}${servedAt(rel)}`) problems.push({ from: rel, ref: c[1], kind: "canonical", answer: `page is served at ${servedAt(rel)}` });
    }
  }
  if (existsSync(join(root, "sitemap.xml"))) {
    const canonicalAt = new Map([...canonicals].map(([rel, c]) => [`${SITE}${servedAt(rel)}`, c]));
    for (const m of readFileSync(join(root, "sitemap.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)) {
      check("sitemap.xml", m[1], "sitemap");
      const c = canonicalAt.get(m[1]);
      if (c && c !== m[1]) problems.push({ from: "sitemap.xml", ref: m[1], kind: "sitemap", answer: `the page's canonical is ${c}` });
    }
  }
  return problems;
}
