// @vitest-environment jsdom
/**
 * "What's new" is a small bar that can be closed, never a popup (owner, 24 Dec 2026).
 * × keeps it closed until something newer arrives; "See what's new" opens the full list.
 * Fakes only. Run: pnpm -C apps/web test whats-new-bar.test.tsx
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const releases = vi.hoisted(() => ({ list: [] as { id: string; liveOn: string; needsAction?: boolean }[] }));

vi.mock('@/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ user: { id: 'u1', tenant_id: 't1', role: ['tenant_admin'] }, isLoading: false }),
}));
vi.mock('@/features/assistant/AssistantContext', () => ({ useAssistant: () => ({ startTour: vi.fn() }) }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({
  useEarlyFeatures: () => ({ early: true, switchOn: true, isLoading: false }),
  useIsReleased: () => () => false,
}));
vi.mock('@/features/whats-new/releases', () => ({
  get RELEASES() {
    return releases.list;
  },
}));
vi.mock('@shared/studioTime', async (orig) => ({
  ...(await orig<typeof import('@shared/studioTime')>()),
  studioDate: () => '2027-01-05',
}));
// What's new counts from the day features are checked against (releaseDay), here 5 Jan 2027.
vi.mock('@/features/whats-new/releaseDay', () => ({ releaseDay: () => '2027-01-05' }));
vi.mock('@/lib/monitoring/sendFeedback', () => ({ sendFeedback: vi.fn() }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: { count?: number }) => (o?.count !== undefined ? `${key}:${o.count}` : key),
    i18n: { language: 'en' },
  }),
}));

import { WhatsNewProvider } from '@/features/whats-new/WhatsNewContext';
import { WhatsNewBar } from '@/features/whats-new/WhatsNewBar';

function app(path = '/admin') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <WhatsNewProvider>
        <WhatsNewBar />
        <p>page</p>
      </WhatsNewProvider>
    </MemoryRouter>,
  );
}
const bar = () => screen.queryByRole('region', { name: 'whats_new.title' });

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("What's new bar", () => {
  it('is a bar in the page, never a popup, and counts what needs the studio', () => {
    releases.list = [
      { id: 'a', liveOn: '2027-01-02' },
      { id: 'b', liveOn: '2027-01-03', needsAction: true },
    ];
    app();
    expect(bar()).toHaveTextContent('whats_new.bar.count:2');
    expect(bar()).toHaveTextContent('whats_new.bar.need_you:1');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('names the one new thing when there is only one', () => {
    releases.list = [{ id: 'a', liveOn: '2027-01-02' }];
    app();
    expect(bar()).toHaveTextContent('whats_new.items.a.title');
  });

  it('× keeps it closed until something newer arrives', () => {
    releases.list = [{ id: 'a', liveOn: '2027-01-02' }];
    app();
    fireEvent.click(screen.getByRole('button', { name: 'whats_new.bar.close' }));
    expect(bar()).toBeNull();
    cleanup();

    app();
    expect(bar()).toBeNull();
    cleanup();

    releases.list = [...releases.list, { id: 'b', liveOn: '2027-01-04' }];
    app();
    expect(bar()).toHaveTextContent('whats_new.items.b.title');
  });

  it('"See what\'s new" opens the full list and closes the bar', () => {
    releases.list = [{ id: 'a', liveOn: '2027-01-02' }];
    app();
    fireEvent.click(screen.getByRole('button', { name: 'whats_new.bar.see_all' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(bar()).toBeNull();
  });

  it('only shows on the studio\'s admin pages', () => {
    releases.list = [{ id: 'a', liveOn: '2027-01-02' }];
    app('/classes');
    expect(bar()).toBeNull();
  });
});
