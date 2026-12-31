// @vitest-environment jsdom
/**
 * Ask OpalSwift panel: asks, shows the answer and its guides, "Fill it in for me"
 * opens the form with the details (the admin still saves), "Show me how" starts the
 * tour, and the daily limit has its own message. Read-only: it never saves anything.
 * Run: pnpm -C apps/web test assistant-panel
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { AskResult } from '@/features/assistant/askAssistant';
import type { AssistantExchange } from '@/features/assistant/AssistantContext';
import type { AssistantReply } from '@shared/assistantReply';

const askAssistant = vi.fn<(input: unknown) => Promise<AskResult>>();
const askToLookFurther = vi.fn<(input: unknown) => Promise<AssistantReply | null>>();
vi.mock('@/features/assistant/askAssistant', () => ({
  askAssistant: (input: unknown) => askAssistant(input),
  askToLookFurther: (input: unknown) => askToLookFurther(input),
}));
const MENU = [{ path: '/admin/settings?tab=security', label: 'Settings › Security' }];
vi.mock('@/features/assistant/useAssistantMenu', () => ({ useAssistantMenu: () => MENU }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1' }) }));
// "Ask about your studio": off unless a test switches it on.
const studio = { available: false, on: false, isLoading: false, save: { mutate: vi.fn(), isPending: false, isError: false } };
const PEOPLE = [{ id: 'p1', name: 'Maya Thornby' }, { id: 'p2', name: 'Maya Pemberly' }];
vi.mock('@/features/assistant/askAboutStudio', () => ({
  useAskAboutStudio: () => studio,
  useStudioPeopleNames: (enabled: boolean) => ({ data: enabled ? PEOPLE : undefined, isLoading: false }),
  useStudioLookups: () => ['person_money', 'who_owes', 'income', 'contact', 'booked'],
}));
vi.mock('@/features/assistant/LookupAnswer', () => ({
  LookupAnswer: ({ lookup, refs }: { lookup: { kind: string; person: number | null }; refs: { n: number; ids: string[] }[] }) => (
    <output data-testid="lookup">{`${lookup.kind} ${lookup.person ?? '-'} ${JSON.stringify(refs)}`}</output>
  ),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o && 'count' in o ? `${k}:${String(o.count)}` : k),
    i18n: { language: 'en' },
  }),
}));

import { AssistantPanel, prefillTarget } from '@/features/assistant/AssistantPanel';

function Where() {
  const location = useLocation();
  return <output data-testid="where">{`${location.pathname} ${JSON.stringify(location.state)}`}</output>;
}

function Harness({ onShowMe }: { onShowMe: (id: string) => void }) {
  const [exchanges, setExchanges] = useState<AssistantExchange[]>([]);
  return (
    <MemoryRouter initialEntries={['/admin']}>
      <AssistantPanel
        isOpen
        onOpen={() => {}}
        onClose={() => {}}
        exchanges={exchanges}
        setExchanges={setExchanges}
        onShowMe={onShowMe}
      />
      <Routes>
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>
  );
}

function ask(text: string) {
  fireEvent.change(screen.getByLabelText('assistant.question_label'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'assistant.ask' }));
}

describe('Ask OpalSwift panel', () => {
  beforeEach(() => {
    askAssistant.mockReset();
    askToLookFurther.mockReset();
    studio.available = false;
    studio.on = false;
    studio.save.mutate.mockReset();
  });

  it('says answers can be wrong and not to type sensitive details', () => {
    render(<Harness onShowMe={() => {}} />);
    expect(screen.getByText('assistant.ai_notice')).toBeTruthy();
    expect(screen.getByText('assistant.sensitive_notice')).toBeTruthy();
  });

  it('shows the answer with its guides, fills the form in and starts the tour', async () => {
    askAssistant.mockResolvedValue({
      ok: true,
      remaining: 19,
      reply: {
        answer: 'Open Shoots and press New shoot.',
        guideIds: ['new_shoot'],
        showMe: 'new_shoot',
        openPage: null,
        unknown: false,
        unknownReason: null,
        prefill: { kind: 'new_shoot', clientName: 'Dana', startsAt: '2026-12-01T10:00' },
      },
    });
    const onShowMe = vi.fn();
    render(<Harness onShowMe={onShowMe} />);
    ask('How do I add a shoot for Dana on 1 December?');

    expect(await screen.findByText('Open Shoots and press New shoot.')).toBeTruthy();
    expect(askAssistant).toHaveBeenCalledWith(
      expect.objectContaining({ question: 'How do I add a shoot for Dana on 1 December?', language: 'en', route: '/admin', history: [] }),
    );
    expect(screen.getByRole('link', { name: 'help.topics.new_shoot.title' }).getAttribute('href')).toBe('/admin/help#help-new_shoot');
    expect(screen.getByText('assistant.remaining:19')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'assistant.fill_in' }));
    expect(screen.getByTestId('where').textContent).toBe(
      '/admin/projects {"newShoot":{"clientName":"Dana","startsAt":"2026-12-01T10:00"}}',
    );
    expect(screen.getByText('assistant.fill_in_done')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'assistant.show_me' }));
    expect(onShowMe).toHaveBeenCalledWith('new_shoot');
  });

  it('offers suggested questions as buttons, and pressing one asks it', async () => {
    askAssistant
      .mockResolvedValueOnce({
        ok: true,
        remaining: null,
        reply: {
          answer: 'Try one of these:', guideIds: [], showMe: null, openPage: null, unknown: false, unknownReason: null,
          prefill: null, suggestions: ['Who still owes me money?'],
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        remaining: null,
        reply: { answer: 'Two clients.', guideIds: [], showMe: null, openPage: null, unknown: false, unknownReason: null, prefill: null },
      });
    render(<Harness onShowMe={() => {}} />);
    ask('weather?');
    fireEvent.click(await screen.findByRole('button', { name: 'Who still owes me money?' }));
    await screen.findByText('Two clients.');
    expect(askAssistant).toHaveBeenLastCalledWith(expect.objectContaining({ question: 'Who still owes me money?' }));
  });

  it('sends earlier answers as history and says when a question was noted for a guide', async () => {
    askAssistant
      .mockResolvedValueOnce({
        ok: true,
        remaining: 19,
        reply: { answer: 'First.', guideIds: [], showMe: null, openPage: null, unknown: false, unknownReason: null, prefill: null },
      })
      .mockResolvedValueOnce({
        ok: true,
        remaining: 18,
        reply: { answer: "I don't know.", guideIds: [], showMe: null, openPage: null, unknown: true, unknownReason: 'missing_guide', prefill: null },
      });
    render(<Harness onShowMe={() => {}} />);
    ask('one');
    await screen.findByText('First.');
    ask('two');
    await screen.findByText('assistant.gap_noted');
    expect(askAssistant).toHaveBeenLastCalledWith(
      expect.objectContaining({ history: [{ role: 'user', text: 'one' }, { role: 'assistant', text: 'First.' }] }),
    );
  });

  it('offers Show me for a question that only asks for information, and opens nothing by itself', async () => {
    askAssistant.mockResolvedValue({
      ok: true,
      remaining: 19,
      reply: { answer: 'Seasons are under Classes.', guideIds: ['seasons'], showMe: null, openPage: null, unknown: false, unknownReason: null, prefill: null },
    });
    const onShowMe = vi.fn();
    render(<Harness onShowMe={onShowMe} />);
    ask('Where are my seasons?');
    await screen.findByText('Seasons are under Classes.');
    expect(screen.getByTestId('where').textContent).toBe('/admin null');
    fireEvent.click(screen.getByRole('button', { name: 'assistant.show_me' }));
    expect(onShowMe).toHaveBeenCalledWith('seasons');
  });

  it('sends the menu, and with no guide Show me opens the page the answer is about', async () => {
    askAssistant.mockResolvedValue({
      ok: true,
      remaining: 19,
      reply: {
        answer: 'Open Settings › Security and tick Two-step sign-in.',
        guideIds: [],
        showMe: null,
        openPage: '/admin/settings?tab=security',
        unknown: false,
        unknownReason: null,
        prefill: null,
      },
    });
    const onShowMe = vi.fn();
    render(<Harness onShowMe={onShowMe} />);
    ask('Where do I turn on two-step sign-in?');
    await screen.findByText(/Two-step sign-in/);
    expect(askAssistant).toHaveBeenLastCalledWith(expect.objectContaining({ menu: MENU }));
    expect(screen.getByTestId('where').textContent).toBe('/admin null');
    fireEvent.click(screen.getByRole('button', { name: 'assistant.show_me' }));
    expect(onShowMe).not.toHaveBeenCalled();
    expect(screen.getByTestId('where').textContent).toBe('/admin/settings null');
  });

  describe('look further when the guides don\'t answer (owner yes, 31 Dec 2026)', () => {
    const unknown: AssistantReply = {
      answer: "I don't know yet.", guideIds: [], showMe: null, openPage: null, unknown: true, unknownReason: 'missing_guide', prefill: null, lookFurtherId: '00000000-0000-4000-8000-000000000001',
    };
    it('says it is looking further, then shows the answer with where it came from and Show me', async () => {
      askAssistant.mockResolvedValueOnce({ ok: true, remaining: 19, reply: unknown });
      let found: (r: AssistantReply | null) => void = () => {};
      askToLookFurther.mockReturnValueOnce(new Promise((resolve) => { found = resolve; }));
      render(<Harness onShowMe={() => {}} />);
      ask('What other payment ways can I connect?');
      await screen.findByText('assistant.looking_further');
      fireEvent.change(screen.getByLabelText('assistant.question_label'), { target: { value: 'next' } });
      expect(screen.getByRole('button', { name: 'assistant.ask' })).toBeDisabled();
      expect(askToLookFurther).toHaveBeenCalledWith(
        expect.objectContaining({ question: 'What other payment ways can I connect?', askedId: '00000000-0000-4000-8000-000000000001', menu: MENU }),
      );
      found({ answer: 'Open Settings › Online payments.', guideIds: [], showMe: null, openPage: '/admin/settings?tab=payment', unknown: false, unknownReason: null, prefill: null, source: 'code' });
      await screen.findByText('Open Settings › Online payments.');
      expect(screen.getByText('assistant.from_code')).toBeTruthy();
      expect(screen.queryByText('assistant.gap_noted')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'assistant.show_me' }));
      expect(screen.getByTestId('where').textContent).toContain('/admin/settings');
    });
    it('keeps the first answer when nothing more is found, or it fails', async () => {
      askAssistant.mockResolvedValueOnce({ ok: true, remaining: 19, reply: unknown });
      askToLookFurther.mockResolvedValueOnce(null);
      render(<Harness onShowMe={() => {}} />);
      ask('Something odd?');
      await screen.findByText('assistant.gap_noted');
      expect(screen.queryByText('assistant.looking_further')).toBeNull();
      fireEvent.change(screen.getByLabelText('assistant.question_label'), { target: { value: 'next' } });
      await waitFor(() => expect(screen.getByRole('button', { name: 'assistant.ask' })).not.toBeDisabled());
    });
    it('only looks further when the server offers it, and once per question', async () => {
      askAssistant.mockResolvedValueOnce({ ok: true, remaining: 19, reply: { ...unknown, lookFurtherId: null } });
      render(<Harness onShowMe={() => {}} />);
      ask('Another?');
      await screen.findByText('assistant.gap_noted');
      expect(askToLookFurther).not.toHaveBeenCalled();
    });
  });

  it('stops asking at the daily limit', async () => {
    askAssistant.mockResolvedValue({ ok: false, code: 'daily_limit' });
    render(<Harness onShowMe={() => {}} />);
    ask('one more');
    expect(await screen.findByText('assistant.errors.daily_limit')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('assistant.question_label'), { target: { value: 'again' } });
    await waitFor(() => expect((screen.getByRole('button', { name: 'assistant.ask' }) as HTMLButtonElement).disabled).toBe(true));
  });

  it('says so when the whole platform has used up today\'s questions', async () => {
    askAssistant.mockResolvedValue({ ok: false, code: 'platform_limit' });
    render(<Harness onShowMe={() => {}} />);
    ask('one');
    expect(await screen.findByText('assistant.errors.platform_limit')).toBeTruthy();
  });

  it('sends a package prefill to Packages', () => {
    expect(prefillTarget({ kind: 'package', name: 'Family', price: '900', durationHours: '1.5' })).toEqual({
      path: '/admin/bookings/packages',
      state: { newPackage: { name: 'Family', price: '900', durationHours: '1.5' } },
    });
  });

  describe('ask about your studio (owner yes, 24 Dec 2026)', () => {
    const lookupReply = (lookup: { kind: 'person_money' | 'who_owes' | 'income' | 'contact'; person: number | null }): AskResult => ({
      ok: true,
      remaining: 19,
      reply: { answer: '', guideIds: [], showMe: null, openPage: null, unknown: false, unknownReason: null, prefill: null, lookup: { ...lookup, period: 'this_month' } },
    });

    it('offers the switch once, off by default, and Not now hides it', () => {
      studio.available = true;
      render(<Harness onShowMe={() => {}} />);
      fireEvent.click(screen.getByRole('button', { name: 'assistant.studio.turn_on' }));
      expect(studio.save.mutate).toHaveBeenCalledWith(true);
      fireEvent.click(screen.getByRole('button', { name: 'assistant.studio.not_now' }));
      expect(screen.queryByText('assistant.studio.turn_on_title')).toBeNull();
    });

    it('sends the question with the names swapped, never the names, and the app answers from the records', async () => {
      studio.available = true;
      studio.on = true;
      askAssistant.mockResolvedValue(lookupReply({ kind: 'person_money', person: 1 }));
      render(<Harness onShowMe={() => {}} />);
      ask('Did Maya Thornby pay yet?');
      await waitFor(() => expect(screen.getByTestId('lookup').textContent).toBe('person_money 1 [{"n":1,"typed":"Maya Thornby","ids":["p1"]}]'));
      expect(askAssistant).toHaveBeenCalledWith(expect.objectContaining({ question: 'Did [person 1] pay yet?', studioData: true }));
      expect(JSON.stringify(askAssistant.mock.calls)).not.toContain('Maya');
      // The chat shows what was typed.
      expect(screen.getByText('Did Maya Thornby pay yet?')).toBeTruthy();
      // A follow-up sends the earlier answer only as which lookup ran.
      askAssistant.mockResolvedValue(lookupReply({ kind: 'contact', person: 1 }));
      ask('and her phone?');
      await waitFor(() => expect(askAssistant).toHaveBeenCalledTimes(2));
      expect(askAssistant.mock.calls[1][0]).toEqual(
        expect.objectContaining({
          history: [
            { role: 'user', text: 'Did [person 1] pay yet?' },
            { role: 'assistant', text: '(Looked up: person_money, [person 1].)' },
          ],
        }),
      );
    });

    it('a suggested question runs at once, with nothing sent', () => {
      studio.available = true;
      studio.on = true;
      render(<Harness onShowMe={() => {}} />);
      fireEvent.click(screen.getByRole('button', { name: 'assistant.studio.chip_who_owes' }));
      expect(screen.getByTestId('lookup').textContent).toBe('who_owes - []');
      expect(askAssistant).not.toHaveBeenCalled();
    });

    it('when it is off, nothing is swapped and studio data is not asked for', async () => {
      askAssistant.mockResolvedValue({ ok: true, remaining: 19, reply: { answer: 'Open Clients.', guideIds: [], showMe: null, openPage: null, unknown: false, unknownReason: null, prefill: null } });
      render(<Harness onShowMe={() => {}} />);
      ask('Did Maya Thornby pay yet?');
      await waitFor(() => expect(askAssistant).toHaveBeenCalledWith(expect.objectContaining({ question: 'Did Maya Thornby pay yet?', studioData: false })));
    });

    it('a records question with no lookup yet says so kindly and offers what it can check', async () => {
      studio.available = true;
      studio.on = true;
      askAssistant.mockResolvedValue({ ok: true, remaining: 18, reply: { answer: 'x', guideIds: [], showMe: null, openPage: null, unknown: true, unknownReason: 'no_lookup', prefill: null, lookup: null } });
      render(<Harness onShowMe={() => {}} />);
      ask('Whose birthday is it this week?');
      await waitFor(() => expect(screen.getByText('assistant.studio.no_lookup')).toBeTruthy());
      expect(screen.getByText('assistant.studio.no_lookup_noted')).toBeTruthy();
    });
  });
});
