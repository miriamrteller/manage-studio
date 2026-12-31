/**
 * Takbull PR 7: a studio opens its own Takbull account with OpalSwift's keys (CreateAccount,
 * OpalSwift pays). Prefill from the legal details; the password, ID and bank details go to
 * Takbull only; the new keys are saved through save_opened_takbull_account. Fake database and
 * the mock Takbull only.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
import {
  accountOutcome,
  buildCreateAccountRequest,
  businessTypeFor,
  inputProblems,
  loadOpenAccountPrefill,
  mccFor,
  openStudioTakbullAccount,
  passwordProblems,
  splitAddress,
  splitName,
  type OpenAccountInput,
} from '../../../../supabase/functions/_shared/payments/takbull/open-account';
import { TakbullApiError } from '../../../../supabase/functions/_shared/payments/takbull/client';
import { DatabaseFailedError, isDatabaseFailure } from '../../../../supabase/functions/_shared/edge-runtime/must-read';
import { RETRY_DAYS } from '../../../../supabase/functions/_shared/payments/takbull/platform-billing-charge';
import { PLATFORM_HQ_SUBDOMAIN } from '@shared/platformPlan';
import { MockTakbullApi } from '../../../../supabase/functions/_shared/payments/takbull/mock';

const TENANT = '00000000-0000-4000-8000-0000000000aa';
const USER = '00000000-0000-4000-8000-0000000000bb';

const GOOD: OpenAccountInput = {
  loginEmail: 'owner@lens.test', password: 'Strong#Pass1', businessName: 'Lens Studio Ltd', businessNumber: '515555555',
  businessType: 2, businessEmail: 'owner@lens.test', phone: '0501234567', street: 'Herzl 1', city: 'Tel Aviv',
  ownerFirstName: 'Dana', ownerLastName: 'Levi', ownerIdNumber: '123456782', bankCode: '12', branchCode: '345', accountNumber: '678901',
};

function seed(extra: { opened?: boolean; packageId?: string | null; mayOpen?: boolean } = {}) {
  const fake = makeFakeSupabase({
    tenants: [{
      id: TENANT, name: 'Lens Studio', contact_email: 'studio@lens.test',
      takbull_account_opened_at: extra.opened ? '2026-11-10T10:00:00Z' : null,
      legal_profile: { legal_name: 'Lens Studio Ltd', business_status: 'company', business_number: '515555555', email: 'owner@lens.test', phone: '0501234567', address: 'Herzl 1, Tel Aviv' },
    }],
    user_profiles: [{ id: USER, person_id: 'p1' }],
    people: [{ id: 'p1', name: 'Dana Levi' }],
    platform_billing_settings: [{ id: true, takbull_child_package_id: extra.packageId === undefined ? 'pkg-1' : extra.packageId }],
  } as Record<string, Array<Record<string, unknown>>>);
  // card_account_open_for: the database's one rule (a paid plan, or the platform owner's pick).
  // begin_takbull_account: one opening at a time (supabase/tests/card-onboarding tests the real one).
  const row = fake.db.tables.tenants[0];
  const rpc = vi.fn(async (fn: string): Promise<{ data: unknown; error: { message: string } | null }> => {
    if (fn === 'card_account_open_for') return { data: extra.mayOpen !== false, error: null };
    if (fn === 'begin_takbull_account') {
      if (row.takbull_account_opened_at) return { data: 'already_opened', error: null };
      if (row.takbull_account_opening_at) return { data: 'unclear', error: null };
      row.takbull_account_opening_at = '2026-12-30T03:00:00Z';
      return { data: 'go', error: null };
    }
    if (fn === 'save_opened_takbull_account') row.takbull_account_opened_at = '2026-12-30T03:00:01Z';
    return { data: null, error: null };
  });
  (fake.client as unknown as { rpc: typeof rpc }).rpc = rpc;
  return { ...fake, rpc };
}

/** The same client, whose n-th read or function call answers as supabase-js does when it fails. */
function failNth(client: object, n: number) {
  const seen: string[] = [];
  const failed = { data: null, error: { message: 'canceling statement due to statement timeout', code: '57014' } };
  const wrap = (q: object, table: string): object => new Proxy(q, {
    get(target, key) {
      const value = Reflect.get(target, key) as unknown;
      if (typeof value !== 'function') return value;
      if (key === 'single' || key === 'maybeSingle') {
        return () => (seen.push(table) === n ? Promise.resolve(failed) : value.call(target));
      }
      if (key === 'then') return value.bind(target);
      return (...args: unknown[]) => wrap(value.apply(target, args) as object, table);
    },
  });
  return {
    seen,
    client: new Proxy(client, {
      get(target, key) {
        const value = Reflect.get(target, key) as (...a: unknown[]) => unknown;
        if (key === 'from') return (table: string) => wrap(value.call(target, table) as object, table);
        if (key === 'rpc') return (...a: unknown[]) => (seen.push(String(a[0])) === n ? Promise.resolve(failed) : value.apply(target, a));
        return value;
      },
    }),
  };
}

describe('helpers', () => {
  it('maps the business status to Takbull\'s business type; unregistered has none', () => {
    expect(businessTypeFor('osek_murshe')).toBe(1);
    expect(businessTypeFor('company')).toBe(2);
    expect(businessTypeFor('osek_patur')).toBe(3);
    expect(businessTypeFor('not_registered')).toBeNull();
  });
  it('checks Takbull\'s password rule', () => {
    expect(passwordProblems('Strong#Pass1')).toEqual([]);
    expect(passwordProblems('weak')).toEqual(['length', 'upper', 'digit', 'special']);
  });
  it('splits names and addresses', () => {
    expect(splitName('Dana Levi Cohen')).toEqual({ first: 'Dana', last: 'Levi Cohen' });
    expect(splitAddress('Herzl 1, Tel Aviv')).toEqual({ street: 'Herzl 1', city: 'Tel Aviv' });
    expect(splitAddress('Herzl 1')).toEqual({ street: 'Herzl 1', city: '' });
  });
  it('names missing or wrong fields, never their values', () => {
    expect(inputProblems(GOOD)).toEqual([]);
    expect(inputProblems({ ...GOOD, bankCode: '', password: 'short', loginEmail: 'x', ownerIdNumber: 'abc' }).sort())
      .toEqual(['bankCode', 'loginEmail', 'ownerIdNumber', 'password']);
  });
});

describe('the request', () => {
  it('has OpalSwift pay, with the package when one is set', () => {
    const r = buildCreateAccountRequest(GOOD, 'pkg-1');
    expect(r).toMatchObject({
      Email: 'owner@lens.test', SubscriptionPayer: 'Parent', PackageUniqId: 'pkg-1',
      MerchantDetails: { Name: 'Lens Studio Ltd', BusinessType: 2, IdentityNumber: '123456782', bankcode: '12', branchcode: '345', accountnumber: '678901', City: 'Tel Aviv' },
    });
    // The studio's own line of business, or Takbull's general one.
    expect(r.MerchantDetails.Mcc).toBe('7399');
    expect(buildCreateAccountRequest(GOOD, 'pkg-1', mccFor({ skin: 'photographer', teachesClasses: false })).MerchantDetails.Mcc).toBe('7221');
    expect(mccFor({ skin: 'generic', teachesClasses: true })).toBe('8299');
  });
  it('reads Takbull\'s answers', () => {
    expect(accountOutcome({ ErrorCode: 0, MerchantId: 'm', ApiKey: 'k', ApiSecret: 's' })).toMatchObject({ ok: true, clearingFailed: false });
    // UPay's part didn't finish, or a free package: the account and its keys are real, so they are kept.
    expect(accountOutcome({ ErrorCode: 1, ApiKey: 'k', ApiSecret: 's' })).toMatchObject({ ok: true, clearingFailed: true });
    expect(accountOutcome({ ErrorCode: 600111, ApiKey: 'k', ApiSecret: 's' })).toMatchObject({ ok: true, clearingFailed: true, apiKey: 'k' });
    expect(accountOutcome({ ErrorCode: 600125 })).toMatchObject({ ok: false, code: 'unfinished' });
    expect(accountOutcome({ ErrorCode: 600126 })).toMatchObject({ ok: false, code: 'payment_unclear' });
    expect(accountOutcome({ ErrorCode: 0, ApiKey: null })).toMatchObject({ ok: false, code: 'no_keys' });
    expect(accountOutcome({ ErrorCode: 600109 })).toMatchObject({ code: 'email_taken' });
    expect(accountOutcome({ ErrorCode: 600128, ErrorMessage: 'duplicate BusinessNumber' })).toMatchObject({ code: 'details_rejected', message: 'duplicate BusinessNumber' });
    expect(accountOutcome({ ErrorCode: 600108 })).toMatchObject({ code: 'not_allowed' });
    expect(accountOutcome({ ErrorCode: 600113 })).toMatchObject({ code: 'payment_required' });
    expect(accountOutcome({ ErrorCode: 600116 })).toMatchObject({ code: 'takbull_error' });
    // "Unexpected internal error": Takbull doesn't say nothing was charged.
    expect(accountOutcome({ ErrorCode: 600115 })).toMatchObject({ code: 'payment_unclear' });
  });
});

describe('prefill', () => {
  it('fills the business and owner details we already know', async () => {
    const { client } = seed();
    const p = await loadOpenAccountPrefill(client as never, TENANT, USER);
    expect(p).toMatchObject({
      opened: false, businessName: 'Lens Studio Ltd', businessNumber: '515555555', businessType: 2,
      businessEmail: 'owner@lens.test', phone: '0501234567', street: 'Herzl 1', city: 'Tel Aviv',
      ownerFirstName: 'Dana', ownerLastName: 'Levi',
    });
  });
});

describe('opening the account', () => {
  it('opens it with OpalSwift\'s keys and saves the new keys', async () => {
    const { client, rpc } = seed({ packageId: 'pkg-1' });
    const api = new MockTakbullApi();
    const r = await openStudioTakbullAccount(client as never, { tenantId: TENANT, userId: USER, fields: GOOD }, { api });
    expect(r).toEqual({ ok: true, merchantId: 'mock-mid-1', clearingFailed: false });
    expect(api.accounts[0]).toMatchObject({ SubscriptionPayer: 'Parent', PackageUniqId: 'pkg-1' });
    expect(rpc).toHaveBeenCalledWith('save_opened_takbull_account', {
      p_tenant_id: TENANT, p_actor_id: USER, p_api_key: 'mock-child-key-1', p_api_secret: 'mock-child-secret-1', p_merchant_id: 'mock-mid-1',
    });
    // The answer to the browser carries no keys.
    expect(JSON.stringify(r)).not.toContain('mock-child');
  });

  it('calls nothing when details are missing', async () => {
    const { client, rpc } = seed();
    const api = new MockTakbullApi();
    const r = await openStudioTakbullAccount(client as never, { tenantId: TENANT, userId: USER, fields: { ...GOOD, accountNumber: '' } }, { api });
    expect(r).toEqual({ ok: false, code: 'invalid_input', fields: ['accountNumber'] });
    expect(api.accounts).toHaveLength(0);
    expect(rpc).not.toHaveBeenCalledWith('save_opened_takbull_account', expect.anything());
  });

  it('refuses a studio on a free trial (the database rule says no) and sends nothing', async () => {
    const { client, rpc } = seed({ mayOpen: false });
    const api = new MockTakbullApi();
    expect(await openStudioTakbullAccount(client as never, { tenantId: TENANT, userId: USER, fields: GOOD }, { api }))
      .toEqual({ ok: false, code: 'not_available' });
    expect(rpc).toHaveBeenCalledWith('card_account_open_for', { p_tenant_id: TENANT });
    expect(api.accounts).toHaveLength(0);
    expect(rpc).not.toHaveBeenCalledWith('save_opened_takbull_account', expect.anything());
  });

  it('without a package nothing is opened (it would be a free account with no cards), and OpalSwift is told', async () => {
    const { client } = seed({ packageId: null });
    const api = new MockTakbullApi();
    const alert = vi.fn(async () => {});
    expect(await openStudioTakbullAccount(client as never, { tenantId: TENANT, userId: USER, fields: GOOD }, { api, alert }))
      .toEqual({ ok: false, code: 'not_set_up' });
    expect(api.accounts).toHaveLength(0);
    expect(alert).toHaveBeenCalledWith({ kind: 'not_set_up', tenantId: TENANT, merchantId: undefined });
  });

  /** Takbull answers these in turn; the request each answered is kept. */
  function answering(...answers: Array<Record<string, unknown>>) {
    const sent: Array<{ mcc: string }> = [];
    const api = { createAccount: async (r: { MerchantDetails: { Mcc: string } }) => {
      sent.push({ mcc: r.MerchantDetails.Mcc });
      return answers[Math.min(sent.length, answers.length) - 1];
    } };
    return { api: api as never, sent };
  }
  const KEYS = { ApiKey: 'k', ApiSecret: 's', MerchantId: 'm9' };

  it('paid but unfinished (600125): the same request goes once more, then OpalSwift is told and no other account can be opened', async () => {
    const { client } = seed();
    const alert = vi.fn(async () => {});
    const once = answering({ ErrorCode: 600125 }, { ErrorCode: 0, ...KEYS });
    expect(await openStudioTakbullAccount(client as never, { tenantId: TENANT, userId: USER, fields: GOOD }, { api: once.api, alert }))
      .toEqual({ ok: true, merchantId: 'm9', clearingFailed: false });
    expect(alert).toHaveBeenLastCalledWith({ kind: 'opened', tenantId: TENANT, merchantId: 'm9' });
    const twice = answering({ ErrorCode: 600125 });
    expect(await openStudioTakbullAccount(seed().client as never, { tenantId: TENANT, userId: USER, fields: GOOD }, { api: twice.api, alert }))
      .toMatchObject({ ok: false, code: 'payment_unclear' });
    expect(twice.sent).toHaveLength(2);
    expect(alert).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'unfinished' }));
  });

  it('a payment Takbull cannot confirm (600126) is never sent again', async () => {
    const { client } = seed();
    const alert = vi.fn(async () => {});
    const t = answering({ ErrorCode: 600126 });
    expect(await openStudioTakbullAccount(client as never, { tenantId: TENANT, userId: USER, fields: GOOD }, { api: t.api, alert }))
      .toMatchObject({ ok: false, code: 'payment_unclear' });
    expect(t.sent).toHaveLength(1);
    expect(alert).toHaveBeenCalledWith(expect.objectContaining({ kind: 'payment_unclear' }));
  });

  it('UPay did not finish (600111): the keys are saved, the studio is told, and so is OpalSwift', async () => {
    const { client, rpc } = seed();
    const alert = vi.fn(async () => {});
    const t = answering({ ErrorCode: 600111, ...KEYS });
    expect(await openStudioTakbullAccount(client as never, { tenantId: TENANT, userId: USER, fields: GOOD }, { api: t.api, alert }))
      .toEqual({ ok: true, merchantId: 'm9', clearingFailed: true });
    expect(rpc).toHaveBeenCalledWith('save_opened_takbull_account', expect.objectContaining({ p_api_key: 'k', p_merchant_id: 'm9' }));
    expect(alert).toHaveBeenCalledWith({ kind: 'clearing_failed', tenantId: TENANT, merchantId: 'm9' });
  });

  it('a failed alert email never hides that the account opened', async () => {
    const { client } = seed();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await openStudioTakbullAccount(client as never, { tenantId: TENANT, userId: USER, fields: GOOD }, {
      api: new MockTakbullApi(), alert: async () => { throw new Error('mail down'); },
    })).toMatchObject({ ok: true });
    spy.mockRestore();
  });

  it('opens only one account per studio', async () => {
    const { client } = seed({ opened: true });
    const api = new MockTakbullApi();
    expect(await openStudioTakbullAccount(client as never, { tenantId: TENANT, userId: USER, fields: GOOD }, { api }))
      .toEqual({ ok: false, code: 'already_opened' });
    expect(api.accounts).toHaveLength(0);
  });

  it('passes on Takbull\'s refusal and saves nothing', async () => {
    const { client, rpc } = seed();
    const api = new MockTakbullApi();
    await openStudioTakbullAccount(seed().client as never, { tenantId: TENANT, userId: USER, fields: GOOD }, { api });
    const again = await openStudioTakbullAccount(client as never, { tenantId: TENANT, userId: USER, fields: GOOD }, { api });
    expect(again).toMatchObject({ ok: false, code: 'email_taken' });
    expect(rpc).not.toHaveBeenCalledWith('save_opened_takbull_account', expect.anything());
  });

  it('says not set up when OpalSwift has no keys on this site', async () => {
    const { client } = seed();
    vi.stubGlobal('Deno', { env: { get: () => undefined } });
    const r = await openStudioTakbullAccount(client as never, { tenantId: TENANT, userId: USER, fields: GOOD });
    expect(r).toEqual({ ok: false, code: 'not_set_up' });
    vi.unstubAllGlobals();
  });
});

/**
 * Takbull charges OpalSwift's card when it opens an account, so an opening is like a payment: a
 * failed look-up opens nothing, and nothing is ever sent twice while the first may have worked.
 */
describe('never pays for the same studio twice', () => {
  const open = (client: unknown, deps: Record<string, unknown>) =>
    openStudioTakbullAccount(client as never, { tenantId: TENANT, userId: USER, fields: GOOD }, deps as never);

  it('whichever look-up fails: nothing is sent, and the next press opens it once', async () => {
    const all = failNth(seed().client, 0);
    await open(all.client, { api: new MockTakbullApi() });
    expect(all.seen).toEqual(['card_account_open_for', 'tenants', 'platform_billing_settings', 'begin_takbull_account', 'save_opened_takbull_account']);
    for (let n = 1; n <= 4; n += 1) {
      const { client } = seed();
      const api = new MockTakbullApi();
      const alert = vi.fn(async () => {});
      await expect(open(failNth(client, n).client, { api, alert }), all.seen[n - 1]).rejects.toBeInstanceOf(DatabaseFailedError);
      expect(api.accounts, all.seen[n - 1]).toHaveLength(0);
      // Not told "no package is saved" because we couldn't look.
      expect(alert, all.seen[n - 1]).not.toHaveBeenCalled();
      expect(await open(client, { api, alert })).toMatchObject({ ok: true });
      expect(api.accounts, all.seen[n - 1]).toHaveLength(1);
    }
  });

  it('two presses at once, even with another login email: one account', async () => {
    const { client } = seed();
    const api = new MockTakbullApi();
    const answers = await Promise.all([
      open(client, { api }),
      openStudioTakbullAccount(client as never, { tenantId: TENANT, userId: USER, fields: { ...GOOD, loginEmail: 'second@lens.test' } }, { api }),
    ]);
    expect(api.accounts).toHaveLength(1);
    expect(answers.filter((a) => a.ok)).toHaveLength(1);
  });

  it.each([
    ['no answer in time', () => Promise.reject(new TakbullApiError('timed out', { endpoint: 'x', retryable: true }))],
    ['Takbull broke off (500)', () => Promise.reject(new TakbullApiError('HTTP 500', { endpoint: 'x', httpStatus: 500, retryable: true }))],
    ['an answer without a code', () => Promise.resolve({})],
    ['a code Takbull has not explained', () => Promise.resolve({ ErrorCode: 600115 })],
    ['asked to wait too long (408)', () => Promise.reject(new TakbullApiError('HTTP 408', { endpoint: 'x', httpStatus: 408, retryable: false }))],
  ])('%s: may have been paid for, so it is not sent again and OpalSwift is told', async (_what, createAccount) => {
    const { client } = seed();
    const alert = vi.fn(async () => {});
    const api = { createAccount: vi.fn(createAccount) };
    expect(await open(client, { api, alert })).toMatchObject({ ok: false, code: 'payment_unclear' });
    expect(await open(client, { api, alert })).toMatchObject({ ok: false, code: 'payment_unclear' });
    expect(api.createAccount).toHaveBeenCalledOnce();
    expect(alert).toHaveBeenCalledWith(expect.objectContaining({ kind: 'payment_unclear' }));
  });

  it('opened, but its keys could not be saved: OpalSwift is told, and a second press opens nothing', async () => {
    const { client } = seed();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const api = new MockTakbullApi();
    const alert = vi.fn(async () => {});
    expect(await open(failNth(client, 5).client, { api, alert })).toEqual({ ok: false, code: 'payment_unclear' });
    expect(alert).toHaveBeenCalledWith({ kind: 'not_saved', tenantId: TENANT, merchantId: 'mock-mid-1' });
    expect(await open(client, { api, alert })).toMatchObject({ code: 'payment_unclear' });
    expect(api.accounts).toHaveLength(1);
    spy.mockRestore();
  });

  it.each([
    ['a refusal', () => Promise.resolve({ ErrorCode: 600109 })],
    ['an outright refusal', () => Promise.reject(new TakbullApiError('HTTP 400', { endpoint: 'x', httpStatus: 400, retryable: false }))],
  ])('paid for, then %s: still held, so another email can’t be charged for', async (_what, second) => {
    const { client } = seed();
    const alert = vi.fn(async () => {});
    const createAccount = vi.fn(second as () => Promise<unknown>).mockImplementationOnce(() => Promise.resolve({ ErrorCode: 600125 }));
    expect(await open(client, { api: { createAccount }, alert })).toMatchObject({ ok: false, code: 'payment_unclear' });
    expect(alert).toHaveBeenCalledWith(expect.objectContaining({ kind: 'unfinished' }));
    expect(await open(client, { api: { createAccount }, alert })).toMatchObject({ code: 'payment_unclear' });
    expect(createAccount).toHaveBeenCalledTimes(2);
  });

  it('OpalSwift’s own keys that can’t be read: nothing is opened on its other account, and no false "not set up"', async () => {
    vi.stubGlobal('Deno', { env: { get: (k: string) => (k === 'TAKBULL_MOCK' ? 'true' : undefined) } });
    // After the studio's own three look-ups: OpalSwift's studio (4), its keys (5), or the other keys.
    for (const [hqHere, n, what] of [[true, 4, 'tenants'], [true, 5, 'get_tenant_takbull_credentials'], [false, 5, 'get_platform_takbull_credentials']] as const) {
      const { client, db, rpc } = seed();
      if (hqHere) db.tables.tenants.push({ id: 'hq', subdomain: PLATFORM_HQ_SUBDOMAIN });
      const withKeys = Object.assign(client, {
        rpc: async (fn: string) => (fn.endsWith('takbull_credentials') ? { data: [{ api_key: 'k', api_secret: 's' }], error: null } : rpc(fn)),
      });
      const broken = failNth(withKeys, n);
      const alert = vi.fn(async () => {});
      const problem = await open(broken.client, { alert }).catch((e: unknown) => e);
      expect(broken.seen.at(-1), what).toBe(what);
      expect(isDatabaseFailure(problem), what).toBe(true);
      expect(alert, what).not.toHaveBeenCalled();
      expect(await open(withKeys, { alert }), what).toMatchObject({ ok: true });
    }
    vi.unstubAllGlobals();
  });

  it('a plan whose card was declined at every try can’t open one: the database counts the same tries', () => {
    const sql = readFileSync(resolve(process.cwd(), '../../supabase/migrations/20261231204557_card_accounts_paying_studios.sql'), 'utf8');
    expect(sql).toContain(`s.failed_attempts >= ${RETRY_DAYS.length})`);
  });

  it.each([
    ['refused by Takbull (weak password)', () => Promise.resolve({ ErrorCode: 600107 }), 'weak_password'],
    ['refused outright (HTTP 400)', () => Promise.reject(new TakbullApiError('HTTP 400', { endpoint: 'x', httpStatus: 400, retryable: false })), 'takbull_error'],
  ])('%s: nothing was opened, so the studio may correct it and try again', async (_what, first, code) => {
    const { client } = seed();
    const real = new MockTakbullApi();
    const createAccount = vi.fn((r: never) => real.createAccount(r)).mockImplementationOnce(first as never);
    expect(await open(client, { api: { createAccount } })).toMatchObject({ ok: false, code });
    expect(await open(client, { api: { createAccount } })).toMatchObject({ ok: true });
    expect(real.accounts).toHaveLength(1);
  });

  it('the form is never shown as "not opened yet" because we could not look', async () => {
    await expect(loadOpenAccountPrefill(failNth(seed({ opened: true }).client, 1).client as never, TENANT, USER)).rejects.toBeInstanceOf(DatabaseFailedError);
  });
});
