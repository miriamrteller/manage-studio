// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const svc = vi.hoisted(() => ({ fetch: vi.fn(), decide: vi.fn(), idea: vi.fn() }));
vi.mock('@/features/platform/services/feedbackAdminService', async (orig) => ({
  ...(await orig<typeof import('@/features/platform/services/feedbackAdminService')>()),
  fetchFeedback: () => svc.fetch(),
}));
vi.mock('@/features/ideas/ideaService', () => ({
  decideIdea: (...a: unknown[]) => svc.decide(...a),
  studioIdea: (...a: unknown[]) => svc.idea(...a),
}));
vi.mock('@/lib/supabase', () => ({ supabase: {} }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) =>
      vars?.name !== undefined ? `${vars.name} (${vars.count})` : vars?.round !== undefined ? `${key}:${vars.round}/${vars.max}` : key,
    i18n: { language: 'en' },
  }),
}));

import { FeedbackInbox } from '../features/platform/components/FeedbackInbox';
import StudioIdeaPage from '../pages/StudioIdeaPage';

const plan = {
  what: 'Parents see classes left',
  where: 'Portal home page',
  todo: 'Nothing',
  fits: ['dance'],
  sensible: true,
  breaking: false,
  breaking_note: '',
  recommend: 'build',
  reason: 'Fewer questions',
  decline_line: 'Not right for now.',
  fit_counts: [{ skin: 'dance', name: 'Dance studio', studios: 6 }],
};
const idea = (stage: string) => ({
  id: 'i1',
  kind: 'idea',
  message: 'Show cards left',
  route: null,
  screenshot_path: null,
  status: 'new',
  created_at: '2026-12-21T09:00:00Z',
  studio_name: 'Test Studio',
  subdomain: 'teststudio',
  industry: 'Dance studio',
  sender_email: null,
  idea_stage: stage,
  idea_plan: plan,
  idea_changes: ['Also on receipts'],
  idea_full_plan: '## Screens\nA classes-left line on the portal home.',
});

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Platform > Feedback: studio ideas', () => {
  it('shows only the stage while the studio is still shaping the plan', async () => {
    svc.fetch.mockResolvedValue([idea('with_studio')]);
    wrap(<FeedbackInbox />);
    expect(await screen.findByText('platform_feedback.idea_stages.with_studio')).toBeTruthy();
    expect(screen.queryByText('platform_feedback.build')).toBeNull();
    expect(screen.queryByText('Parents see classes left')).toBeNull();
  });

  it('final version: plan, who it helps, changes, and Build it', async () => {
    svc.fetch.mockResolvedValue([idea('with_owner')]);
    svc.decide.mockResolvedValue(undefined);
    wrap(<FeedbackInbox />);
    const card = (await screen.findByText('Show cards left')).closest('li')!;
    expect(within(card).getByText('Parents see classes left')).toBeTruthy();
    expect(within(card).getByText('Dance studio (6)')).toBeTruthy();
    expect(within(card).getByText('Also on receipts')).toBeTruthy();
    // The planning run's full plan, folded away under its heading.
    expect(within(card).getByText('platform_feedback.full_plan')).toBeTruthy();
    expect(within(card).getByText(/A classes-left line on the portal home/)).toBeTruthy();
    fireEvent.click(within(card).getByText('platform_feedback.build'));
    await waitFor(() => expect(svc.decide).toHaveBeenCalledWith('i1', 'build', undefined));
  });

  it('Not doing is prefilled with the kind line, which she can change', async () => {
    svc.fetch.mockResolvedValue([idea('with_owner')]);
    svc.decide.mockResolvedValue(undefined);
    wrap(<FeedbackInbox />);
    fireEvent.click(await screen.findByText('platform_feedback.not_doing'));
    const box = screen.getByLabelText('platform_feedback.note_label') as HTMLTextAreaElement;
    expect(box.value).toBe('Not right for now.');
    fireEvent.change(box, { target: { value: 'Maybe next year.' } });
    fireEvent.click(screen.getByText('platform_feedback.send_not_doing'));
    await waitFor(() => expect(svc.decide).toHaveBeenCalledWith('i1', 'not_doing', 'Maybe next year.'));
  });
});

describe('Studio idea page', () => {
  const studio = (stage: string, rounds = 0) => ({
    id: 'i1',
    message: 'Show cards left',
    stage,
    plan: { what: 'Parents see classes left', where: 'Portal home page', todo: 'Nothing' },
    rounds,
    maxRounds: 2,
  });
  const page = (path: string) =>
    wrap(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/admin/ideas/:id" element={<StudioIdeaPage />} />
        </Routes>
      </MemoryRouter>,
    );

  it('the email\'s yes link confirms on arrival', async () => {
    svc.idea.mockImplementation((_id: string, act: { action: string }) =>
      Promise.resolve(studio(act.action === 'accept' ? 'with_owner' : 'with_studio')),
    );
    page('/admin/ideas/i1?answer=yes');
    expect(await screen.findByText('studio_idea.stages.with_owner')).toBeTruthy();
    expect(svc.idea).toHaveBeenCalledWith('i1', { action: 'accept' });
  });

  it('suggest changes sends the text; no more changes after the last round', async () => {
    svc.idea.mockImplementation((_id: string, act: { action: string }) =>
      Promise.resolve(act.action === 'suggest' ? studio('with_studio', 2) : studio('with_studio', 1)),
    );
    page('/admin/ideas/i1');
    fireEvent.click(await screen.findByText('studio_idea.suggest'));
    expect(screen.getByText(/studio_idea.round:2\/2/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/studio_idea.changes_label/), { target: { value: 'Also on receipts' } });
    fireEvent.click(screen.getByText('studio_idea.send'));
    await waitFor(() => expect(svc.idea).toHaveBeenCalledWith('i1', { action: 'suggest', text: 'Also on receipts' }));
    await waitFor(() => expect(screen.queryByText('studio_idea.suggest')).toBeNull());
    expect(screen.getByText('studio_idea.yes')).toBeTruthy();
  });
});
