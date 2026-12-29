/**
 * Build step (vite.config.ts): lets the browser fetch what the first screen needs all at once.
 *
 * The wording is its own file per language, and which one a visit needs was only known once the main
 * script had loaded and run, so nothing could be drawn until a second round of downloading. A few
 * lines in the page now make the same choice as the app (firstLanguage in i18n/i18n.ts: a ?lang=
 * link, this browser's last choice, the studio's language, English) and ask for that one file
 * straight away. The page also opens the connection to the database early, which every visit uses.
 *
 * Only a hint: if any of it fails (storage refused, say), the app loads the wording itself as before.
 */
import { createHash } from 'node:crypto';
import { PAGE_STUDIO_ID } from '../src/lib/pageStudio';

interface Chunk {
  type: string;
  fileName: string;
  facadeModuleId?: string | null;
}

/** The built wording file of each language, from the build's output. */
export function wordingFiles(bundle: Record<string, Chunk | { type: string; fileName: string }>): Record<string, string> {
  const files: Record<string, string> = {};
  for (const chunk of Object.values(bundle)) {
    const module = chunk.type === 'chunk' ? (chunk as Chunk).facadeModuleId : null;
    const language = module?.replace(/\\/g, '/').match(/\/i18n\/bundles\.([a-z]+)\.ts$/)?.[1];
    if (language) files[language] = `/${chunk.fileName}`;
  }
  return files;
}

/** Waits between tries, in ms: about half a minute in all, which covers a release going out. */
export const RELOAD_WAITS_MS = [1000, 2000, 3000, 5000, 8000, 13000];

/**
 * A release reaches Cloudflare's locations over several seconds. A visit in that moment can get the
 * new page from one place and be told by another that its files don't exist, and nothing in the app
 * could deal with it because the app itself never started: a blank page that stayed blank (seen live
 * on 29 Dec 2026 at 09:46 UTC, two seconds after a release). So the page itself watches for a
 * startup file that doesn't load and opens itself again, a few times, then leaves it.
 *
 * Before it does, it asks for each of its files again without the browser's own copy. A wrong answer
 * the browser had been told to keep (the website used to send its home page for a file it didn't have,
 * to be kept for 4 hours) would otherwise come back on every try (29 Dec 2026, 14:48 UTC).
 */
export function reopenScript(waits: number[] = RELOAD_WAITS_MS): string {
  return `(function(w){var k="opalswift:reopen",s;addEventListener("error",function(e){var t=e.target;if(s||window.__appStarted||!t||!(t.tagName==="SCRIPT"&&t.type==="module"||t.tagName==="LINK"&&t.rel==="stylesheet"))return;
var n=0;try{var v=JSON.parse(sessionStorage.getItem(k)||"{}");if(Date.now()-v.at<60000)n=v.n;if(n>=w.length)return;sessionStorage.setItem(k,JSON.stringify({n:n+1,at:Date.now()}))}catch(x){return}
s=setTimeout(function(){var a=[],r=function(){location.reload()};try{document.querySelectorAll('script[src],link[rel="modulepreload"],link[rel="stylesheet"]').forEach(function(x){var u=x.src||x.href;if(u.indexOf(location.origin+"/")===0)a.push(fetch(u,{cache:"reload"}).catch(function(){}))})}catch(x){}
Promise.race([Promise.all(a),new Promise(function(d){setTimeout(d,8000)})]).then(r,r)},w[n])},true)})(${JSON.stringify(waits)})`;
}

/** Runs in the page before anything else has loaded, so plain old JavaScript and no imports. */
export function chosenLanguageScript(files: Record<string, string>): string {
  return `(function(f){var d;function g(l){if(d||!Object.prototype.hasOwnProperty.call(f,l))return;d=1;var e=document.createElement("link");e.rel="modulepreload";e.href=f[l];document.head.appendChild(e)}
try{g((new URLSearchParams(location.search).get("lang")||"").trim().toLowerCase())}catch(e){}
try{g(localStorage.getItem("language"))}catch(e){}
window.__studioWording=function(){try{g(JSON.parse(document.getElementById(${JSON.stringify(PAGE_STUDIO_ID)}).textContent).row.language_default)}catch(e){}g("en");delete window.__studioWording}})(${JSON.stringify(files)})`;
}

/** At the end of the page, when the studio's details (if any) are in. */
export const STUDIO_LANGUAGE_SCRIPT = 'window.__studioWording&&__studioWording()';

export function addStartupHints(html: string, files: Record<string, string>, databaseUrl: string | undefined): string {
  const hints = [`<script>${reopenScript()}</script>`, `<script>${chosenLanguageScript(files)}</script>`];
  const origin = databaseUrl?.match(/^https:\/\/[^/\s"'<>]+/)?.[0];
  if (origin) hints.push(`<link rel="preconnect" href="${origin}" crossorigin>`);
  // After the character set and before the stylesheet: a script below a stylesheet waits for it.
  const out = html.replace(/<meta name="viewport"[^>]*>/, (tag) => `${tag}\n    ${hints.join('\n    ')}`);
  return out.replace(/<\/body>/, () => `  <script>${STUDIO_LANGUAGE_SCRIPT}</script>\n  </body>`);
}

/** The Vite plugin. */
export function startupPreload(databaseUrl: () => string | undefined) {
  return {
    name: 'startup-preload',
    transformIndexHtml: {
      order: 'post' as const,
      handler(html: string, ctx: { bundle?: Record<string, Chunk | { type: string; fileName: string }> }) {
        if (!ctx.bundle) return html; // the dev server
        const files = wordingFiles(ctx.bundle);
        if (!files.en || !files.he) throw new Error('startup-preload: the wording files were not found in the build');
        return addStartupHints(html, files, databaseUrl());
      },
    },
  };
}

/**
 * The example studios' copy of reopenScript. The name never changes, so every release has it; its
 * fingerprint is added to the address, so a browser never goes on using an old one.
 */
export const REOPEN_FILE = 'reopen.js';
export const reopenAddress = () => `./${REOPEN_FILE}?v=${createHash('sha256').update(reopenScript()).digest('hex').slice(0, 10)}`;

/**
 * The website's example studios (VITE_DEMO_MODE) open themselves again like the app does. Theirs is
 * a file: the website lets them run only their own files, nothing written in the page
 * (apps/marketing/public/_headers).
 */
export function reopenFile() {
  return {
    name: 'reopen-file',
    generateBundle(this: { emitFile: (file: { type: 'asset'; fileName: string; source: string }) => string }) {
      this.emitFile({ type: 'asset', fileName: REOPEN_FILE, source: reopenScript() });
    },
    transformIndexHtml: {
      order: 'post' as const,
      // Before the first script or stylesheet, so it is watching when they load.
      handler: (html: string, ctx: { bundle?: unknown }) =>
        ctx.bundle ? html.replace(/<meta name="viewport"[^>]*>/, (tag) => `${tag}\n    <script src="${reopenAddress()}"></script>`) : html,
    },
  };
}
