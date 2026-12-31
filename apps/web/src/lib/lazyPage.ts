import { isValidElement, lazy, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react';
import { loadOrReload } from '@/lib/staleBuildReload';

type AnyComponent = ComponentType<any>;

/** A page that loads on demand and can also be asked to start downloading before it is drawn. */
export type LazyPage<T extends AnyComponent> = LazyExoticComponent<T> & { preload: () => Promise<void> };

/**
 * React's `lazy`, plus `preload`, for a file that is downloaded once.
 *
 * A page whose file is already here is drawn at once. React's own `lazy` always shows the loading
 * circle first, even for a file that is in, and once a circle has been shown React keeps it for at
 * least 0.3 seconds. That held back every page of the app (found 29 Dec 2026).
 */
export function lazyPage<T extends AnyComponent>(load: () => Promise<{ default: T }>): LazyPage<T> {
  let loaded: { default: T } | null = null;
  let loading: Promise<{ default: T }> | null = null;
  const fetchOnce = () =>
    (loading ??= load().then(
      (module) => (loaded = module),
      (error: unknown) => {
        loading = null; // offline for a moment: drawing the page asks again
        throw error;
      },
    ));
  // React only calls `then`; answering inside that call is what lets it go on without a pause.
  const ready = (module: { default: T }) =>
    ({ then: (done: (module: { default: T }) => void) => done(module) }) as unknown as Promise<{ default: T }>;
  return Object.assign(
    lazy(() => (loaded ? ready(loaded) : loadOrReload(fetchOnce))),
    // A failed early download is not the page's failure: drawing the page asks again and reports it.
    { preload: () => fetchOnce().then(() => undefined, () => undefined) },
  );
}

/** Starts downloading every on-demand page inside `node` (looks through guards around the page). */
export function preloadPages(node: ReactNode): Promise<unknown> {
  if (Array.isArray(node)) return Promise.all(node.map(preloadPages));
  if (!isValidElement<{ children?: ReactNode }>(node)) return Promise.resolve();
  return Promise.all([
    (node.type as Partial<LazyPage<AnyComponent>>).preload?.(),
    preloadPages(node.props.children),
  ]);
}
