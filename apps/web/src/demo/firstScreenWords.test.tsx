import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { act, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * The first screen's wording downloads after the page's code. Anything drawn before it is in shows
 * bare keys ("common.loading"), as the example studios did for a moment each time they opened.
 */
const wording = vi.hoisted(() => {
  let arrive = () => {};
  const arrived = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  return { arrived, arrive: () => arrive() };
});

vi.mock('@/i18n/bundles.he', async (importOriginal) => {
  await wording.arrived;
  return await importOriginal();
});
vi.mock('../App', async () => {
  const { useTranslation } = await import('react-i18next');
  return {
    default: function FirstScreen() {
      const { t } = useTranslation();
      return <p>{t('common.loading')}</p>;
    },
  };
});

afterEach(() => {
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/');
});

describe('the first screen waits for its wording', () => {
  it('an example studio draws nothing until its language has loaded, then the words', async () => {
    window.history.replaceState(null, '', '/?lang=he');
    document.body.innerHTML = '<div id="root"></div>';
    vi.resetModules();
    await act(async () => {
      await import('./main');
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    const root = document.getElementById('root');
    expect(root?.textContent).toBe('');

    await act(async () => wording.arrive());
    await waitFor(() => expect(root?.textContent).toContain('טוען'));
    expect(root?.textContent).not.toContain('common.');
  });

  it('every page that starts the app waits for it', () => {
    const src = join(__dirname, '..');
    const starters = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.|__tests__/.test(file))
      .map((file) => join(src, file))
      .filter((file) => readFileSync(file, 'utf8').includes('createRoot('));
    expect(starters.map((file) => relative(src, file)).sort()).toEqual(['demo/main.tsx', 'main.tsx']);
    for (const file of starters) {
      const code = readFileSync(file, 'utf8');
      expect(/i18nReady\s*\.catch/.test(code), `${relative(src, file)} draws before its wording is in`).toBe(true);
    }
  });
});
