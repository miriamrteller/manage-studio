/**
 * The 1-minute tour of an example studio (owner, 27 Dec 2026): the studio adds
 * something clients can book, a client books it and pays with a pretend card, and
 * the studio sees it paid. Each step lights up the one thing to press.
 *
 * It starts with ?tour=1 in the address (the website's "Take the 1-minute tour"),
 * or when the website page asks for it. The tour switches between Studio and
 * Client by itself, and the visitor can leave it at any time and keep playing.
 */
import i18n from '@/i18n/i18n';
import { goToHash } from '../framedHistory';
import { languageOf, type Language } from '@shared/i18n/languages';
import { currentView, demoClient } from '../demoClient';
import { switchView } from '../view';
import { closeInvoice } from '../invoice';
import { closeContract } from '../contractView';
import type { Tour, TourFacts, TourStep } from './types';

export interface TourState {
  /** The step on screen, or null when no tour is running. */
  step: number | null;
  /** Steps finished. */
  done: boolean[];
  /** Every step is finished. */
  finished: boolean;
}

let tour: Tour | null = null;
let state: TourState = { step: null, done: [], finished: false };
const actions = new Set<string>();
const listeners = new Set<() => void>();

export function tourLanguage(): Language {
  return languageOf(i18n.language);
}

export function getTour(): Tour | null {
  return tour;
}

export function getTourState(): TourState {
  return state;
}

export function subscribeTour(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function set(next: TourState) {
  state = next;
  listeners.forEach((cb) => cb());
}

export function facts(): TourFacts {
  return {
    actions,
    view: currentView(),
    path: window.location.hash.replace(/^#/, '').split('?')[0] || '/',
    hash: window.location.hash.replace(/^#/, ''),
  };
}

/** Opens a step where it begins, as the right person. */
function goTo(step: TourStep) {
  const hash = step.start ? `#${step.start}` : undefined;
  // A client who opened a link from an email is still that client, just not signed in.
  const view = currentView();
  const samePerson = view === step.view || (step.view === 'client' && view === 'signed-out');
  if (!samePerson) {
    // A receipt or contract the last step opened stays with that person.
    closeInvoice();
    closeContract();
    // Their home page first, as the demo bar's switch does: the app picks up who is
    // signed in there before the step's own page opens.
    switchView(step.view);
    if (hash) window.setTimeout(() => goToHash(hash), 700);
  } else if (hash && !window.location.hash.startsWith(hash)) goToHash(hash);
}

function show(index: number) {
  if (!tour) return;
  set({ ...state, step: index });
  goTo(tour.steps[index]);
}

export function startTour() {
  if (!tour) return;
  actions.clear();
  set({ step: null, done: tour.steps.map(() => false), finished: false });
  show(0);
}

export function leaveTour() {
  set({ ...state, step: null });
}

/** The step's own "Next", for a step that ends when the visitor has looked. */
export function nextStep() {
  if (!tour || state.step === null) return;
  finish(state.step);
}

export function previousStep() {
  if (state.step === null || state.step === 0) return;
  show(state.step - 1);
}

/** Opens the current step again where it begins ("Show me"). */
export function showMe() {
  if (!tour || state.step === null) return;
  goTo(tour.steps[state.step]);
}

function finish(index: number) {
  if (!tour) return;
  const done = [...state.done];
  done[index] = true;
  const next = index + 1;
  if (next >= tour.steps.length) {
    set({ step: index, done, finished: true });
    return;
  }
  set({ ...state, done });
  // A moment to see what just happened before the screen changes.
  window.setTimeout(() => {
    if (state.step === index) show(next);
  }, 900);
}

/** Checks the step on screen after anything happens in the example studio. */
function check() {
  if (!tour || state.step === null || state.done[state.step]) return;
  const step = tour.steps[state.step];
  if (step.done?.(facts())) finish(state.step);
}

export function noteAction(name: string) {
  if (actions.has(name)) return;
  actions.add(name);
  check();
}

/** Installs the tour for this example studio. Call once, after the embed reporting. */
export function installTour(forStudio: Tour) {
  tour = forStudio;
  const hooks = demoClient.hooks;
  const prevCall = hooks.onCall;
  hooks.onCall = (kind, name, op) => {
    prevCall?.(kind, name, op);
    if ((kind === 'fn' || kind === 'rpc') && op === 'ok') noteAction(name);
  };
  const prevWrite = hooks.afterWrite;
  hooks.afterWrite = (table, op, rows, ctx) => {
    prevWrite?.(table, op, rows, ctx);
    noteAction(`write:${table}`);
    if (op === 'insert') noteAction(`insert:${table}`);
  };
  window.addEventListener('hashchange', check);
  demoClient.onUserChange(check);

  // The website asks for the tour, or the visitor leaves it from the side panel.
  window.addEventListener('message', (e) => {
    if (e.origin !== window.location.origin || e.source !== window.parent) return;
    const data = e.data as { type?: string; tour?: string } | null;
    if (data?.type !== 'opalswift-tour') return;
    if (data.tour === 'start') startTour();
    else if (data.tour === 'leave') leaveTour();
  });
  if (new URLSearchParams(window.location.search).get('tour') === '1') {
    // After the app's first screen has drawn.
    window.setTimeout(startTour, 600);
  }
}
