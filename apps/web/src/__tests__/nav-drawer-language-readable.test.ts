/**
 * Bug (26 Dec 2026): on phones, the language button in the menu could not be read. It was an
 * outline Button, whose text colour (--color-text-primary, dark) is made for light pages, and the
 * menu is dark. Studios and parents both saw a blank pill.
 * Guard: the dark menu uses its own text colour for its lines and buttons; no light-page button
 * styles (outline, ghost) are used inside it.
 * Run: pnpm -C apps/web test nav-drawer-language-readable
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(resolve(__dirname, '../components/Navigation/NavDrawer.tsx'), 'utf8');

describe('phone menu language button can be read (bug 26 Dec 2026)', () => {
  it('gives every unfilled button in the dark menu the menu text colour', () => {
    const buttons = source.split('<Button').slice(1).map((b) => b.slice(0, b.indexOf('>\n')));
    expect(buttons.length).toBeGreaterThan(0);
    for (const b of buttons) {
      const variant = /variant=["'](\w+)["']/.exec(b)?.[1] ?? 'default';
      // Filled buttons (secondary, primary, destructive) bring their own text colour.
      if (variant === 'outline' || variant === 'ghost') expect(b).toContain('text-[var(--nav-text)]');
    }
  });

  it('gives the language button the menu text colour', () => {
    const block = source.slice(source.indexOf('setLanguage(otherLanguage(language))'));
    const button = block.slice(0, block.indexOf('</button>'));
    expect(button).toContain('text-[var(--nav-text)]');
  });
});
