import type { TabState } from './importPart';
import { tabsInOrder, type SortedTab, type TabKind } from './sortTabs';

/**
 * One file on the Import page (owner, 29 Dec 2026): every tab is one line, only the tab being
 * worked on is open, and a tab folds by itself once its rows are in, as the next one opens.
 */
export interface FileImport {
  tabs: SortedTab[];
  /** Tabs whose line is open. */
  open: Record<string, boolean>;
  /** How each tab stands as the kind it is now. */
  states: Record<string, TabState>;
  /** "Skip this tab for now". */
  skipped: string[];
  /** The studio pressed Next, or imported or skipped a tab. */
  started: boolean;
  /** The tab the page last moved on from, and to (null: there was none left). */
  moved: { from: string; to: string | null } | null;
  /** With every tab in, the whole file folds to one line. */
  fileOpen: boolean;
}

export type FileAction =
  | { do: 'kind'; tab: string; kind: TabKind }
  | { do: 'toggle'; tab: string }
  | { do: 'all'; open: boolean }
  | { do: 'start' }
  | { do: 'state'; tab: string; kind: TabKind; state: TabState | null }
  | { do: 'next'; tab: string }
  | { do: 'file'; open: boolean };

const stateKey = (tab: string, kind: TabKind) => `${kind}:${tab}`;

export const stateOf = (f: FileImport, tab: SortedTab): TabState | undefined => f.states[stateKey(tab.name, tab.kind)];

/** Everything typed or chosen for a tab stays as it is; only what is open changes here. */
export function startFile(tabs: SortedTab[], open: Record<string, boolean> = {}): FileImport {
  // Shown in the order they are imported, clients first; tabs left out come last.
  const shown = [...tabsInOrder(tabs), ...tabs.filter((t) => t.kind === 'skip')];
  return { tabs: shown, open, states: {}, skipped: [], started: false, moved: null, fileOpen: true };
}

export function progressOf(f: FileImport): { total: number; done: number; leftOut: number; allIn: boolean; settled: boolean } {
  const queue = tabsInOrder(f.tabs);
  const done = queue.filter((t) => stateOf(f, t)?.status === 'done').length;
  return {
    total: queue.length,
    done,
    leftOut: f.tabs.length - queue.length,
    allIn: queue.length > 0 && done === queue.length,
    settled: f.started && queue.every((t) => stateOf(f, t)?.status === 'done' || f.skipped.includes(t.name)),
  };
}

/** Next was pressed before any tab: there is none to fold. */
const NONE = '';

/** Folds a finished or skipped tab and opens the next one still to import. */
function moveOn(f: FileImport, from: string): FileImport {
  const queue = tabsInOrder(f.tabs);
  const left = queue.filter((t) => t.name !== from && stateOf(f, t)?.status !== 'done' && !f.skipped.includes(t.name));
  const at = queue.findIndex((t) => t.name === from);
  // A tab the studio already has open is the one they are on.
  const to = left.find((t) => f.open[t.name]) ?? left.find((t) => queue.indexOf(t) > at) ?? left[0];
  const next: FileImport = {
    ...f,
    started: true,
    open: { ...f.open, ...(from === NONE ? {} : { [from]: false }), ...(to ? { [to.name]: true } : {}) },
    moved: { from, to: to?.name ?? null },
  };
  return progressOf(next).allIn ? { ...next, fileOpen: false } : next;
}

export function fileReducer(f: FileImport, action: FileAction): FileImport {
  switch (action.do) {
    case 'kind':
      return { ...f, tabs: f.tabs.map((t) => (t.name === action.tab ? { ...t, kind: action.kind } : t)) };
    case 'toggle':
      return { ...f, open: { ...f.open, [action.tab]: !f.open[action.tab] } };
    case 'all':
      return { ...f, open: Object.fromEntries(f.tabs.map((t) => [t.name, action.open])) };
    case 'file':
      return { ...f, fileOpen: action.open };
    case 'start':
      return moveOn(f, NONE);
    case 'next': {
      const tab = f.tabs.find((t) => t.name === action.tab);
      const done = tab && stateOf(f, tab)?.status === 'done';
      return moveOn(done || f.skipped.includes(action.tab) ? f : { ...f, skipped: [...f.skipped, action.tab] }, action.tab);
    }
    case 'state': {
      const key = stateKey(action.tab, action.kind);
      if (action.state === null) {
        const { [key]: _undone, ...states } = f.states;
        return { ...f, states };
      }
      const before = f.states[key]?.status;
      const next = { ...f, started: true, states: { ...f.states, [key]: action.state } };
      if (action.state.status !== 'done' || before === 'done') return next;
      const after = { ...next, skipped: next.skipped.filter((n) => n !== action.tab) };
      // Rows that didn't go through are named inside: it stays open until the studio has seen them.
      return action.state.notSent > 0 ? after : moveOn(after, action.tab);
    }
  }
}
