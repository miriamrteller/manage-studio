// @vitest-environment jsdom
/**
 * Takbull's in-checkout window: only Takbull's own messages, from our iframe, for our order,
 * count, and even then only as a reason to ask our server. "Paid" comes from the server alone.
 * These use mocked responses only; real sandbox runs are listed in docs/plans/TAKBULL-INTEGRATION.md.
 */
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import {
  TakbullPaymentShell,
  TAKBULL_ORIGIN,
  readTakbullResult,
  takbullFrameHeight,
  takbullUniqIdFromUrl,
} from '../features/enrolment/components/TakbullPaymentShell';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke } } }));
vi.mock('@/lib/tenantProviderRouting', () => ({ isPhoneBrowser: () => false }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key,
    i18n: { language: 'en' },
  }),
}));

beforeAll(() => {
  // jsdom has no <dialog> methods.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
});

afterEach(() => {
  cleanup();
  invoke.mockReset();
  vi.useRealTimers();
});

const PAGE = 'https://api.takbull.co.il/PaymentGateway?orderUniqId=order-1';

describe('reading Takbull messages', () => {
  const frame = {} as Window;
  const reply = (value: unknown) => ({ message: 'paymentreplay', value });

  it('accepts only Takbull, our iframe and our order', () => {
    const ok = { origin: TAKBULL_ORIGIN, source: frame, data: reply({ InternalCode: 0, uniqId: 'order-1' }) };
    expect(readTakbullResult(ok as never, frame, 'order-1')).toEqual({ internalCode: 0, uniqId: 'order-1' });
    expect(readTakbullResult({ ...ok, origin: 'https://evil.test' } as never, frame, 'order-1')).toBeNull();
    expect(readTakbullResult({ ...ok, source: {} } as never, frame, 'order-1')).toBeNull();
    expect(readTakbullResult(ok as never, frame, 'order-2')).toBeNull();
    expect(readTakbullResult({ ...ok, data: { message: 'other', value: {} } } as never, frame, 'order-1')).toBeNull();
    expect(readTakbullResult({ ...ok, data: reply({ InternalCode: '5', uniqId: 'order-1' }) } as never, frame, 'order-1'))
      .toEqual({ internalCode: 5, uniqId: 'order-1' });
  });

  it('reads heights as numbers or numeric strings, and the order from the page address', () => {
    expect(takbullFrameHeight(640)).toBe(640);
    expect(takbullFrameHeight('700')).toBe(700);
    expect(takbullFrameHeight(0)).toBeNull();
    expect(takbullFrameHeight(-5)).toBeNull();
    expect(takbullFrameHeight('abc')).toBeNull();
    expect(takbullFrameHeight(Infinity)).toBeNull();
    expect(takbullFrameHeight({ message: 'paymentreplay' })).toBeNull();
    expect(takbullFrameHeight(99999)).toBe(1400);
    expect(takbullUniqIdFromUrl(PAGE)).toBe('order-1');
    expect(takbullUniqIdFromUrl('not a url')).toBeNull();
  });
});

describe('TakbullPaymentShell', () => {
  it('shows Takbull’s page in a titled window that allows payment', () => {
    invoke.mockResolvedValue({ data: { paid: false }, error: null });
    render(<TakbullPaymentShell engagementId="eng-1" pageUrl={PAGE} onPaid={() => {}} onPrevious={() => {}} />);
    const iframe = screen.getByTitle('Secure card payment page') as HTMLIFrameElement;
    expect(iframe.src).toBe(PAGE);
    expect(iframe.getAttribute('allow')).toBe('payment');
    expect(screen.getByRole('button', { name: 'common.close' })).toBeTruthy();
  });

  it('a success message alone never marks it paid; the server does', async () => {
    vi.useFakeTimers();
    invoke.mockResolvedValue({ data: { paid: false }, error: null });
    const onPaid = vi.fn();
    render(<TakbullPaymentShell engagementId="eng-1" pageUrl={PAGE} onPaid={onPaid} onPrevious={() => {}} />);
    const iframe = screen.getByTitle('Secure card payment page') as HTMLIFrameElement;

    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', {
        origin: TAKBULL_ORIGIN,
        source: iframe.contentWindow,
        data: { message: 'paymentreplay', value: { InternalCode: 0, uniqId: 'order-1' } },
      }));
      await vi.advanceTimersByTimeAsync(10);
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(invoke).toHaveBeenCalled();
    expect(onPaid).not.toHaveBeenCalled();
    expect(screen.getByText('payment_successful.checking_title')).toBeTruthy();

    invoke.mockResolvedValue({ data: { paid: true }, error: null });
    await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
    expect(onPaid).toHaveBeenCalledTimes(1);
  });

  it('ignores messages from anywhere else', async () => {
    vi.useFakeTimers();
    invoke.mockResolvedValue({ data: { paid: false }, error: null });
    render(<TakbullPaymentShell engagementId="eng-1" pageUrl={PAGE} onPaid={() => {}} onPrevious={() => {}} />);
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', {
        origin: 'https://evil.test',
        data: { message: 'paymentreplay', value: { InternalCode: 0, uniqId: 'order-1' } },
      }));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(invoke).not.toHaveBeenCalled();
    expect(screen.queryByText('payment_successful.checking_title')).toBeNull();
  });

  it('stops asking after a while and says so', async () => {
    vi.useFakeTimers();
    invoke.mockResolvedValue({ data: { paid: false }, error: null });
    render(<TakbullPaymentShell engagementId="eng-1" pageUrl={PAGE} onPaid={() => {}} onPrevious={() => {}} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(125_000); });
    const calls = invoke.mock.calls.length;
    expect(screen.getByText(/haven’t received confirmation/)).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(invoke.mock.calls.length).toBe(calls);
  });
});
