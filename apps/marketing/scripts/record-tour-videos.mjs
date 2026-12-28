#!/usr/bin/env node
/**
 * Records the short tour videos shown on field pages (public/try-video/, used by try.js).
 *
 * Each video is the example studio's own 1-minute tour (apps/web/src/demo/tour), played
 * by a browser and filmed, with the step written along the top in the page's language.
 * No people appear: only the app's screens with made-up data.
 *
 *   node scripts/build-try.mjs              first: build the example studios into public/try/
 *   node scripts/record-tour-videos.mjs     then: record every tour in English and Hebrew
 *   node scripts/record-tour-videos.mjs dance he     one example, one language
 *   node scripts/record-tour-videos.mjs --if-changed only replace a video whose screens changed
 *
 * --if-changed (the weekly run, .github/workflows/tour-videos.yml): each tour step's screen is
 * kept as a tiny grey thumbnail in signatures.json. A video is replaced only when a step was
 * added or removed, or a step's screen looks different (more than a date or two), so small
 * timing differences between recordings don't produce new files every week.
 *
 * Needs ffmpeg, and Playwright's Chromium (pnpm a11y:install at the repo root).
 * For each example and language it writes:
 *   tour-<id>-<lang>-full.mp4   960×600, about 20 seconds, silent, well under 1 MB
 *   tour-<id>-<lang>-small.mp4  640×400 for phones
 *   tour-<id>-<lang>.jpg        the still shown before it plays, and to people who ask for less motion
 */
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, existsSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, '..', 'public');
const outDir = join(pub, 'try-video');
const { chromium } = createRequire(join(here, '..', '..', 'web', 'package.json'))('playwright');

const WIDTH = 960;
const HEIGHT = 600;
const SECONDS = 20;
/**
 * Mean difference (0–1) between two thumbnails of a step. One step caught while its page was
 * still loading differs by up to about 0.07 between recordings of the same screens, so a
 * video is replaced when one step differs by more than BIG, or two or more by more than SOME.
 */
const SOME = 0.04;
const BIG = 0.12;
const SIG_FILE = join(outDir, 'signatures.json');

/** A step's screen as a 48×30 grey thumbnail, base64. */
function signature(png) {
  return execFileSync('ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-vf', 'scale=48:30,format=gray', '-f', 'rawvideo', 'pipe:1'], { input: png }).toString('base64');
}

/** How much each step's screen changed (0–1), or null when steps were added or removed. */
function changes(before, after) {
  if (!before || before.length !== after.length) return null;
  return after.map((sig, i) => {
    const a = Buffer.from(before[i], 'base64');
    const b = Buffer.from(sig, 'base64');
    if (a.length !== b.length) return 1;
    let sum = 0;
    for (let j = 0; j < a.length; j++) sum += Math.abs(a[j] - b[j]);
    return sum / a.length / 255;
  });
}

/** The caption for each of the 4 steps, then for the end. */
const CAPTIONS = {
  dance: {
    en: ['the studio adds a class', 'a parent enrols', 'the parent pays', 'paid, and on the class list'],
    he: ['הסטודיו מוסיף חוג', 'הורה רושם/ת', 'ההורה משלם/ת', 'שולם, ומופיע ברשימת החוג'],
  },
  photographer: {
    en: ['the photographer sends a quote', 'the client accepts', 'the client pays the deposit', 'paid, and in the studio’s diary'],
    he: ['הצלם/ת שולח/ת הצעת מחיר', 'הלקוח/ה מאשר/ת', 'הלקוח/ה משלם/ת מקדמה', 'שולם, ומופיע ביומן של הסטודיו'],
  },
  appointments: {
    en: ['the studio adds a treatment', 'the client books', 'the client pays', 'paid, and in the studio’s diary'],
    he: ['הסטודיו מוסיף טיפול', 'הלקוח/ה קובע/ת תור', 'הלקוח/ה משלם/ת', 'שולם, ומופיע ביומן של הסטודיו'],
  },
  therapist: {
    en: ['the therapist adds a session', 'the client books', 'the client pays', 'paid, and in the therapist’s diary'],
    he: ['המטפל/ת מוסיף/ה פגישה', 'המטופל/ת קובע/ת', 'המטופל/ת משלם/ת', 'שולם, ומופיע ביומן של המטפל/ת'],
  },
  trainer: {
    en: ['the trainer adds a session', 'the client books', 'the client pays', 'paid, and in the trainer’s diary'],
    he: ['המאמן/ת מוסיף/ה אימון', 'המתאמן/ת קובע/ת', 'המתאמן/ת משלם/ת', 'שולם, ומופיע ביומן של המאמן/ת'],
  },
};
const END = { en: 'Added, booked, paid', he: 'נוסף, נקבע, שולם' };
const STEP = { en: (n, t) => `Step ${n} of 4: ${t}`, he: (n, t) => `שלב ${n} מתוך 4: ${t}` };

function captions(id, lang) {
  return [...CAPTIONS[id][lang].map((t, i) => STEP[lang](i + 1, t)), END[lang]];
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
function serve() {
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    const file = join(pub, path);
    if (!file.startsWith(pub) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

/** Plays the tour, pressing what it lights up, and films it. Returns the webm file and each step's signature. */
async function film(base, id, lang) {
  const dir = mkdtempSync(join(tmpdir(), 'tour-'));
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: WIDTH, height: HEIGHT },
    recordVideo: { dir, size: { width: WIDTH, height: HEIGHT } },
  });
  const page = await context.newPage();
  await page.goto(`${base}/try/${id}/index.html?lang=${lang}&tour=1#/admin`);
  await page.waitForTimeout(3000);
  await page.evaluate((caps) => {
    const bar = document.createElement('div');
    bar.dir = document.documentElement.dir || 'ltr';
    bar.style.cssText =
      'position:fixed;inset:0 0 auto 0;height:46px;z-index:2147483647;pointer-events:none;background:#14342f;color:#fff;font:700 24px/46px Rubik,Arial,sans-serif;text-align:center';
    document.body.appendChild(bar);
    setInterval(() => {
      const count = document.querySelector('.demo-tour__count');
      if (!count) return;
      const n = count.textContent.match(/\d/);
      bar.textContent = n ? caps[Number(n[0]) - 1] : caps[4];
    }, 100);
  }, captions(id, lang));

  let finished = false;
  let lastTip = '';
  const signatures = [];
  for (let i = 0; i < 40 && !finished; i++) {
    finished = /finished|הסתיים/.test((await page.locator('.demo-tour__count').textContent().catch(() => '')) ?? '');
    if (finished) {
      await page.waitForTimeout(2500);
      break;
    }
    const tip = (await page.locator('.demo-tour__tip').textContent().catch(() => '')) ?? '';
    await page.waitForTimeout(900);
    if (tip !== lastTip) {
      lastTip = tip;
      signatures.push(signature(await page.screenshot()));
    }
    const ring = await page.locator('.demo-tour__ring').boundingBox().catch(() => null);
    const next = page.locator('.demo-tour__primary');
    if (ring && !(await next.count())) {
      const x = ring.x + ring.width / 2;
      const y = ring.y + ring.height / 2;
      await page.mouse.move(x, y, { steps: 8 });
      await page.mouse.click(x, y);
    } else if (await next.count()) {
      // Let the last step show what was paid before finishing.
      if (/Finish|סיום/.test(await next.first().textContent())) await page.waitForTimeout(2600);
      await next.first().click({ timeout: 5000 }).catch(() => {});
    }
    await page.waitForTimeout(1100);
  }
  await context.close();
  await browser.close();
  if (!finished) throw new Error(`${id} ${lang}: the tour did not reach its end`);
  return { webm: join(dir, readdirSync(dir).find((f) => f.endsWith('.webm'))), signatures };
}

function encode(webm, id, lang) {
  const duration = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', webm]).toString());
  const skip = 3.3; // the example studio opening
  const length = duration - skip - 0.3;
  const speed = SECONDS / length;
  for (const [tag, w, h, crf] of [['full', WIDTH, HEIGHT, 30], ['small', 640, 400, 32]]) {
    execFileSync('ffmpeg', [
      '-v', 'error', '-y', '-ss', String(skip), '-t', String(length), '-i', webm, '-an',
      '-vf', `setpts=${speed}*PTS,fps=20,scale=${w}:${h}:flags=lanczos,format=yuv420p`,
      '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-profile:v', 'high', '-movflags', '+faststart',
      join(outDir, `tour-${id}-${lang}-${tag}.mp4`),
    ]);
  }
  // The still: the last step, paid.
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(duration - 5.5), '-i', webm, '-frames:v', '1', '-q:v', '4', join(outDir, `tour-${id}-${lang}.jpg`)]);
}

const args = process.argv.slice(2);
const ifChanged = args.includes('--if-changed');
const [onlyId, onlyLang] = args.filter((a) => !a.startsWith('--'));
mkdirSync(outDir, { recursive: true });
const saved = existsSync(SIG_FILE) ? JSON.parse(readFileSync(SIG_FILE, 'utf8')) : {};
const server = await serve();
const base = `http://127.0.0.1:${server.address().port}`;
try {
  for (const id of Object.keys(CAPTIONS)) {
    if (onlyId && id !== onlyId) continue;
    if (!existsSync(join(pub, 'try', id, 'index.html'))) throw new Error(`public/try/${id}/ is not built: run scripts/build-try.mjs first`);
    for (const lang of ['en', 'he']) {
      if (onlyLang && lang !== onlyLang) continue;
      const name = `${id}-${lang}`;
      const { webm, signatures } = await film(base, id, lang);
      const diff = changes(saved[name], signatures);
      const seen = diff ? ` (steps changed by ${diff.map((d) => d.toFixed(3)).join(', ')})` : ' (steps added or removed)';
      if (ifChanged && diff && diff.every((d) => d <= BIG) && diff.filter((d) => d > SOME).length < 2) {
        console.log(`= ${name}: the screens look the same, video kept${seen}`);
      } else {
        encode(webm, id, lang);
        saved[name] = signatures;
        console.log(`✓ ${name}: recorded${ifChanged ? seen : ''}`);
      }
      rmSync(dirname(webm), { recursive: true, force: true });
    }
  }
} finally {
  server.close();
}
// The weekly run commits these files only when every recording worked (tour-videos.yml).
writeFileSync(SIG_FILE, `${JSON.stringify(saved, null, 1)}\n`);
