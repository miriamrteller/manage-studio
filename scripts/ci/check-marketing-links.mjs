#!/usr/bin/env node
// Checks the static marketing site (apps/marketing/public): every local
// href/src/action/url() in every HTML or JS file must point to a file that
// exists (error). A "page.html#anchor" or url(#id) whose id is not on that
// page is a warning only: the live site already has a few, and fixing content
// is a separate change. External links, mailto:/tel:, data: and /api/*
// (Pages Functions) are skipped. A dead link (href="#" or href="") is an
// error: every button must go somewhere. The blog's two front pages (/blog,
// /en/blog) are built at deploy time from blog/posts (scripts/build-blog.mjs),
// so links to them count as present once an article is in the repo. An article's own address
// (/blog/<name>) counts when that article is in the repo; that it is already live is checked
// by apps/marketing/test/reading-links.test.mjs.
//
//   node scripts/ci/check-marketing-links.mjs apps/marketing/public
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, dirname, resolve, relative, extname } from "node:path";

const root = resolve(process.argv[2] ?? "apps/marketing/public");
if (!existsSync(join(root, "index.html"))) {
  console.error(`::error::${root}/index.html is missing`);
  process.exit(1);
}

const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    // try/: the "Try it" example studios, the app's own build (apps/marketing/scripts/build-try.mjs).
    if (statSync(p).isDirectory()) { if (!(dir === root && name === 'try')) walk(p); }
    else files.push(p);
  }
})(root);

const idsCache = new Map();
function idsOf(file) {
  if (!idsCache.has(file)) {
    const html = readFileSync(file, "utf8");
    idsCache.set(file, new Set([...html.matchAll(/\sid=["']([^"']+)["']/g)].map((m) => m[1])));
  }
  return idsCache.get(file);
}

const skip = /^(?:[a-z][a-z0-9+.-]*:|\/\/|\/api\/|\$\{|\{)/i;
const postsDir = join(root, "..", "blog", "posts");
const blogBuilt = existsSync(postsDir) && readdirSync(postsDir).some((d) => statSync(join(postsDir, d)).isDirectory());
const BLOG_FRONT = new Set(["/blog", "/en/blog"]);
const isArticle = (path) => {
  const slug = path.match(/^(?:\/en)?\/blog\/([\w-]+)$/)?.[1];
  return !!slug && existsSync(join(postsDir, slug, "he.md"));
};
const problems = [];
const warnings = [];

for (const file of files.filter((f) => [".html", ".js", ".css"].includes(extname(f)))) {
  const text = readFileSync(file, "utf8");
  const refs = [
    ...text.matchAll(/\s(?:href|src|action)=["']([^"']*)["']/g),
    ...text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g),
  ].map((m) => m[1].trim());
  for (const m of text.matchAll(/\shref=(["'])(#?)\1/g)) {
    const line = text.slice(0, m.index).split("\n").length;
    problems.push(`${relative(root, file)}:${line}: dead link href="${m[2]}" (point it somewhere real)`);
  }
  // Pages that live at a page address (html, and the js that writes html) must link to the
  // site's own files from the root ("/joining-price.js", not "joining-price.js"). A relative
  // link resolves against the address in the browser, so on an address with no page behind it
  // (opalswift.com/en/, served the home page) the browser asked for /en/joining-price.js, got
  // the page back and showed old prices (27 Dec 2026). CSS url() is relative to the CSS file,
  // which is fine.
  if (extname(file) !== ".css") {
    const assigned = [...text.matchAll(/(?<=[\w)\]])\.(?:href|src)\s*=\s*["']([^"']*)["']/g)].map((m) => m[1].trim());
    for (const ref of [...refs, ...assigned]) {
      if (!ref || skip.test(ref) || /^(?:\/|#|\?)/.test(ref)) continue;
      problems.push(`${relative(root, file)}: "${ref}" is relative; write "/${ref}" so it works from any address`);
    }
  }
  for (const ref of refs) {
    if (!ref || skip.test(ref)) continue;
    const [pathPart, hash] = ref.split("#");
    const clean = pathPart.split("?")[0];
    if (blogBuilt && (BLOG_FRONT.has(clean) || isArticle(clean))) continue;
    const target = clean
      ? clean.startsWith("/")
        ? join(root, clean)
        : resolve(dirname(file), clean)
      : file;
    const where = relative(root, file);
    let resolved = target;
    // Pages serves /page as /page.html, ahead of a page/ folder (blog.html next to blog/)
    if (!/\.[a-z0-9]+$/i.test(target) && existsSync(`${target}.html`)) resolved = `${target}.html`;
    else if (existsSync(target) && statSync(target).isDirectory()) resolved = join(target, "index.html");
    if (!existsSync(resolved)) {
      problems.push(`${where}: "${ref}" → no such file`);
      continue;
    }
    if (hash && extname(resolved) === ".html" && extname(file) === ".html" && !idsOf(resolved).has(decodeURIComponent(hash))) {
      warnings.push(`${where}: "${ref}" → no id="${hash}" on ${relative(root, resolved)}`);
    }
  }
}

for (const w of new Set(warnings)) console.log(`::warning::${w}`);
if (problems.length) {
  for (const p of problems) console.error(`::error::${p}`);
  console.error(`${problems.length} broken link(s) in ${relative(process.cwd(), root) || "."}`);
  process.exit(1);
}
console.log(`marketing links OK: ${files.length} files checked, ${new Set(warnings).size} anchor warning(s)`);
