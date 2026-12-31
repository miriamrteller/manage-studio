/**
 * Prevention for #1317: a flow test stubbed the client portal as a plain page, so a signed-out
 * client "reached" it in the test while the real app sent them to /login. renderInApp wraps any
 * stub at a path the real router guards in that same guard, read from router.tsx, so a test can
 * only reach a signed-in page with a user who would get in.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ReactNode } from 'react';
import * as Guards from '@/layouts/RouteGuards';

export type GuardName = 'AdminRoute' | 'TeacherRoute' | 'ParentRoute' | 'SuperAdminRoute' | 'StudentRoute';

const routerSource = readFileSync(resolve(__dirname, '../../router.tsx'), 'utf8');

/** Every route in router.tsx whose element is wrapped in a sign-in guard: path → guard. */
export const GUARDED_ROUTES: ReadonlyMap<string, GuardName> = new Map(
  [...routerSource.matchAll(/path:\s*["']([^"']+)["'],\s*element:\s*<(AdminRoute|TeacherRoute|ParentRoute|SuperAdminRoute|StudentRoute)>/g)]
    .map((m) => [normalise(m[1]), m[2] as GuardName]),
);

/** "/dashboard/portal/x/:a" and "dashboard/portal/x/:b" are the same route. */
function normalise(path: string): string {
  return '/' + path.replace(/^\/+/, '').replace(/\/+$/, '').replace(/:[A-Za-z0-9_]+/g, ':p');
}

export function guardFor(stubPath: string): GuardName | null {
  return GUARDED_ROUTES.get(normalise(stubPath)) ?? null;
}

/**
 * The stub as the real app shows it: behind its sign-in guard, when it has one and the page
 * under test isn't already behind that same guard (an admin page moving to another admin page
 * keeps the person it was rendered for).
 */
export function behindRealGuard(stubPath: string, element: ReactNode, fromPath: string): ReactNode {
  const name = guardFor(stubPath);
  if (!name || guardFor(fromPath) === name) return element;
  const Guard = Guards[name];
  return <Guard>{element}</Guard>;
}
