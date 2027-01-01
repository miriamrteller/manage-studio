import { leavingForWebsite } from './lib/openSharedLink' // first: before the language set-up reads the address
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import './fonts'
import './index.css'
import { initMonitoring } from './lib/monitoring'
import { installStaleBuildReload } from './lib/staleBuildReload'
import { enforceInactivityOnLoad } from './lib/inactivity/enforceOnLoad'
import { startFreshSignInClock } from './lib/inactivity/freshSignIn'
import { supabase } from './lib/supabase'
import { isDevPickerActive, readDevStudioChoice } from './lib/devStudioPicker'
import { DevSiteBar, DevStudioPickerPage } from './components/DevStudioPicker'
import { i18nReady } from './i18n/i18n'
import { preloadPageAt } from './router'
import { localStore } from './lib/browserStorage'

// The page stops watching for startup files that didn't load (scripts/startupPreload.ts, reopenScript).
;(window as Window & { __appStarted?: boolean }).__appStarted = true

initMonitoring()
installStaleBuildReload()

const rootElement = document.getElementById('root')
if (!rootElement) throw new Error('Root element not found')

// The page being opened downloads at the same time as the wording and the sign-in check. The first
// draw waits for it a moment, so the page comes up at once and not after a loading circle.
const PAGE_WAIT_MS = 600
const pageHere = Promise.race([
  preloadPageAt(window.location.pathname, localStore.keys().some((key) => /^sb-.+-auth-token$/.test(key))),
  new Promise((resolve) => window.setTimeout(resolve, PAGE_WAIT_MS)),
])

// A browser reopened after a long break still holds a valid saved session. Sign it out BEFORE
// anything is drawn, so no signed-in page flashes up. Normally this returns at once.
// The first screen's wording (one language only) loads at the same time, so no bare keys show.
// The dev website (one address, studio picked from a list) shows the picker until a studio is
// chosen, then a thin bar above the app. Live builds never have the picker (devStudioPicker.ts).
const devPicker = isDevPickerActive()
const renderApp = () =>
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      {devPicker && !readDevStudioChoice() ? (
        <DevStudioPickerPage />
      ) : (
        <>
          {devPicker && <DevSiteBar />}
          <App />
        </>
      )}
    </React.StrictMode>,
  )

// Safety net: whatever the check does, the app is on screen within a few seconds.
let rendered = false
const renderOnce = () => {
  if (rendered || leavingForWebsite) return
  rendered = true
  renderApp()
}
const safetyTimer = window.setTimeout(renderOnce, 8000)

// A sign-in by someone new (an emailed link, a sign-in email) starts the inactivity clock again.
startFreshSignInClock(supabase.auth)

Promise.all([enforceInactivityOnLoad(), i18nReady.catch(() => undefined), pageHere])
  .then(([signedOut]) => {
    // After a sign-out the page is reloading onto the sign-in address; drawing now would flash the old page.
    if (signedOut) return
    window.clearTimeout(safetyTimer)
    renderOnce()
  })
  .catch((err) => {
    console.warn('[inactivity] load check failed:', err instanceof Error ? err.message : err)
    window.clearTimeout(safetyTimer)
    renderOnce()
  })
