/**
 * Entry point for the demo build (VITE_DEMO_MODE=true). Same app, with the
 * in-memory backend and the demo bar on top. See vite.config.ts.
 */
import { demoClient } from './demoClient';
import { goToHash, keepFramedHistoryInPlace } from './framedHistory';
import { startEmbedReporting } from './embed';
import { applyDemoAssistantWords } from './assistant';
import { readLangParam } from '../lib/resolve-language';
import { localStore } from '../lib/browserStorage';
import { parseLiveLanguage } from '@shared/i18n/languages';
import { RELEASES } from '../features/whats-new/releases';
import { markSeen } from '../features/whats-new/seen';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from '../App';
import { DemoBar } from './DemoBar';
import { installTour } from './tour/engine';
import { TourLayer } from './tour/TourLayer';
import { TOURS } from './tour/tours';
import { ADMIN_USER_ID, CLIENT_USER_ID, DEMO_HOME, DEMO_STUDIO_ID, TENANT_ID } from './seed';
import '../fonts';
import '../index.css';
import { setInactivitySignOutEnabled } from '../lib/inactivity/config';
import { i18nReady } from '../i18n/i18n';
import { installStaleBuildReload } from '../lib/staleBuildReload';

// Its own files are in, so the page stops watching for ones that didn't load (reopen.js, from
// scripts/startupPreload.ts). From here on, a page file that a release took away reloads it, as
// in the real app (src/main.tsx).
(window as Window & { __appStarted?: boolean }).__appStarted = true;
installStaleBuildReload();

// The demo has no real sign-in: the automatic sign-out after inactivity stays off.
setInactivitySignOutEnabled(false);

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Root element not found');

// Inside the website's window, the example's page changes stay out of the browser's history.
keepFramedHistoryInPlace();

if (!window.location.hash) goToHash(DEMO_HOME.admin);

// Inside the artifact the demo runs in a sandboxed frame without "allow-modals":
// window.confirm() is ignored there and returns false, so every "Are you sure?"
// (delete a lead, cancel a shoot, activate a form…) would silently do nothing.
// When framed, the demo answers those questions "yes" itself. The data resets on
// refresh, so nothing real is at risk. Opened directly, the real dialog shows.
if (window.self !== window.top) {
  window.confirm = (message?: string) => {
    console.info('[demo] confirmed automatically:', message ?? '');
    return true;
  };
}

// The demo studio is already running: its "Finish setup" checklist starts with
// the logo step skipped (the demo has no logo), as if the owner pressed Skip.
// Same storage key and shape as features/setup-guide/hooks/useSetupGuide.ts.
try {
  const key = `setup-guide:${TENANT_ID}`;
  if (!window.localStorage.getItem(key)) {
    window.localStorage.setItem(key, JSON.stringify({ skipped: ['branding'], closed: false }));
  }
} catch {
  /* storage blocked: the checklist just shows the logo step */
}

// A ?lang= link (the website's "Try it" passes its own language) is the demo's language
// everywhere: the example users' saved language would otherwise win after sign-in. The app takes
// ?lang= out of the address, so a page that opened itself again goes by this browser's last choice.
const askedLanguage = readLangParam(window.location.href).lang ?? parseLiveLanguage(localStore.getItem('language'));
if (askedLanguage) {
  for (const profile of demoClient.db.user_profiles ?? []) profile.language = askedLanguage;
}

// Every feature in the demo is already there for the visitor: no "What's new" bar on top.
for (const userId of [ADMIN_USER_ID, CLIENT_USER_ID]) markSeen(userId, RELEASES.map((r) => r.id));

// ?demo-debug: the example data, to look at from the browser console.
if (new URLSearchParams(window.location.search).has('demo-debug')) {
  (window as unknown as { demoDb: unknown }).demoDb = demoClient.db;
}

startEmbedReporting();
// The 1-minute tour (demo/tour), for the example studios that have one.
const tour = TOURS[DEMO_STUDIO_ID];
if (tour) installTour(tour);
// Ask OpalSwift says its answers are examples, with no AI (demo/assistant.ts).
applyDemoAssistantWords();

// Drawn once the first language's wording is in, as in the real app (src/main.tsx), so no bare
// keys flash up. If the wording doesn't load, the example still opens.
void i18nReady
  .catch(() => undefined)
  .then(() =>
    ReactDOM.createRoot(rootElement).render(
      <React.StrictMode>
        <DemoBar />
        <App />
        <TourLayer />
      </React.StrictMode>,
    ),
  );
