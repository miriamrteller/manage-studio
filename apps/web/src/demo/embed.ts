/**
 * The demo inside the website's "Try it" window (apps/marketing/public/try.js).
 *
 * When the demo runs in a frame of a page on its own address, it tells that page
 * what the visitor has done (which view, which page, which actions), so the page
 * can tick its "Try this" steps. Messages only go to a page on the same address,
 * and they carry no data from the example studio, only names of actions.
 */
import { demoClient, currentView } from './demoClient';
import { subscribeOutbox } from './outbox';
import { subscribeInvoice, getInvoice } from './invoice';
import { getTour, getTourState, subscribeTour, tourLanguage } from './tour/engine';
import { pickText } from '@shared/i18n/languages';

export const DEMO_MESSAGE_TYPE = 'opalswift-demo';

export interface DemoProgress {
  type: typeof DEMO_MESSAGE_TYPE;
  /** admin, client or signed-out. */
  view: string;
  /** The app page, e.g. /admin or /dashboard. */
  path: string;
  /** Edge Functions and RPCs that ran without error, plus `write:<table>` for every write. */
  actions: string[];
  /** Messages the app "sent" so far. */
  sent: number;
  /** Visitor opened: outbox, receipt, gallery. */
  opened: string[];
  /** The 1-minute tour, when this example studio has one: its steps in the language on screen, and where the visitor is. */
  tour: DemoTourProgress | null;
}

export interface DemoTourProgress {
  steps: Array<{ who: string; text: string }>;
  /** The step on screen, or null when the tour isn't running. */
  step: number | null;
  done: boolean[];
  finished: boolean;
}

function tourProgress(): DemoTourProgress | null {
  const tour = getTour();
  if (!tour) return null;
  const lang = tourLanguage();
  const s = getTourState();
  return {
    steps: tour.steps.map((st) => ({ who: pickText(st.who, lang), text: pickText(st.text, lang) })),
    step: s.step,
    done: s.done,
    finished: s.finished,
  };
}

const actions = new Set<string>();
const opened = new Set<string>();
let sent = 0;

function isFramed(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function progress(): DemoProgress {
  return {
    type: DEMO_MESSAGE_TYPE,
    view: currentView(),
    path: window.location.hash.replace(/^#/, '').split('?')[0] || '/',
    actions: [...actions],
    sent,
    opened: [...opened],
    tour: tourProgress(),
  };
}

function report() {
  if (!isFramed()) return;
  try {
    // Same address only: the website hosts the demo under /try/.
    window.parent.postMessage(progress(), window.location.origin);
  } catch {
    /* the page can't be reached: the steps just don't tick */
  }
}

/** The demo bar calls this when the visitor opens something worth a tick. */
export function noteOpened(what: 'outbox' | 'receipt' | 'gallery') {
  opened.add(what);
  report();
}

export function startEmbedReporting() {
  const hooks = demoClient.hooks;
  const prevCall = hooks.onCall;
  hooks.onCall = (kind, name, op) => {
    prevCall?.(kind, name, op);
    if ((kind === 'fn' || kind === 'rpc') && op === 'ok' && !actions.has(name)) {
      actions.add(name);
      report();
    }
  };
  const prevWrite = hooks.afterWrite;
  hooks.afterWrite = (table, op, rows, ctx) => {
    prevWrite?.(table, op, rows, ctx);
    const key = `write:${table}`;
    if (!actions.has(key)) {
      actions.add(key);
      report();
    }
  };
  subscribeOutbox(() => {
    sent += 1;
    report();
  });
  subscribeInvoice(() => {
    if (getInvoice()) noteOpened('receipt');
  });
  demoClient.onUserChange(report);
  window.addEventListener('hashchange', report);
  subscribeTour(report);
  report();
}
