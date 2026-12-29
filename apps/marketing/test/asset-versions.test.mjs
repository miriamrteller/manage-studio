// Bug, 29 Dec 2026: after a price change went live, a browser that had opened opalswift.com
// before it still ran its saved joining-price.js and showed the old lines. The deploy now puts
// each script's and stylesheet's fingerprint in its address, so a changed file is always fetched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readPosts, duePosts, write, PUBLIC } from "../scripts/build-blog.mjs";
import { htmlFiles } from "../scripts/email-off.mjs";
import { versionAll } from "../scripts/asset-versions.mjs";

const WORKFLOW = fileURLToPath(new URL("../../../.github/workflows/deploy-marketing.yml", import.meta.url));

function withSite(run) {
  const site = mkdtempSync(join(tmpdir(), "site-"));
  try {
    cpSync(PUBLIC, site, { recursive: true });
    write(duePosts(readPosts(), new Date("2100-01-01T00:00:00Z")), site);
    run(site);
  } finally { rmSync(site, { recursive: true, force: true }); }
}

test("bug: old prices stayed for returning visitors (29 Dec 2026): every page asks for each script and style by its fingerprint", () => {
  withSite((site) => {
    versionAll(site);
    const plain = [];
    for (const f of htmlFiles(site)) {
      for (const m of readFileSync(f, "utf8").match(/\b(?:src|href)="\/[\w./-]+\.(?:js|css)"/g) ?? []) plain.push(`${f.slice(site.length)}: ${m}`);
    }
    assert.deepEqual(plain, []);
    assert.match(readFileSync(join(site, "index.html"), "utf8"), /src="\/joining-price\.js\?v=[0-9a-f]{10}"/);
  });
});

test("a changed file gets a new address, the others keep theirs, and running it twice changes nothing", () => {
  withSite((site) => {
    const page = join(site, "index.html");
    const address = (name) => readFileSync(page, "utf8").match(new RegExp(`/${name}\\.js\\?v=[0-9a-f]+`))[0];
    versionAll(site);
    const once = readFileSync(page, "utf8");
    versionAll(site);
    assert.equal(readFileSync(page, "utf8"), once);
    const before = { price: address("joining-price"), other: address("price-switch") };
    appendFileSync(join(site, "joining-price.js"), "\n// a new price\n");
    versionAll(site);
    assert.notEqual(address("joining-price"), before.price);
    assert.equal(address("price-switch"), before.other);
  });
});

test("the deploy does this after every page and script is built, and before uploading", () => {
  const wf = readFileSync(WORKFLOW, "utf8");
  const step = wf.indexOf("node scripts/asset-versions.mjs");
  assert.ok(step > wf.indexOf("node scripts/build-blog.mjs\n") && step > wf.indexOf("node scripts/build-try.mjs\n"));
  assert.ok(step > 0 && step < wf.indexOf("wrangler pages deploy public"));
});
