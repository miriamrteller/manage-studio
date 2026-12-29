import { isValidElement, lazy, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react';
import { loadOrReload } from '@/lib/staleBuildReload';

type AnyComponent = ComponentType<any>;

/** A page that loads on demand and can also be asked to start downloading before it is drawn. */
export type LazyPage<T extends AnyComponent> = LazyExoticComponent<T> & { preload: () => void };

/** React's `lazy`, plus `preload`. The file is downloaded once, whichever comes first. */
export function lazyPage<T extends AnyComponent>(load: () => Promise<{ default: T }>): LazyPage<T> {
  // A failed early download is not the page's failure: drawing the page asks again and reports it.
  const preload = () => void load().catch(() => undefined);
  return Object.assign(lazy(() => loadOrReload(load)), { preload });
}

/** Starts downloading every on-demand page inside `node` (looks through guards around the page). */
export function preloadPages(node: ReactNode): void {
  if (Array.isArray(node)) {
    node.forEach(preloadPages);
    return;
  }
  if (!isValidElement<{ children?: ReactNode }>(node)) return;
  (node.type as Partial<LazyPage<AnyComponent>>).preload?.();
  preloadPages(node.props.children);
}
