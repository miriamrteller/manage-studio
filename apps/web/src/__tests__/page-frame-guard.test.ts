/**
 * Every pop-up drawn over the page is one the keyboard can use: DialogBox / useDialogBox
 * (components/ui/dialog-box), Dialog, Modal or a library's own. Eleven were once plain boxes on a
 * dark layer: they had no name, Tab went on behind them and Escape did nothing.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '..');
/** A layer over the whole page. */
const LAYER = /className="[^"]*\bfixed\b[^"]*\b(?:inset-0|inset-inline-0)\b/;
const USABLE = /components\/ui\/(?:dialog-box|dialog|modal)'|@base-ui\/react\/dialog/;
/** The dialogs themselves, and the menu, which keeps its own Tab and Escape. */
const OWN = new Set(['components/ui/dialog.tsx', 'components/Navigation/NavDrawer.tsx']);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' || name === 'demo' ? [] : files(path);
    return name.endsWith('.tsx') ? [path] : [];
  });
}

/** Screens that stand alone, outside AppLayout, which draws the one <main> of every other page. */
const STANDS_ALONE = new Set([
  'layouts/AppLayout.tsx',
  'components/OpalSwiftShell.tsx',
  'components/ErrorBoundary.tsx',
  'components/DevStudioPicker.tsx',
  'pages/EmbedInquirePage.tsx',
  'pages/LegalPackPrintPage.tsx',
  'router.tsx',
]);

it('no page draws a second <main> inside the app frame', () => {
  const second = files(SRC)
    .filter((path) => /^\s*(?:return \(\s*)?<main[ >]/m.test(readFileSync(path, 'utf8')))
    .map((path) => relative(SRC, path))
    .filter((name) => !STANDS_ALONE.has(name));
  expect(second, 'Use a <div>: AppLayout has the <main>').toEqual([]);
});

describe('pop-up boxes', () => {
  it('no pop-up is a plain box on a dark layer', () => {
    const plain = files(SRC)
      .map((path) => ({ name: relative(SRC, path), code: readFileSync(path, 'utf8') }))
      .filter(({ name, code }) => !OWN.has(name) && LAYER.test(code) && !USABLE.test(code))
      .map(({ name }) => name);
    expect(plain, 'Put the box in DialogBox (components/ui/dialog-box)').toEqual([]);
  });
});
