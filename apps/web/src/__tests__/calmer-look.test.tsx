// @vitest-environment jsdom
/**
 * The calmer look (owner, 26 Dec 2026, design check). Every studio's Home starts with the same
 * quick buttons, led by Ask for a payment, with one main button; the words for the packages button
 * follow the same tick as where it goes; and the look is only on the studio's work pages.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@/i18n/i18n';

const state = vi.hoisted(() => ({ released: true, classes: false }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => state.released }));
vi.mock('@/hooks/useWorkModes', () => ({ useWorkModes: () => ({ classes: state.classes }) }));
vi.mock('@/features/ask-payment/AskForPaymentDialog', () => ({ AskForPaymentDialog: () => <p>ask-dialog</p> }));

import { QuickActionsRow } from '@/features/admin-dashboard/components/QuickActionsRow';

const buttons = () => screen.getAllByRole('button').map((b) => ({ name: b.textContent, main: b.className.includes('btn-primary') }));

beforeEach(() => {
  state.released = true;
  state.classes = false;
});

describe('Home quick buttons', () => {
  it('a studio without classes gets Ask for a payment first, as the one main button', async () => {
    render(<MemoryRouter><QuickActionsRow /></MemoryRouter>);
    expect(buttons()).toEqual([
      { name: 'Ask for a payment', main: true },
      { name: 'Manage packages', main: false },
      { name: 'Record a payment', main: false },
      { name: 'Send a message', main: false },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Ask for a payment' }));
    expect(await screen.findByText('ask-dialog')).toBeTruthy();
  });

  it('a class studio says Manage classes', () => {
    state.classes = true;
    render(<MemoryRouter><QuickActionsRow /></MemoryRouter>);
    expect(screen.getByRole('button', { name: 'Manage classes' })).toBeTruthy();
  });

  it('before the calmer look reaches the studio, the buttons stay as they were', () => {
    state.released = false;
    state.classes = true;
    render(<MemoryRouter><QuickActionsRow /></MemoryRouter>);
    expect(buttons().map((b) => b.name)).toEqual(['Manage classes', 'Record a payment', 'Send a message']);
    expect(buttons().every((b) => b.main)).toBe(true);
  });
});

describe('the look is only on the studio work pages', () => {
  it('every calmer-look style rule is scoped to the studio work pages or its own class', () => {
    const css = readFileSync(join(__dirname, '../index.css'), 'utf8');
    // Rules that change buttons or fonts must start with html[data-studio-workspace], which
    // AppLayout sets only on /admin and /teach once calmer_look is out for the studio.
    for (const selector of ['.btn-secondary.btn-secondary', 'td .btn-primary.btn-primary', ' body {']) {
      const line = css.split('\n').find((l) => l.includes(selector) && l.includes('{'));
      expect(line, selector).toMatch(/^html\[data-studio-workspace\]/);
    }
  });
});
