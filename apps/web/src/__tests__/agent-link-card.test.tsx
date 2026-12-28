// @vitest-environment jsdom
/**
 * Finance › "Use your own AI assistant" (owner yes, 28 Dec 2026): one question (a name), the
 * link shown once with how to add it, every link listed with when it was last used, and
 * Switch off. In English and Hebrew.
 * Run: pnpm -C apps/web test agent-link-card.test.tsx
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const KEY = `osk_${'c3'.repeat(24)}`;
const h = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  switchOff: vi.fn(),
}));

vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1' }) }));
vi.mock('@/features/finance-admin/agent/agentLinkService', () => ({
  AgentLinkService: { list: h.list, create: h.create, switchOff: h.switchOff },
}));

import i18n from '@/i18n/i18n';
import { AgentLinkCard } from '@/features/finance-admin/agent/AgentLinkCard';

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <I18nextProvider i18n={i18n}>
        <AgentLinkCard />
      </I18nextProvider>
    </QueryClientProvider>,
  );

beforeEach(async () => {
  await i18n.changeLanguage('en');
  h.list.mockResolvedValue([
    {
      id: 'l1',
      name: 'Old laptop',
      show_names: false,
      created_at: '2026-11-01T10:00:00Z',
      switched_off_at: null,
      last_used_at: null,
      reads_day: null,
      reads_count: 0,
    },
  ]);
  h.create.mockResolvedValue({ id: 'l2', key: KEY });
  h.switchOff.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('AgentLinkCard', () => {
  it('makes a link with the name prefilled and names hidden, then shows it once with steps', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Make a private link' }));
    expect(screen.getByLabelText('Name')).toHaveProperty('value', 'My AI assistant');
    expect(screen.getByRole('switch', { name: 'Show client names' })).toHaveProperty('checked', false);
    fireEvent.click(screen.getByRole('button', { name: 'Make link' }));
    await waitFor(() => expect(h.create).toHaveBeenCalledWith('My AI assistant', false));
    expect(await screen.findByText(`https://opalswift.com/api/agent/${KEY}`)).toBeTruthy();
    expect(screen.getByText('In Claude, open Customize, then Connectors.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Grok' }));
    expect(screen.getByText(`grok mcp add --transport http opalswift https://opalswift.com/api/agent/${KEY}`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText(`https://opalswift.com/api/agent/${KEY}`)).toBeNull();
  });

  it('lists links and switches one off', async () => {
    show();
    expect(await screen.findByText('Not used yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Switch off' }));
    await waitFor(() => expect(h.switchOff).toHaveBeenCalledWith('l1'));
  });

  it('reads in Hebrew', async () => {
    await i18n.changeLanguage('he');
    show();
    expect(screen.getByText('עוזר ה-AI שלך')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'יצירת קישור פרטי' })).toBeTruthy();
  });
});
