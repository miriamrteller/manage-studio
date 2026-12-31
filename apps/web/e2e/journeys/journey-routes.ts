/**
 * Every page a client can reach, and how the client journey walk
 * (client-journeys.spec.ts) opens it. One entry per client route in
 * src/router.tsx: src/__tests__/client-journeys-cover-routes.test.ts fails when
 * a client page is added, renamed or removed and this list is not updated, so
 * the walk can't quietly fall behind the app.
 *
 * `walk` lists the addresses the walk opens for that route (invented tokens
 * stand in for emailed links). `notWalked` says why a route is left out.
 */
export type JourneyRoute = { walk: string[] } | { notWalked: string };

export const JOURNEY_ROUTES: Record<string, JourneyRoute> = {
  '/': { walk: ['/'] },
  classes: { walk: ['/classes'] },
  login: { walk: ['/login'] },
  signup: { walk: ['/signup'] },
  enrol: { walk: ['/enrol'] },
  'enrol/pay/:engagementId': { notWalked: 'needs an enrolment made on dev first (payment journey)' },
  'enrol/return/:engagementId': { notWalked: 'reached only back from the card page' },
  'enrol/complete': { notWalked: 'needs a finished enrolment' },
  trial: { walk: ['/trial'] },
  'pay/:token': { walk: ['/pay/not-a-real-link'] },
  files: { walk: ['/files'] },
  'receipt/:token': { walk: ['/receipt/not-a-real-link'] },
  'photo-order/:token': { walk: ['/photo-order/not-a-real-link'] },
  signin: { walk: ['/signin', '/signin#t=not-a-real-link'] },
  shop: { walk: ['/shop'] },
  'shop/:token': { walk: ['/shop/not-a-real-link'] },
  'photos/:engagementId': { walk: ['/photos/00000000-0000-0000-0000-000000000000'] },
  book: { walk: ['/book'] },
  'book/:offeringId': { notWalked: 'opened by following the studio\'s own links from /book' },
  inquire: { walk: ['/inquire'] },
  'f/:slug': { walk: ['/f/not-a-real-form'] },
  'quote/:token': { walk: ['/quote/not-a-real-link'] },
  'legal/:doc': { walk: ['/legal/studio-privacy', '/legal/enrolment-terms', '/legal/opalswift-privacy'] },
  'unsubscribe/:token': { notWalked: 'opening a real one changes what the client receives' },
  dashboard: { walk: ['/dashboard'] },
  'dashboard/portal': { walk: ['/dashboard/portal'] },
  'dashboard/portal/photo-order/:engagementId/:orderId': { notWalked: 'needs a photo order made on dev first' },
  'dashboard/student': { notWalked: 'adult pupil page, same screen as dashboard/portal' },
  '/auth/callback': { notWalked: 'reached only from an emailed sign-in link' },
  '/auth/email-changed': { notWalked: 'reached only from an email-change email' },
  '/auth/new-password': { notWalked: 'reached only from a password email' },
  '/auth/session-handoff': { notWalked: 'reached only when moving between addresses after sign-in' },
  '/embed/inquire': { walk: ['/embed/inquire'] },
  '/embed/f/:slug': { walk: ['/embed/f/not-a-real-form'] },
};

/** Routes that are for the studio or OpalSwift, not for clients. */
export const STUDIO_ROUTE = /^(admin|platform|teach|dashboard\/admin)(\/|$)|^\/(platform-owner|legal-pack\/print|create-studio)$|^\*$/;

export const WALKED_PATHS: string[] = Object.values(JOURNEY_ROUTES).flatMap((r) => ('walk' in r ? r.walk : []));
