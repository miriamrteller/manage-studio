// @vitest-environment jsdom
/**
 * The studio's own ways to be paid (owner, 29 Dec 2026: "add other in payment options, eg zell,
 * custom"). On Settings › Online payments the studio adds a way it names itself (Zelle, Venmo …)
 * with what clients need to pay it, and may ask for a payment screenshot. Clients see it next to
 * the other ways on every payment page. Nothing goes through OpalSwift. EN + HE.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  cleanOwnWays,
  isOwnWayMethod,
  isPayDirectMethod,
  methodAsksForProof,
  newOwnWayId,
  OWN_WAYS_MAX,
  PAY_WAYS_COLUMNS,
  payDirectFromSettings,
} from '@shared/paymentMethods';
import { payWayLines } from '@shared/payText';
import { RELEASES } from '@shared/releases';
import { PayWaysSetting } from '@/features/settings/components/PayWaysSetting';
import { PayDirectChoice } from '@/features/pay-direct/PayDirectChoice';
import type { PayDirectView } from '@/features/pay-direct/payDirectService';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';
import copyEn from '@shared/i18n/copy-en.json';
import copyHe from '@shared/i18n/copy-he.json';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), functions: { invoke: vi.fn() } } }));

const state = vi.hoisted(() => ({
  released: true,
  saveWays: vi.fn(),
  ways: {} as Record<string, unknown>,
  view: null as unknown,
  choose: vi.fn(async (..._a: unknown[]) => undefined),
  proof: vi.fn(async (..._a: unknown[]) => undefined),
}));

vi.mock('@/features/whats-new/useEarlyFeatures', () => ({
  useIsReleased: () => (id: string) => id === 'own_pay_ways' && state.released,
}));
vi.mock('@/legal/useLegalDocument', () => ({ useTenantLegalProfile: () => ({ data: { profile: { phone: '' } } }) }));
vi.mock('@/features/jobs/hooks/usePhotoShop', async (orig) => ({
  ...(await orig<typeof import('@/features/jobs/hooks/usePhotoShop')>()),
  usePhotoShopEnabled: () => false,
}));
vi.mock('@/features/pay-direct/useStudioPayWays', () => ({
  useStudioPayWays: () => ({
    ways: {
      data: {
        accepts_bit: false, bit_phone: null, accepts_paypal: false, paypal_me: null, accepts_bank: false,
        bank_details: null, accepts_cash: false, cash_instructions: null, accepts_cheque: false,
        cheque_instructions: null, accepts_own: false, own_ways: [], ...state.ways,
      },
      isLoading: false,
    },
    save: { mutateAsync: state.saveWays, isPending: false },
  }),
  useStudioPayDirectWays: () => [],
}));
vi.mock('@/features/pay-direct/payDirectService', async (orig) => {
  const real = await orig<typeof import('@/features/pay-direct/payDirectService')>();
  return {
    ...real,
    PayDirectService: {
      ...real.PayDirectService,
      get: async () => state.view,
      choose: (...a: unknown[]) => state.choose(...a),
      sendProof: (...a: unknown[]) => state.proof(...a),
    },
  };
});

describe('Own ways: the rules (packages/shared)', () => {
  it('keeps at most 5 ways, each with a valid id and a name; drops anything else', () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ id: `w${i + 1}`, name: `Way ${i + 1}`, details: 'x', proof: true }));
    expect(cleanOwnWays(many)).toHaveLength(OWN_WAYS_MAX);
    expect(cleanOwnWays([
      { id: 'w1', name: '  Zelle ', details: 'Send to a@b.c', proof: true },
      { id: 'w1', name: 'Again', details: null, proof: false },
      { id: 'BAD ID', name: 'Venmo' },
      { id: 'w2', name: '   ' },
      'nonsense',
    ])).toEqual([{ id: 'w1', name: 'Zelle', details: 'Send to a@b.c', proof: true }]);
    expect(cleanOwnWays(null)).toEqual([]);
    expect(newOwnWayId([{ id: 'w1' }, { id: 'w3' }])).toBe('w2');
  });

  it('a client\'s choice is kept as own:<id>, like the database check', () => {
    expect(isOwnWayMethod('own:w1')).toBe(true);
    expect(isPayDirectMethod('own:w1')).toBe(true);
    expect(isPayDirectMethod('own:')).toBe(false);
    expect(isPayDirectMethod('own:<script>')).toBe(false);
    expect(isPayDirectMethod('zelle')).toBe(false);
  });

  it('clients see the ways only while the switch is on, after the built-in ways', () => {
    expect(PAY_WAYS_COLUMNS).toContain('accepts_own, own_ways');
    const row = { accepts_cash: true, accepts_own: true, own_ways: [{ id: 'w1', name: 'Zelle', details: 'Send to a@b.c', proof: true }] };
    expect(payDirectFromSettings(row)).toEqual({
      ways: [
        { method: 'cash', details: null },
        { method: 'own:w1', details: 'Send to a@b.c', name: 'Zelle', proof: true },
      ],
    });
    expect(payDirectFromSettings({ ...row, accepts_cash: false, accepts_own: false })).toBeNull();
    expect(payWayLines(row)).toEqual([
      { method: 'cash', text: null },
      { method: 'own:w1', text: 'Send to a@b.c', name: 'Zelle' },
    ]);
  });

  it('asks for a screenshot only when the studio ticked it', () => {
    const ways = [
      { method: 'own:w1' as const, details: null, name: 'Zelle', proof: true },
      { method: 'own:w2' as const, details: null, name: 'Venmo', proof: false },
    ];
    expect(methodAsksForProof('own:w1', ways)).toBe(true);
    expect(methodAsksForProof('own:w2', ways)).toBe(false);
    expect(methodAsksForProof('own:w9', ways)).toBe(false);
    expect(methodAsksForProof('bit', ways)).toBe(true);
    expect(methodAsksForProof('cash', ways)).toBe(false);
  });

  it('is on the release list with notes, and the email words, in EN and HE', () => {
    expect(RELEASES.find((r) => r.id === 'own_pay_ways')).toBeTruthy();
    expect(en.whats_new.items.own_pay_ways.title).toBeTruthy();
    expect(he.whats_new.items.own_pay_ways.title).toBeTruthy();
    expect(copyEn.pay_direct.by_own).toContain('{name}');
    expect(copyHe.pay_direct.by_own).toContain('{name}');
    expect(copyHe.pay_direct.way_own).toContain('{name}');
  });
});

describe('Settings › Online payments: Your own ways', () => {
  beforeEach(() => {
    setTenant('dance');
    setLanguage('en');
    state.released = true;
    state.ways = {};
    state.saveWays.mockReset();
  });

  const preview = () => within(screen.getByRole('region', { name: 'What your client sees' }));

  it('switching on opens one way to fill in; Save keeps its name, details and screenshot tick', async () => {
    renderInApp(<PayWaysSetting />, { path: '/admin/settings' });
    fireEvent.click(screen.getByRole('switch', { name: 'Your own ways' }));
    expect(state.saveWays.mock.calls[0][0]).toMatchObject({ accepts_own: true });
    expect(screen.getByText('Add a name so clients can see this way.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Zelle' } });
    fireEvent.change(screen.getByLabelText('What clients need to pay you'), { target: { value: 'Send to pay@studio.test' } });
    expect(preview().getByText('Pay by Zelle')).toBeTruthy();
    expect(preview().getByText('Send to pay@studio.test')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(state.saveWays).toHaveBeenCalledTimes(2));
    expect(state.saveWays.mock.calls[1][0]).toMatchObject({
      accepts_own: true,
      own_ways: [{ id: 'w1', name: 'Zelle', details: 'Send to pay@studio.test', proof: true }],
    });
  });

  it('adds another way, up to 5, and removes one', async () => {
    state.ways = { accepts_own: true, own_ways: [{ id: 'w1', name: 'Zelle', details: null, proof: true }] };
    renderInApp(<PayWaysSetting />, { path: '/admin/settings' });
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole('button', { name: 'Add another way' }));
    expect(screen.getAllByLabelText('Name')).toHaveLength(5);
    expect(screen.queryByRole('button', { name: 'Add another way' })).toBeNull();
    expect(screen.getByText('You can add up to 5 of your own ways.')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]);
    expect(screen.getAllByLabelText('Name')).toHaveLength(4);
    expect(preview().queryByText('Pay by Zelle')).toBeNull();
  });

  it('not released yet: no card, unless the studio already has it on', () => {
    state.released = false;
    const { unmount } = renderInApp(<PayWaysSetting />, { path: '/admin/settings' });
    expect(screen.queryByRole('switch', { name: 'Your own ways' })).toBeNull();
    unmount();
    state.ways = { accepts_own: true, own_ways: [{ id: 'w1', name: 'Zelle', details: null, proof: true }] };
    renderInApp(<PayWaysSetting />, { path: '/admin/settings' });
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Zelle');
  });

  it('Hebrew', () => {
    setLanguage('he');
    renderInApp(<PayWaysSetting />, { path: '/admin/settings' });
    fireEvent.click(screen.getByRole('switch', { name: 'דרכים משלכם' }));
    expect(screen.getByLabelText('מה הלקוחות צריכים כדי לשלם')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'הוספת דרך נוספת' })).toBeTruthy();
  });
});

describe('Payment page: the studio\'s own way', () => {
  const view = (proof: boolean): PayDirectView => ({
    ways: [
      { method: 'cash', details: null },
      { method: 'own:w1', details: 'Send to pay@studio.test', name: 'Zelle', proof },
    ],
    amountMinor: 25000,
    currency: 'ILS',
    payable: true,
    chosen: null,
    proofSentAt: null,
  });

  beforeEach(() => {
    setTenant('dance');
    setLanguage('en');
    state.proof.mockClear();
    state.choose.mockClear();
  });

  it('shows it by name with the studio\'s words, and sends the screenshot for it', async () => {
    state.view = view(true);
    renderInApp(<PayDirectChoice target={{ token: 't'.repeat(48) }} alsoOnline />, { path: '/pay/x' });
    fireEvent.click(await screen.findByRole('radio', { name: 'Pay by Zelle' }));
    expect(screen.getByText('Send to pay@studio.test')).toBeTruthy();
    const file = new File(['x'], 'pay.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Send payment screenshot'), { target: { files: [file] } });
    await waitFor(() => expect(state.proof).toHaveBeenCalled());
    expect(state.proof.mock.calls[0][2]).toBe('own:w1');
  });

  it('no screenshot asked: the client confirms instead', async () => {
    state.view = view(false);
    renderInApp(<PayDirectChoice target={{ token: 't'.repeat(48) }} />, { path: '/pay/x' });
    fireEvent.click(await screen.findByRole('radio', { name: 'Pay by Zelle' }));
    expect(screen.queryByLabelText('Send payment screenshot')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Confirm/ }));
    await waitFor(() => expect(state.choose).toHaveBeenCalled());
    expect(state.choose.mock.calls[0][1]).toBe('own:w1');
  });

  it('Hebrew', async () => {
    setLanguage('he');
    state.view = view(true);
    renderInApp(<PayDirectChoice target={{ token: 't'.repeat(48) }} />, { path: '/pay/x' });
    expect(await screen.findByRole('radio', { name: 'תשלום ב-Zelle' })).toBeTruthy();
  });
});
