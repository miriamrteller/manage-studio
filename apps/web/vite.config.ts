import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { execSync } from 'child_process'
import { sentryVitePlugin } from '@sentry/vite-plugin'
import { reopenFile, startupPreload } from './scripts/startupPreload'

/**
 * Release id for error reports: the git commit being built. deploy-web passes
 * VITE_RELEASE; GitHub Actions sets GITHUB_SHA (WORKERS_CI_COMMIT_SHA is kept for
 * Cloudflare builds); local builds
 * fall back to `git rev-parse`. Empty when none is available.
 */
function releaseSha(): string {
  const fromEnv = process.env.VITE_RELEASE || process.env.WORKERS_CI_COMMIT_SHA || process.env.GITHUB_SHA
  if (fromEnv) return fromEnv
  try {
    return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return ''
  }
}

/** Map Deno `npm:` specifiers in edge-function imports to Node packages for Vitest. */
function denoNpmImportMap() {
  const zodEntry = path.resolve(__dirname, 'node_modules/zod/index.js');
  const hebcalEntry = path.resolve(__dirname, 'node_modules/@hebcal/core/dist/esm/index.js');
  return {
    name: 'deno-npm-import-map',
    resolveId(source: string) {
      if (/^npm:zod@/.test(source)) {
        return zodEntry;
      }
      if (source === 'zod') {
        return zodEntry;
      }
      // The email-dist bundle imports npm:@hebcal/core@^6.6.0. That bundle
      // lives outside apps/web, so bare-specifier resolution (walking up from the
      // importer's directory) never reaches apps/web/node_modules under pnpm's strict,
      // non-hoisted layout. Resolve to an absolute path, same as the zod entry above.
      if (source === '@hebcal/core' || /^npm:@hebcal\/core(@.*)?$/.test(source)) {
        return hebcalEntry;
      }
      return null;
    },
  };
}

/**
 * VITE_DEMO_MODE=true builds a browser-only demo (no Supabase): app imports of
 * src/lib/supabase.ts and resolveTenantSubdomain.ts are swapped for the
 * in-memory versions in src/demo/, routing uses a hash router, and the entry
 * becomes src/demo/main.tsx. Without the flag none of src/demo is reachable,
 * so the production bundle is unchanged.
 */
const DEMO_MODE = process.env.VITE_DEMO_MODE === 'true';
/** Where each demo studio is built. */
const DEMO_OUT_DIRS: Record<string, string> = {
  photographer: 'dist-demo',
  ballet: 'dist-demo-ballet',
  appointments: 'dist-demo-appointments',
  therapist: 'dist-demo-therapist',
  trainer: 'dist-demo-trainer',
};
const DEMO_TITLES: Record<string, string> = {
  photographer: 'Lumen &amp; Light Photography (demo)',
  ballet: 'Pirouette Dance Studio (demo)',
  appointments: 'Willow Skin &amp; Beauty (demo)',
  therapist: 'Quiet Corner Therapy (demo)',
  trainer: 'Steady Steps Training (demo)',
};
/** Which demo studio to build: VITE_DEMO_STUDIO, one of the names above (default: the photographer). */
const DEMO_STUDIO = Object.keys(DEMO_OUT_DIRS).find((name) => name === process.env.VITE_DEMO_STUDIO) ?? 'photographer';

function demoMode() {
  const src = path.resolve(__dirname, 'src');
  const swaps: Record<string, string> = {
    [path.join(src, 'lib/supabase.ts')]: path.join(src, 'demo/supabase.ts'),
    [path.join(src, 'lib/resolveTenantSubdomain.ts')]: path.join(src, 'demo/resolveTenantSubdomain.ts'),
  };
  const routerShim = path.join(src, 'demo/reactRouterDom.ts');
  // Every demo but the photographer's swaps the sample data module; the demo code itself is shared.
  const studioSeeds: Record<string, string> = {
    ballet: path.join(src, 'demo/ballet/seed.ts'),
    appointments: path.join(src, 'demo/appointments/seed.ts'),
    therapist: path.join(src, 'demo/therapist/seed.ts'),
    trainer: path.join(src, 'demo/trainer/seed.ts'),
  };
  const stripeStub = path.join(src, 'demo/stripeStub.ts');
  return {
    name: 'demo-mode',
    enforce: 'pre' as const,
    async resolveId(
      this: { resolve: (s: string, i?: string, o?: Record<string, unknown>) => Promise<{ id: string } | null> },
      source: string,
      importer: string | undefined,
      options: Record<string, unknown>,
    ) {
      if (source === 'react-router-dom' && importer && importer !== routerShim) return routerShim;
      // Stripe.js loads from js.stripe.com; the demo makes no external requests.
      if (source === '@stripe/stripe-js') return stripeStub;
      if (
        studioSeeds[DEMO_STUDIO] &&
        source === './seed' &&
        importer &&
        path.dirname(importer) === path.join(src, 'demo')
      ) {
        return studioSeeds[DEMO_STUDIO];
      }
      if (!importer || !/(^|\/)(supabase|resolveTenantSubdomain)$/.test(source)) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      if (resolved && swaps[resolved.id] && !importer.startsWith(path.join(src, 'demo'))) return swaps[resolved.id];
      return null;
    },
    // Full-page navigations and absolute links to app paths would leave the
    // artifact; route them through the hash router instead.
    transform(code: string, id: string) {
      if (!id.startsWith(src) || id.startsWith(path.join(src, 'demo'))) return null;
      if (!/window\.location\.(href = |origin|assign\()/.test(code)) return null;
      return code
        .replace(/window\.location\.href = (['"`])\//g, 'window.location.hash = $1#/')
        // App-relative assign('/path') goes through the hash router too.
        .replace(/window\.location\.assign\(/g, '__demoAssign(')
        // Absolute app links (pay links, quote links) become hash links on the current page.
        .replace(/window\.location\.origin/g, "(window.location.href.split('#')[0] + '#')");
    },
    transformIndexHtml: {
      // 'pre' so the entry script is swapped before Vite collects it.
      order: 'pre' as const,
      handler(html: string) {
        return html
          .replace('/src/main.tsx', '/src/demo/main.tsx')
          .replace(/<title>.*<\/title>/, `<title>${DEMO_TITLES[DEMO_STUDIO]}</title>`)
          .replace(/\s*<link rel="icon"[^>]*>/, '');
      },
    },
  };
}

/**
 * Upload source maps to Sentry so production stack traces show real file/line.
 * Runs only when SENTRY_AUTH_TOKEN, SENTRY_ORG and SENTRY_PROJECT are all set on
 * the build (GitHub deploy-web: repository secret + variables). Otherwise nothing happens and the
 * build is unchanged. Maps are built "hidden" (no sourceMappingURL comment) and
 * deleted from dist after upload, so they are never served (SPEC §7).
 */
const SENTRY_UPLOAD =
  !DEMO_MODE && !!process.env.SENTRY_AUTH_TOKEN && !!process.env.SENTRY_ORG && !!process.env.SENTRY_PROJECT

function sentryUpload() {
  if (!SENTRY_UPLOAD) return []
  return [
    sentryVitePlugin({
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      authToken: process.env.SENTRY_AUTH_TOKEN,
      url: process.env.SENTRY_URL || 'https://de.sentry.io/',
      telemetry: false,
      // Must match the release the app reports (VITE_RELEASE below).
      release: { name: releaseSha() || undefined, inject: false, setCommits: false },
      sourcemaps: { filesToDeleteAfterUpload: ['./dist/**/*.map'] },
    }),
  ]
}

// https://vitejs.dev/config/
/** Libraries every page needs, cached apart from the app code. */
const VENDOR_CHUNKS: [string, string[]][] = [
  ['react-vendor', ['react', 'react-dom', 'react-router-dom', 'react-router', '@remix-run/router', 'scheduler']],
  ['query-vendor', ['@tanstack/react-query', '@tanstack/query-core']],
  ['form-vendor', ['react-hook-form', '@hookform/resolvers', 'zod']],
  ['i18n-vendor', ['i18next', 'react-i18next']],
  ['ui-vendor', ['lucide-react']],
];

export default defineConfig({
  plugins: [
    react(),
    denoNpmImportMap(),
    ...(DEMO_MODE
      ? [demoMode(), reopenFile()]
      : [startupPreload(() => loadEnv('production', __dirname, 'VITE_').VITE_SUPABASE_URL)]),
    ...sentryUpload(),
  ],
  ...(DEMO_MODE
    ? {
        base: './',
        define: {
          'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://demo.supabase.invalid'),
          'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify('demo'),
          // The demo makes no external requests, so error reporting is always off.
          'import.meta.env.VITE_SENTRY_DSN': JSON.stringify(''),
          'import.meta.env.VITE_RELEASE': JSON.stringify(''),
          'import.meta.env.VITE_DEMO_STUDIO': JSON.stringify(DEMO_STUDIO),
        },
      }
    : {
        define: {
          'import.meta.env.VITE_RELEASE': JSON.stringify(releaseSha()),
        },
      }),
  server: {
    host: '0.0.0.0',
  },
  resolve: {
    // Edge-function code under supabase/ imports react (email renderer) but has no
    // node_modules of its own; resolve it from this app, as one copy.
    dedupe: ['react', 'react-dom'],
    alias: [
      { find: '@shared', replacement: path.resolve(__dirname, '../../packages/shared/src') },
      { find: '@', replacement: path.resolve(__dirname, './src') },
      // Mirror the edge-function import map ("shared/email") so tests that import
      // _shared modules can resolve the email renderer from source.
      {
        find: 'shared/email',
        replacement: path.resolve(__dirname, '../../packages/shared/src/email/render-template.ts'),
      },
      // Edge functions use Deno-style specifiers; map them to node packages for Vitest.
      { find: /^npm:zod(@.*)?$/, replacement: 'zod' },
      // npm:@hebcal/core is handled by the denoNpmImportMap() plugin above (it needs
      // to resolve to an absolute path, not a bare specifier — see that plugin for why).
      // The Deno Stripe SDK import is unresolvable in Node; stub it for factory tests.
      {
        find: /^(https:\/\/esm\.sh\/stripe@.*|npm:stripe(@.*)?)$/,
        replacement: path.resolve(__dirname, './src/test/stripe-esm-stub.ts'),
      },
    ],
  },
  build: {
    // SPEC §7 — do not ship source maps to production clients. With Sentry upload
    // configured, maps are built hidden and deleted after upload (sentryUpload()).
    sourcemap: SENTRY_UPLOAD ? 'hidden' : false,
    // Every release of the website's example studios has its files at a new address, so a browser
    // that kept a wrong copy of one can never be asked to use it again (29 Dec 2026: examples that
    // stayed blank). The page itself is checked on every visit, so it always names the new address.
    ...(DEMO_MODE ? { outDir: DEMO_OUT_DIRS[DEMO_STUDIO], assetsDir: `assets/${releaseSha().slice(0, 10) || 'local'}` } : {}),
    rollupOptions: {
      output: {
        // Vendor chunks only for libraries every page needs. Libraries used by a
        // few pages (charts, calendar, tables, Stripe) are left to Rollup, so they
        // load with those pages: a vendor chunk also takes in shared helpers
        // (clsx, react-is), which made every page load the whole chart library.
        manualChunks(id) {
          if (!id.includes('/node_modules/')) return undefined;
          for (const [chunk, packages] of VENDOR_CHUNKS) {
            if (packages.some((name) => id.includes(`/node_modules/${name}/`))) return chunk;
          }
          return undefined;
        },
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    setupFiles: ['./src/test/setup.ts'],
    // Parallel workers OOM on Windows when transforming edge-function graphs,
    // so cap them locally; one file at a time made the suite ~7x slower on Vitest 5.
    // CI runners have the memory for one worker per core: the suite took 298 s
    // instead of 486 s on 4 cores (31 Dec 2026).
    maxWorkers: process.env.CI ? '100%' : 2,
    // Provide placeholder Supabase config so modules that read import.meta.env
    // at init time don't throw in the CI/Vitest environment.
    env: {
      VITE_SUPABASE_URL: 'https://placeholder.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'placeholder-anon-key',
    },
    // Off unless asked for (--coverage): CI measures it on main only, as information.
    coverage: {
      provider: 'v8',
      allowExternal: true,
      include: ['src/**/*.{ts,tsx}', '../../packages/shared/src/**/*.ts', '../../supabase/functions/_shared/**/*.ts'],
      exclude: ['**/*.test.{ts,tsx}', '**/__tests__/**', 'src/test/**', 'src/demo/**', '**/email-dist/**', '**/*-email-shells/**', '**/*.d.ts'],
      reporter: ['text-summary', 'json-summary'],
      reportsDirectory: 'coverage',
    },
  },
})
