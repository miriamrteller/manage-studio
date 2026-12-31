// @vitest-environment jsdom
/**
 * The osek patur limit on the screen (owner, 31 Dec 2026): the warning at the top of Finance, the
 * quiet box, its panels, hiding it, money from elsewhere, and the switch for the email.
 * Run: pnpm -C apps/web test osek-patur-card.test.tsx
 */
import '@testing-library/jest-dom/vitest';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '@/i18n/i18n';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';

const db = vi.hoisted(() => ({
  year: null as unknown as Record<string, unknown>,
  readError: null as { message: string } | null,
  writeError: null as { message: string } | null,
  writes: [] as Record<string, unknown>[],
  calls: [] as [string, unknown][],
  owed: [] as { amountMinor: number; currency: string; dueDate: string | null }[],
  owedError: null as Error | null,
  owedAsked: [] as boolean[],
  classes: false,
}));

vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1', currency: 'ILS' }) }));
vi.mock('@/hooks/useWorkModes', () => ({ useWorkModes: () => ({ classes: db.classes, projects: true, appointments: false, families: false }) }));
vi.mock('@/features/finance-admin/hooks/useOwed', () => ({
  useOwed: ({ enabled }: { enabled: boolean }) => {
    db.owedAsked.push(enabled);
    return { clients: [], items: db.owed, isLoading: false, error: db.owedError };
  },
}));
vi.mock('@/features/finance-admin/components/FinanceCharts', () => ({ FinanceCharts: () => null }));
vi.mock('@/features/finance-admin/components/VatPeriodSummaryCard', () => ({ VatPeriodSummaryCard: () => null }));
vi.mock('@/features/finance-admin/components/DocumentsNotIssuedCard', () => ({ DocumentsNotIssuedCard: () => null }));
vi.mock('@/features/finance-admin/todo/PaymentsTodo', () => ({ PaymentsTodoTile: () => null }));
vi.mock('@/features/finance-admin/agent/AgentLinkCard', () => ({ AgentLinkCard: () => null, useAgentLinkOn: () => false }));
vi.mock('@/features/finance-admin/receipts/ReceiptsForAccountant', () => ({ ReceiptsForAccountant: () => null, useReceiptsForAccountantOn: () => false }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));
vi.mock('@/hooks/useHasFeature', () => ({ useHasFeature: () => ({ hasFeature: () => false, isLoading: false }) }));
vi.mock('@/features/finance-admin/hooks/useFinanceSummary', () => ({
  useFinanceSummary: () => ({ summary: { net_revenue_minor: 0, payment_count: 0, outstanding_engagements: 0, failed_payments_7d: 0, net_expenses_minor: 0 }, isLoading: false, error: null }),
  useOutstandingEngagements: () => ({ engagements: [], hasActiveSeason: false, isLoading: false }),
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: async (name: string, args: unknown) => {
      db.calls.push([name, args]);
      if (name === 'get_osek_patur_year') return { data: db.readError ? null : { ...db.year }, error: db.readError };
      return { data: null, error: db.writeError };
    },
    from: () => ({
      upsert: async (row: Record<string, unknown>) => {
        if (db.writeError) return { error: db.writeError };
        db.writes.push(row);
        const { tenant_id: _t, year: _y, ...change } = row;
        Object.assign(db.year, change);
        return { error: null };
      },
      select: () => ({ eq: () => ({ single: async () => ({ data: { osek_patur_emails: true }, error: null }) }) }),
    }),
  },
}));

import { OsekPaturCard } from '@/features/finance-admin/osek-patur/OsekPaturCard';
import { FinanceHub } from '@/features/finance-admin/components/FinanceHub';
import { OsekPaturEmailsSetting } from '@/features/finance-admin/osek-patur/OsekPaturEmailsSetting';
import { useOsekPatur } from '@/features/finance-admin/osek-patur/useOsekPatur';

function Card() {
  const { osekPatur, error } = useOsekPatur();
  if (error) return <p>failed</p>;
  return osekPatur ? <OsekPaturCard osekPatur={osekPatur} /> : <p>nothing</p>;
}
const show = (ui: ReactNode = <Card />) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
/** Text as read, without the marks that keep amounts in order in Hebrew. */
const text = () => (document.body.textContent ?? '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ');

beforeEach(async () => {
  localStorage.clear();
  Object.assign(db, {
    year: { today: '2026-06-18', status: 'osek_patur', currency: 'ILS', months: [1_400_000, 1_500_000, 1_700_000, 1_400_000, 1_750_000, 1_090_000], elsewhere_minor: 0, hidden_step: null },
    readError: null, writeError: null, writes: [], calls: [], owed: [], owedError: null, owedAsked: [], classes: false,
  });
  await i18n.changeLanguage('en');
});
afterEach(() => cleanup());

describe('the warning', () => {
  it('says the month at this pace, with the months open and the same figures in a table', async () => {
    show();
    expect(await screen.findByRole('heading', { name: "At this pace, you'll need to be an osek murshe by August" })).toBeInTheDocument();
    expect(text()).toContain("You've received 71% of the osek patur limit, before expenses. There's ₪34,433 left until the end of December.");
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '71');
    expect(document.querySelectorAll('[data-month]')).toHaveLength(12);
    const button = screen.getByRole('button', { name: en.osek_patur.links.table });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(button);
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows).toHaveLength(13);
    expect(rows[1]).toHaveTextContent('January₪14,000–');
    expect(rows[8]).toHaveTextContent('August–₪127,000');
  });

  it('in Hebrew too', async () => {
    await i18n.changeLanguage('he');
    show();
    expect(await screen.findByRole('heading', { name: 'בקצב הזה, תצטרכו לעבור לעוסק מורשה עד אוגוסט' })).toBeInTheDocument();
    expect(text()).toContain('נשארו 34,433 ₪ עד סוף דצמבר');
  });

  it('the info box: all income counts, two years to go back, each fact with its source', async () => {
    show();
    const button = await screen.findByRole('button', { name: en.osek_patur.links.info });
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(text()).toContain('All income counts. The limit is on what your business is paid before expenses, not on your profit.');
    expect(text()).toContain('two years in a row');
    const links = screen.getAllByRole('link').filter((a) => a.getAttribute('target') === '_blank');
    expect(links.map((a) => new URL(a.getAttribute('href')!).host)).toEqual(['www.btl.gov.il', 'www.btl.gov.il', 'www.gov.il', 'www.gov.il']);
    fireEvent.click(button);
    expect(text()).not.toContain('two years in a row');
  });

  it('what clients owe can bring the louder one; when it can\'t be read, it says so', async () => {
    db.owed = [{ amountMinor: 3_500_000, currency: 'ILS', dueDate: null }, { amountMinor: 900, currency: 'ILS', dueDate: '2027-02-01' }];
    show();
    expect(await screen.findByRole('heading', { name: en.osek_patur.title.soon })).toBeInTheDocument();
    expect(text()).toContain('You have ₪35,000 still waiting to be paid.');
    cleanup();
    db.owed = [];
    db.owedError = new Error('down');
    show();
    expect(await screen.findByText(en.osek_patur.owed_failed)).toBeInTheDocument();
  });

  it('once over, asks to contact the accountant and links to the business status', async () => {
    db.year.months = [13_000_000];
    show();
    expect(await screen.findByRole('heading', { name: en.osek_patur.title.over })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: en.osek_patur.links.already_murshe })).toHaveAttribute('href', '/admin/settings?tab=legal');
  });

  it('with last year\'s limit, says which year it is of', async () => {
    db.year.today = '2099-06-18';
    show();
    expect(await screen.findByText(/We don't have the 2099 limit yet/)).toBeInTheDocument();
  });
});

describe('hiding it', () => {
  it('"Hide for now" saves this step, and it goes quiet with the months behind a link', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: en.osek_patur.links.hide }));
    await waitFor(() => expect(db.writes).toEqual([{ tenant_id: 't1', year: 2026, hidden_step: 'close' }]));
    const months = await screen.findByRole('button', { name: en.osek_patur.links.see_months });
    expect(screen.queryByRole('button', { name: en.osek_patur.links.hide })).not.toBeInTheDocument();
    expect(document.querySelectorAll('[data-month]')).toHaveLength(0);
    fireEvent.click(months);
    expect(document.querySelectorAll('[data-month]')).toHaveLength(12);
  });

  it('a save that fails says so, and the warning stays', async () => {
    db.writeError = { message: 'down' };
    show();
    fireEvent.click(await screen.findByRole('button', { name: en.osek_patur.links.hide }));
    expect(await screen.findByRole('alert')).toHaveTextContent(en.osek_patur.links.hide_failed);
    expect(screen.getByRole('button', { name: en.osek_patur.links.hide })).toBeEnabled();
  });

  it('a louder step shows again', async () => {
    db.year = { ...db.year, months: [11_500_000], hidden_step: 'close' };
    show();
    expect(await screen.findByRole('button', { name: en.osek_patur.links.hide })).toBeInTheDocument();
  });
});

describe('money from elsewhere', () => {
  const box = async () => {
    fireEvent.click(await screen.findByRole('button', { name: en.osek_patur.links.elsewhere }));
    return screen.getByRole('textbox', { name: en.osek_patur.elsewhere.amount });
  };

  it('saves itself in agorot, and the count moves', async () => {
    show();
    const input = await box();
    fireEvent.change(input, { target: { value: '18,000' } });
    fireEvent.blur(input);
    await waitFor(() => expect(db.writes).toEqual([{ tenant_id: 't1', year: 2026, elsewhere_minor: 1_800_000 }]));
    await waitFor(() => expect(text()).toContain('₪106,400 received'));
    expect(text()).toContain(en.osek_patur.months.elsewhere);
    fireEvent.blur(input);
    expect(db.writes).toHaveLength(1);
  });

  it('words are not saved, and it says what to type; emptied, it is nothing', async () => {
    db.year.elsewhere_minor = 1_800_000;
    show();
    const input = await box();
    expect(input).toHaveValue('18000');
    fireEvent.change(input, { target: { value: 'about 5' } });
    fireEvent.blur(input);
    expect(await screen.findByText(en.osek_patur.elsewhere.not_amount)).toBeInTheDocument();
    expect(db.writes).toEqual([]);
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    await waitFor(() => expect(db.writes).toEqual([{ tenant_id: 't1', year: 2026, elsewhere_minor: 0 }]));
  });

  it('a save that fails keeps what was typed', async () => {
    db.writeError = { message: 'down' };
    show();
    const input = await box();
    fireEvent.change(input, { target: { value: '500' } });
    fireEvent.blur(input);
    expect(await screen.findByRole('alert')).toHaveTextContent(en.common.saveFailed);
    expect(input).toHaveValue('500');
  });
});

describe('the quiet box', () => {
  it('says where the year ends at this pace, or the month it passes', async () => {
    db.year.months = [800_000, 800_000, 800_000, 800_000, 800_000, 480_000];
    show();
    expect(await screen.findByRole('heading', { name: 'Osek patur limit, 2026' })).toBeInTheDocument();
    expect(text()).toContain("At this pace, you'd end the year at about ₪97,000, under the limit.");
    cleanup();
    db.year = { ...db.year, today: '2026-03-31', months: [2_000_000, 2_000_000, 2_000_000] };
    show();
    expect(await screen.findByText("At this pace, you'll need to be an osek murshe by July.")).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Osek patur limit, 2026' })).toBeInTheDocument();
  });

  it('rounding never says a figure over the limit is under it', async () => {
    db.year = { ...db.year, today: '2026-06-30', months: [6_075_000] };
    show();
    expect(await screen.findByText(/end the year at about ₪122,000, under the limit/)).toBeInTheDocument();
  });

  it('a studio with no money at the start of the year is told a first year may count differently', async () => {
    db.year = { ...db.year, today: '2026-12-31', months: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1_500_000, 1_500_000, 1_500_000] };
    show();
    expect(await screen.findByText(en.osek_patur.first_year)).toBeInTheDocument();
    expect(text()).toContain("At this pace, you'd end the year at about ₪45,000.");
    expect(text()).not.toContain('under the limit');
    fireEvent.click(screen.getByRole('button', { name: en.osek_patur.links.see_months }));
    expect(text()).toContain('uses your average since October');
  });

  it('how it is counted: the limit with its source and day; the groups line only where classes are taught', async () => {
    db.year.months = [100];
    show();
    fireEvent.click(await screen.findByRole('button', { name: en.osek_patur.links.counted }));
    expect(text()).toContain('Limit for 2026: ₪122,833. Israel Tax Authority. Checked on');
    expect(text()).not.toContain('groups of 5');
    cleanup();
    db.classes = true;
    show();
    fireEvent.click(await screen.findByRole('button', { name: en.osek_patur.links.counted }));
    expect(text()).toContain('groups of 5');
  });
});

describe('its place on the Finance page', () => {
  const isAbove = () => {
    const card = document.querySelector('[data-step]')!;
    return Boolean(card.compareDocumentPosition(screen.getByText(en.finance.hub.metric_revenue)) & Node.DOCUMENT_POSITION_FOLLOWING);
  };

  it('a warning is above the figures; hidden, it moves under them with the keyboard on its heading', async () => {
    show(<FinanceHub />);
    fireEvent.click(await screen.findByRole('button', { name: en.osek_patur.links.hide }));
    await waitFor(() => expect(isAbove()).toBe(false));
    expect(screen.getByRole('heading', { name: /osek murshe by August/ })).toHaveFocus();
  });

  it('typing that brings a warning keeps the box, the field and the typing where they are', async () => {
    db.year.months = [800_000, 800_000, 800_000, 800_000, 800_000, 480_000];
    show(<FinanceHub />);
    fireEvent.click(await screen.findByRole('button', { name: en.osek_patur.links.elsewhere }));
    const input = screen.getByRole('textbox', { name: en.osek_patur.elsewhere.amount });
    input.focus();
    fireEvent.change(input, { target: { value: '45000' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(document.querySelector('[data-step]')).toHaveAttribute('data-step', 'close'));
    expect(input).toBeInTheDocument();
    expect(input).toHaveFocus();
    expect(isAbove()).toBe(false);
    cleanup();
    show(<FinanceHub />);
    await screen.findByRole('button', { name: en.osek_patur.links.hide });
    expect(isAbove()).toBe(true);
  });

  it('a failed read says so, with a way to try again', async () => {
    db.readError = { message: 'down' };
    show(<FinanceHub />);
    expect(await screen.findByText(en.osek_patur.load_failed)).toBeInTheDocument();
    db.readError = null;
    fireEvent.click(screen.getByRole('button', { name: en.common.try_again }));
    expect(await screen.findByRole('meter')).toBeInTheDocument();
  });
});

describe('who sees it', () => {
  it.each([['osek_murshe', 'ILS'], ['company', 'ILS'], ['not_registered', 'ILS'], [null, 'ILS'], ['osek_patur', 'USD']])('not %s in %s, and what clients owe isn\'t read for it', async (status, currency) => {
    Object.assign(db.year, { status, currency });
    show();
    await waitFor(() => expect(db.calls).toHaveLength(1));
    expect(await screen.findByText('nothing')).toBeInTheDocument();
    expect(db.owedAsked).not.toContain(true);
  });

  it('a failed read is an error, never an empty year', async () => {
    db.readError = { message: 'down' };
    show();
    expect(await screen.findByText('failed')).toBeInTheDocument();
  });
});

describe('the switch for the email', () => {
  it('is on until switched off, and only for an osek patur', async () => {
    show(<OsekPaturEmailsSetting />);
    const toggle = await screen.findByRole('switch', { name: en.settings.features.osek_patur_label });
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    await waitFor(() => expect(db.calls).toContainEqual(['set_osek_patur_emails', { p_tenant_id: 't1', p_on: false }]));
    await waitFor(() => expect(toggle).not.toBeChecked());
    cleanup();
    db.readError = { message: 'down' };
    show(<OsekPaturEmailsSetting />);
    expect(await screen.findByRole('alert')).toHaveTextContent(en.osek_patur.load_failed);
    db.readError = null;
    fireEvent.click(screen.getByRole('button', { name: en.common.try_again }));
    expect(await screen.findByRole('switch')).toBeInTheDocument();
    cleanup();
    db.year.status = 'osek_murshe';
    db.calls = [];
    show(<OsekPaturEmailsSetting />);
    await waitFor(() => expect(db.calls).toHaveLength(1));
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });
});

it('Hebrew has every line English has', () => {
  const keys = (o: object, at = ''): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, `${at}${k}.`) : [`${at}${k}`]));
  expect(keys(he.osek_patur)).toEqual(keys(en.osek_patur));
});
