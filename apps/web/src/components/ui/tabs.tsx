import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { cn } from '@/lib/utils';

/**
 * The one way the app draws tabs (owner, 29 Dec 2026: "the tabs are not consistent on all pages").
 *
 * Two levels, and only one row of line tabs on any screen:
 * - Top row (`page`): a line under the open tab, under the page title and its one line, the same
 *   size everywhere, staying in view while the page scrolls, every name shown in full (it wraps
 *   on a phone, never cut off). The area tabs from the menu (Navigation/AreaTabs) use the same
 *   classes, so a page's own top row looks exactly like Finance's.
 * - Second level (`inner`): round buttons, with a count when there is one, used inside a page.
 *   A page whose menu area already shows a top row gets this level by itself.
 *
 * No page draws its own tablist: tabsGuard.test.ts fails on any role="tab" outside this file
 * and AreaTabs.
 */

export type TabsLevel = 'page' | 'inner';

/** The top row's classes, shared with the area tabs from the menu. */
export const TOP_TAB_LIST_CLASS =
  'flex flex-wrap gap-x-1 border-b border-border md:flex-nowrap md:overflow-x-auto md:overflow-y-hidden';

export function topTabClass(active: boolean): string {
  return cn(
    // A little less room between wrapped lines on a phone, so a long row still starts high up.
    'shrink-0 whitespace-nowrap rounded-none border-b-2 px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 outline-offset-2 md:px-4 md:py-2',
    active ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground',
  );
}

/** The sticky band the top row sits in (index.css .area-tabs-sticky gives it the page's background). */
export const TOP_TAB_STICKY_CLASS = 'area-tabs-sticky sticky top-14 z-20';

const INNER_TAB_LIST_CLASS = 'flex flex-wrap gap-2';

function innerTabClass(active: boolean): string {
  return cn(
    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors focus-visible:outline-2 outline-offset-2',
    active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:bg-muted',
  );
}

/**
 * True while the menu area's own top row is showing (AppLayout sets it). A page's tabs then
 * become the second level, so the screen never shows two rows of line tabs.
 */
export const AreaRowShownContext = createContext(false);

interface TabsContextValue {
  value: string;
  onValueChange: (value: string) => void;
}

const TabsContext = createContext<TabsContextValue | null>(null);
const LevelContext = createContext<TabsLevel>('page');

function useTabsContext(): TabsContextValue {
  const context = useContext(TabsContext);
  if (!context) {
    throw new Error('Tabs components must be used within Tabs');
  }
  return context;
}

export interface TabsProps extends React.HTMLAttributes<HTMLDivElement> {
  value?: string;
  onValueChange?: (value: string) => void;
  defaultValue?: string;
}

export const Tabs = React.forwardRef<HTMLDivElement, TabsProps>(
  ({ children, value, onValueChange, defaultValue = '', className = '', ...props }, ref) => {
    const [internalValue, setInternalValue] = useState(defaultValue);
    const isControlled = value !== undefined;
    const activeValue = isControlled ? value : internalValue;

    const contextValue = useMemo(
      () => ({
        value: activeValue,
        onValueChange: (next: string) => {
          if (!isControlled) {
            setInternalValue(next);
          }
          onValueChange?.(next);
        },
      }),
      [activeValue, isControlled, onValueChange],
    );

    return (
      <TabsContext.Provider value={contextValue}>
        <div ref={ref} className={className} {...props}>
          {children}
        </div>
      </TabsContext.Provider>
    );
  },
);

Tabs.displayName = 'Tabs';

export interface TabsListProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Leave out: a page's tabs are the top row, or the second level when the menu area shows one. */
  level?: TabsLevel;
  /** The top row stays in view while the page scrolls. Off for a small switch inside a form. */
  sticky?: boolean;
}

/** Arrow keys move between tabs (mirrored right to left), Home and End go to the ends. */
function moveFocus(event: React.KeyboardEvent<HTMLDivElement>) {
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not([disabled])'));
  const at = tabs.indexOf(document.activeElement as HTMLButtonElement);
  if (at < 0) return;
  const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
  const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[event.key];
  let next: number | null = null;
  if (step !== undefined) next = (at + step + tabs.length) % tabs.length;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = tabs.length - 1;
  if (next === null) return;
  event.preventDefault();
  tabs[next].focus();
  tabs[next].click();
}

export const TabsList = React.forwardRef<HTMLDivElement, TabsListProps>(
  ({ className, level, sticky = true, onKeyDown, ...props }, ref) => {
    const areaRowShown = useContext(AreaRowShownContext);
    const lvl: TabsLevel = level ?? (areaRowShown ? 'inner' : 'page');
    const handleKeyDown = useCallback(
      (event: React.KeyboardEvent<HTMLDivElement>) => {
        moveFocus(event);
        onKeyDown?.(event);
      },
      [onKeyDown],
    );
    const list = (
      <div
        ref={ref}
        role="tablist"
        data-level={lvl}
        className={cn(lvl === 'page' ? TOP_TAB_LIST_CLASS : INNER_TAB_LIST_CLASS, className)}
        onKeyDown={handleKeyDown}
        {...props}
      />
    );
    return (
      <LevelContext.Provider value={lvl}>
        {lvl === 'page' && sticky ? <div className={TOP_TAB_STICKY_CLASS}>{list}</div> : list}
      </LevelContext.Provider>
    );
  },
);

TabsList.displayName = 'TabsList';

export interface TabsTriggerProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  value: string;
  /** A number shown beside the name when above 0 (e.g. how many wait). */
  count?: number;
  /** Words a screen reader says for the count, e.g. "3 waiting". */
  countLabel?: string;
}

export const TabsTrigger = React.forwardRef<HTMLButtonElement, TabsTriggerProps>(
  ({ className, value, onClick, count, countLabel, children, ...props }, ref) => {
    const { value: activeValue, onValueChange } = useTabsContext();
    const level = useContext(LevelContext);
    const isActive = activeValue === value;

    return (
      <button
        ref={ref}
        type="button"
        role="tab"
        aria-selected={isActive}
        tabIndex={isActive ? 0 : -1}
        data-state={isActive ? 'active' : 'inactive'}
        className={cn(level === 'page' ? topTabClass(isActive) : innerTabClass(isActive), count ? 'inline-flex items-center gap-1.5' : '', className)}
        onClick={(event) => {
          onValueChange(value);
          onClick?.(event);
        }}
        {...props}
      >
        {children}
        {count !== undefined && count > 0 && (
          <span
            className={cn(
              'rounded-full px-2 text-xs font-semibold',
              isActive && level === 'inner' ? 'bg-background text-primary' : 'bg-primary/10 text-primary',
            )}
          >
            <span aria-hidden={countLabel ? true : undefined}>{count}</span>
            {countLabel && <span className="sr-only">{countLabel}</span>}
          </span>
        )}
      </button>
    );
  },
);

TabsTrigger.displayName = 'TabsTrigger';

export interface TabsContentProps extends React.HTMLAttributes<HTMLDivElement> {
  value: string;
}

export const TabsContent = React.forwardRef<HTMLDivElement, TabsContentProps>(
  ({ className = '', value, ...props }, ref) => {
    const { value: activeValue } = useTabsContext();
    if (activeValue !== value) {
      return null;
    }

    return (
      <div ref={ref} role="tabpanel" className={className} {...props} />
    );
  },
);

TabsContent.displayName = 'TabsContent';
