// @vitest-environment jsdom
/**
 * The older import addresses open the one Import page (owner, 27 and 28 Dec 2026), keeping what is
 * in the address, so links and bookmarks studios already have keep working.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, it, expect } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import OldImportPageRedirect from '@/pages/OldImportPageRedirect';
import { importPath, IMPORT_PAGE_PATH } from '@/lib/importPath';

const router = readFileSync(join(__dirname, '../router.tsx'), 'utf8');

function Where() {
  const { pathname, search } = useLocation();
  return <p>{pathname + search}</p>;
}

/** Opens an old address with the `query` the router gives it. */
function open(address: string) {
  const path = address.split('?')[0];
  const query = new RegExp(`path: "${path.slice(1)}", element: <OldImportPageRedirect query="([^"]+)" />`).exec(router)?.[1];
  expect(query, `${path} forwards in router.tsx`).toBeTruthy();
  render(
    <MemoryRouter initialEntries={[address]}>
      <Routes>
        <Route path={path} element={<OldImportPageRedirect query={query!} />} />
        <Route path={IMPORT_PAGE_PATH} element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}
afterEach(cleanup);

describe('the older import addresses', () => {
  it.each([
    ['/admin/settings/import?kind=money', '/admin/import?kind=money'],
    ['/admin/settings/import', '/admin/import?from=settings'],
    ['/admin/finance/import', '/admin/import?kind=money'],
    ['/admin/finance/import?kind=money', '/admin/import?kind=money'],
    ['/admin/people/import', '/admin/import?kind=clients'],
    ['/admin/people/import?kind=projects', '/admin/import?kind=projects'],
  ])('%s opens %s', (from, to) => {
    open(from);
    expect(screen.getByText(to)).toBeTruthy();
  });

  it('every Import button opens the page at its own place, outside Settings', () => {
    expect(importPath('clients')).toBe('/admin/import?kind=clients');
    expect(importPath('money')).not.toMatch(/settings/);
  });
});
