// @vitest-environment jsdom
/**
 * "What's new" never covers a first-run step (terms, password, sign-in check): it waits
 * until they are done. Fakes only.
 * Run: pnpm -C apps/web test whats-new-first-run.test.tsx
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useState } from 'react';

vi.mock('@/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ user: { id: 'u1', tenant_id: 't1', role: ['tenant_admin'] }, isLoading: false }),
}));
vi.mock('@/features/assistant/AssistantContext', () => ({ useAssistant: () => ({ startTour: vi.fn() }) }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({
  useEarlyFeatures: () => ({ early: true, switchOn: false, isLoading: false }),
  useIsReleased: () => () => false,
}));
vi.mock('@/features/whats-new/releases', () => ({ RELEASES: [{ id: 'early_features', liveOn: '2000-01-01' }] }));
vi.mock('@/features/whats-new/availability', async (orig) => ({
  ...(await orig<typeof import('@/features/whats-new/availability')>()),
  popupItems: (releases: unknown[]) => releases,
}));
vi.mock('@/lib/monitoring/sendFeedback', () => ({ sendFeedback: vi.fn() }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

import { WhatsNewProvider } from '@/features/whats-new/WhatsNewContext';
import { WhatsNewBar } from '@/features/whats-new/WhatsNewBar';
import { useFirstRunStep } from '@/lib/firstRunSteps';

let finishStep: () => void = () => {};
function TermsStep() {
  const [showing, setShowing] = useState(true);
  finishStep = () => setShowing(false);
  useFirstRunStep(showing);
  return showing ? <p>terms step</p> : null;
}

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("What's new and first-run steps", () => {
  it('waits while the terms step shows, then shows the bar', async () => {
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <WhatsNewProvider>
          <WhatsNewBar />
          <TermsStep />
        </WhatsNewProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText('terms step')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'whats_new.title' })).toBeNull();

    act(() => finishStep());
    expect(await screen.findByRole('region', { name: 'whats_new.title' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the bar straight away when there is no first-run step', async () => {
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <WhatsNewProvider>
          <WhatsNewBar />
          <p>home</p>
        </WhatsNewProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByRole('region', { name: 'whats_new.title' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
