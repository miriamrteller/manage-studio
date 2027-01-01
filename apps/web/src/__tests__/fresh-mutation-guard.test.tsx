/**
 * Guard (prevention for #1341, 31 Dec 2026). React Query gives a mutation its new options only in an
 * effect after the screen updates, so a press that lands in between runs the function of the render
 * before, with its values: the "Don't send to clients" tick saved every old payment instead of the
 * ones a search had found. @/lib/useMutation reads the newest functions instead, so:
 *  1. nothing in the app imports useMutation from @tanstack/react-query except that file;
 *  2. a press always runs the functions of the last committed render.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { useRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// React Query keeping the options of the first render: the moment before its effect runs.
vi.mock('@tanstack/react-query', async (orig) => {
  const real = await orig<typeof import('@tanstack/react-query')>();
  return {
    ...real,
    useMutation: (options: Parameters<typeof real.useMutation>[0], client?: Parameters<typeof real.useMutation>[1]) => {
      const first = useRef(options);
      return real.useMutation(first.current, client);
    },
  };
});

import { useMutation } from '@/lib/useMutation';

const src = resolve(__dirname, '..');

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

function Saver({ value, saved }: { value: string; saved: string[] }) {
  // The first render has no onSuccess: the newest one's must still run.
  const save = useMutation({ mutationFn: async () => { saved.push(value); }, ...(value === 'before' ? {} : { onSuccess: () => saved.push(`done ${value}`) }) });
  return <button onClick={() => save.mutate()}>Save</button>;
}

describe('a press runs the newest mutation (guard, prevention for #1341)', () => {
  it('nothing imports useMutation from @tanstack/react-query but @/lib/useMutation', () => {
    const bad = files(src)
      .filter((f) => !f.endsWith(join('lib', 'useMutation.ts')))
      .filter((f) => {
        const text = readFileSync(f, 'utf8');
        return (
          /(?:import|export)\s*\{[^}]*\buseMutation\b[^}]*\}\s*from\s*['"]@tanstack\/react-query['"]/.test(text) ||
          (/import\s*\*\s*as\s+\w+\s+from\s*['"]@tanstack\/react-query['"]/.test(text) && /\.useMutation\(/.test(text)) ||
          /import\(\s*['"]@tanstack\/react-query['"]\s*\)[\s\S]{0,80}useMutation/.test(text)
        );
      })
      .map((f) => relative(src, f));
    expect(bad, 'Import useMutation from @/lib/useMutation').toEqual([]);
  });

  it('uses the values on the screen when pressed, even before React Query has its new options', async () => {
    const saved: string[] = [];
    const tree = (value: string) => (
      <QueryClientProvider client={new QueryClient()}>
        <Saver value={value} saved={saved} />
      </QueryClientProvider>
    );
    const { rerender } = render(tree('before'));
    rerender(tree('after'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toEqual(['after', 'done after']));
  });
});
