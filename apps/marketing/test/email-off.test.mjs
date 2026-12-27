// Bug: Search Console "Not found (404)", Dec 2026. Cloudflare's email
// obfuscation rewrote every address on opalswift.com into a link to
// /cdn-cgi/l/email-protection, which answers 404. The deploy now wraps every
// page's body in <!--email_off--> ... <!--/email_off-->.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readPosts, duePosts, write, PUBLIC } from "../scripts/build-blog.mjs";
import { emailOff, wrapAll, htmlFiles, OPEN, CLOSE } from "../scripts/email-off.mjs";

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[a-z]{2,}/g;
const WORKFLOW = fileURLToPath(new URL("../../../.github/workflows/deploy-marketing.yml", import.meta.url));

test("bug: Cloudflare email links answer 404 (Search Console Dec 2026): every address on the deployed site is inside email_off", () => {
  const site = mkdtempSync(join(tmpdir(), "site-"));
  try {
    cpSync(PUBLIC, site, { recursive: true });
    write(duePosts(readPosts(), new Date("2100-01-01T00:00:00Z")), site);
    wrapAll(site);
    const outside = [];
    for (const f of htmlFiles(site)) {
      const html = readFileSync(f, "utf8");
      const body = html.slice(html.search(/<body\b/i));
      const unshielded = body.replace(/<!--email_off-->[\s\S]*?<!--\/email_off-->/g, "");
      for (const m of unshielded.match(EMAIL) ?? []) outside.push(`${f.slice(site.length)}: ${m}`);
    }
    assert.deepEqual(outside, []);
  } finally { rmSync(site, { recursive: true, force: true }); }
});

test("email_off wraps the body once and keeps the page", () => {
  const page = '<html><head><title>x</title></head><body dir="rtl">\n<a href="mailto:a@b.com">a@b.com</a>\n</body></html>';
  const once = emailOff(page);
  assert.equal(emailOff(once), once, "running it twice changes nothing");
  assert.equal(once.replace(`\n${OPEN}`, "").replace(`${CLOSE}\n`, ""), page);
  assert.ok(once.indexOf(OPEN) > once.indexOf("<body") && once.indexOf(CLOSE) < once.indexOf("</body>"));
});

test("the deploy wraps the pages after building the blog and before uploading", () => {
  const wf = readFileSync(WORKFLOW, "utf8");
  const blog = wf.indexOf("node scripts/build-blog.mjs\n");
  const off = wf.indexOf("node scripts/email-off.mjs");
  const deploy = wf.indexOf("wrangler pages deploy public");
  assert.ok(blog > 0 && off > blog && deploy > off, "email-off.mjs runs between the blog build and wrangler pages deploy");
});
