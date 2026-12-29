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
  const hints = [`<script>${chosenLanguageScript(files)}</script>`];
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
