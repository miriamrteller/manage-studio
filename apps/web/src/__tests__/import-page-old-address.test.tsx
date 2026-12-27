// @vitest-environment jsdom
/**
 * The Import page moved to its own place (owner, 27 Dec 2026). Its old address under Settings
 * still opens it, with ?kind= kept, so links studios already have keep working.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import OldImportPageRedirect from '@/pages/OldImportPageRedirect';
import { importPath, IMPORT_PAGE_PATH } from '@/lib/importPath';

function Where() {
  const { pathname, search } = useLocation();
  return <p>{pathname + search}</p>;
}

describe('the Import page old address', () => {
  it('leads to the new one, keeping ?kind=', () => {
    render(
      <MemoryRouter initialEntries={['/admin/settings/import?kind=money']}>
        <Routes>
          <Route path="/admin/settings/import" element={<OldImportPageRedirect />} />
          <Route path={IMPORT_PAGE_PATH} element={<Where />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('/admin/import?kind=money')).toBeTruthy();
  });

  it('every Import button opens the page at its own place, outside Settings', () => {
    expect(importPath('clients', true)).toBe('/admin/import?kind=clients');
    expect(importPath('money', true)).not.toMatch(/settings/);
  });
});
