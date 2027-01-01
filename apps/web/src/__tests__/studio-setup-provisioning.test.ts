/**
 * provision-studio (edge): one way to add a studio. Provider options, offline/none
 * provisioning, and the owner invite.
 * Run: pnpm -C apps/web test studio-setup-provisioning.test.ts
 */
import { bookingsCloseAfterTrial } from '@shared/platformPlan';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import {
  exactIlikePattern,
  inviteStudioOwner,
  provisionStudio,
  ProvisionStudioSchema,
  STUDIO_INVOICING_PROVIDERS,
  STUDIO_PAYMENT_PROVIDERS,
  type ProvisionStudioDeps,
} from '../../../../supabase/functions/_shared/provision-studio';
import { UNFINISHED_INVOICING_PROVIDERS, UNFINISHED_PAYMENT_PROVIDERS } from '@shared/providerPairing';
import { STUDIO_INVOICING_OPTIONS, STUDIO_PAYMENT_OPTIONS } from '@/features/platform/services/studioSetupService';
import { INITIAL_FORM, toSetupRequest } from '@/features/platform/lib/studioSetupForm';
import { isBusinessNumber } from '@shared/cardOnboarding';

const migration = readFileSync(
  resolve(__dirname, '../../../../supabase/migrations/20261101133015_provision_studio.sql'),
  'utf8',
);
/** The newest provision_studio (Takbull PR 8): its provider lists are the ones that apply. */
const providerListMigration = readFileSync(
  resolve(__dirname, '../../../../supabase/migrations/20261207101000_takbull_launch_switch.sql'),
  'utf8',
);

function sqlList(column: string): string[] {
  const match = providerListMigration.match(new RegExp(`${column} NOT IN \\(([^)]*)\\)`));
  if (!match) throw new Error(`no list for ${column}`);
  return match[1].split(',').map((s) => s.trim().replace(/'/g, ''));
}

const base = {
  name: 'Creative Ballet',
  subdomain: 'creativeballet',
  plan: 'professional',
  vertical: 'dance-studio',
  ownerEmail: 'Owner@Example.com',
  paymentProvider: 'grow',
  invoicingProvider: 'grow',
};

function fakeDeps(over: Partial<ProvisionStudioDeps> = {}): ProvisionStudioDeps {
  return {
    provisionStudio: vi.fn(async () => 'tenant-new'),
    findProfileByEmail: vi.fn(async () => null),
    tenantSubdomain: vi.fn(async () => 'creativeballet'),
    inviteUser: vi.fn(async () => ({ userId: 'user-new' })),
    assignOwner: vi.fn(async () => {}),
    startTrial: vi.fn(async () => {}),
    ...over,
  };
}

describe('provider options', () => {
  it('the wizard, the edge function and the database offer the same providers', () => {
    expect([...STUDIO_PAYMENT_OPTIONS].sort()).toEqual([...STUDIO_PAYMENT_PROVIDERS].sort());
    expect([...STUDIO_INVOICING_OPTIONS].sort()).toEqual([...STUDIO_INVOICING_PROVIDERS].sort());
    // The database still accepts iCount and Tranzila (existing studios); the edge function, which
    // runs first, no longer offers them because they are not finished.
    expect(sqlList('p_payment_provider').sort()).toEqual(
      [...STUDIO_PAYMENT_PROVIDERS, ...UNFINISHED_PAYMENT_PROVIDERS].sort(),
    );
    // The database still accepts Yesh and Tranzila (existing data); the edge function, which
    // runs first, no longer offers them because they are not built yet.
    expect(sqlList('p_invoicing_provider').sort()).toEqual(
      [...STUDIO_INVOICING_PROVIDERS, ...UNFINISHED_INVOICING_PROVIDERS, 'icount'].sort(),
    );
  });

  it('iCount and Tranzila payments are not offered until they are finished', () => {
    for (const slug of UNFINISHED_PAYMENT_PROVIDERS) {
      expect(STUDIO_PAYMENT_OPTIONS as readonly string[]).not.toContain(slug);
      expect(ProvisionStudioSchema.safeParse({ ...base, paymentProvider: slug, invoicingProvider: 'none' }).success).toBe(false);
    }
    // iCount documents only come with iCount payments, so they are not offered either.
    expect(STUDIO_INVOICING_OPTIONS as readonly string[]).not.toContain('icount');
  });

  it('Yesh and Tranzila invoicing are not offered until they are built', () => {
    for (const slug of UNFINISHED_INVOICING_PROVIDERS) {
      expect(STUDIO_INVOICING_OPTIONS as readonly string[]).not.toContain(slug);
      expect(ProvisionStudioSchema.safeParse({ ...base, invoicingProvider: slug }).success).toBe(false);
    }
  });

  it('refuses invoicing that cannot issue documents for the payment choice', () => {
    const ok = (paymentProvider: string, invoicingProvider: string) =>
      ProvisionStudioSchema.safeParse({ ...base, paymentProvider, invoicingProvider }).success;
    // Grow / iCount / Invoice4U documents only come with their own card charges.
    expect(ok('grow', 'grow')).toBe(true);
    expect(ok('offline', 'grow')).toBe(false);
    expect(ok('ypay', 'icount')).toBe(false);
    expect(ok('grow', 'invoice4u')).toBe(false);
    // YPay: its own charges and cash / bank transfers, never another provider's card payment.
    expect(ok('offline', 'ypay')).toBe(true);
    expect(ok('grow', 'ypay')).toBe(false);
    // Green Invoice and "none" work with anything.
    for (const p of STUDIO_PAYMENT_PROVIDERS) {
      expect(ok(p, 'green_invoice')).toBe(true);
      expect(ok(p, 'none')).toBe(true);
    }
  });

  it('Takbull: accepted by the edge function, refused by the database until it is launched', () => {
    expect(ProvisionStudioSchema.safeParse({ ...base, paymentProvider: 'takbull', invoicingProvider: 'takbull' }).success).toBe(true);
    expect(ProvisionStudioSchema.safeParse({ ...base, paymentProvider: 'ypay', invoicingProvider: 'takbull' }).success).toBe(false);
    expect(providerListMigration).toMatch(/takbull_launched BOOLEAN NOT NULL DEFAULT false/);
    expect(providerListMigration).toMatch(
      /\(p_payment_provider = 'takbull' OR p_invoicing_provider = 'takbull'\) AND NOT public\.is_takbull_launched\(\)/,
    );
    // No existing studio is touched (owner rule, 7 Dec 2026).
    expect(providerListMigration).not.toMatch(/UPDATE\s+(public\.)?tenants/i);
  });

  it('pay at the studio, no documents, and YPay are accepted', () => {
    expect(ProvisionStudioSchema.safeParse({ ...base, paymentProvider: 'offline', invoicingProvider: 'none' }).success).toBe(true);
    expect(ProvisionStudioSchema.safeParse({ ...base, paymentProvider: 'ypay', invoicingProvider: 'ypay' }).success).toBe(true);
  });

  it('never mock or stripe', () => {
    for (const p of ['mock', 'stripe']) {
      expect(ProvisionStudioSchema.safeParse({ ...base, paymentProvider: p }).success).toBe(false);
    }
    expect(ProvisionStudioSchema.safeParse({ ...base, invoicingProvider: 'mock' }).success).toBe(false);
    expect(migration).not.toMatch(/p_payment_provider NOT IN \([^)]*'mock'/);
    expect(providerListMigration).not.toMatch(/p_payment_provider NOT IN \([^)]*'mock'/);
  });

  it('new studios default to English and OpalSwift colours', () => {
    const parsed = ProvisionStudioSchema.parse(base);
    expect(parsed).toMatchObject({ languageDefault: 'en', primaryColor: '#5B6CFF', accentColor: '#21D1C2', ownerEmail: 'owner@example.com' });
    expect(migration).toMatch(/language_default SET DEFAULT 'en'/);
    expect(migration).toMatch(/primary_color SET DEFAULT '#5B6CFF'/);
    expect(migration).toMatch(/accent_color SET DEFAULT '#21D1C2'/);
  });

  it('the wizard starts every studio at the studio with no documents (nothing needs connecting to finish)', () => {
    const request = toSetupRequest({ ...INITIAL_FORM, name: 'X', subdomain: 'x', ownerEmail: 'a@b.co' });
    expect(request).toMatchObject({
      paymentProvider: 'offline', invoicingProvider: 'none', languageDefault: 'en', currency: 'ILS',
      payments: { cardsWanted: false, cardsDeclined: false, invoicingElsewhere: false },
    });
    expect(toSetupRequest({ ...INITIAL_FORM, invoicingAnswer: 'takbull', wantsCards: true })).toMatchObject({
      paymentProvider: 'offline', invoicingProvider: 'takbull', payments: { cardsWanted: true, cardsDeclined: false, invoicingElsewhere: false },
    });
    expect(toSetupRequest({ ...INITIAL_FORM, invoicingAnswer: 'other' })).toMatchObject({
      invoicingProvider: 'none', payments: { cardsWanted: false, cardsDeclined: false, invoicingElsewhere: true },
    });
    expect(ProvisionStudioSchema.safeParse(request).success).toBe(true);
  });

  it('a business number starts the studio with Takbull; its own choice or other software wins', () => {
    const base = { ...INITIAL_FORM, name: 'X', subdomain: 'x', ownerEmail: 'a@b.co', businessNumber: ' 512 345-678 ' };
    const request = toSetupRequest(base);
    expect(request).toMatchObject({ contact: { businessNumber: '512345678' }, payments: { cardsWanted: true, cardsDeclined: false } });
    expect(ProvisionStudioSchema.safeParse(request).success).toBe(true);
    expect(toSetupRequest({ ...base, wantsCards: false }).payments).toMatchObject({ cardsWanted: false, cardsDeclined: true });
    for (const invoicingAnswer of ['ypay', 'takbull', 'other'] as const) {
      expect(toSetupRequest({ ...base, invoicingAnswer }).payments.cardsWanted).toBe(false);
      expect(toSetupRequest({ ...base, invoicingAnswer, wantsCards: true }).payments.cardsWanted).toBe(true);
    }
    expect(toSetupRequest({ ...base, businessNumber: '' }).payments.cardsWanted).toBe(false);
    for (const wrong of ['1234567', '1234567890', '51234567a']) expect(isBusinessNumber(wrong)).toBe(false);
  });

  it('the answers are saved before the business number, so the number keeps to them', async () => {
    const order: string[] = [];
    const input = ProvisionStudioSchema.parse({
      ...base, paymentProvider: 'offline', invoicingProvider: 'none',
      payments: { cardsDeclined: true }, contact: { businessNumber: '512345678' },
    });
    await provisionStudio({
      ...fakeDeps(),
      applyPayments: async (_id, wish) => void order.push(`declined ${wish.cardsDeclined}`),
      applyContact: async (_id, contact) => void order.push(`number ${contact.businessNumber}`),
    }, input);
    expect(order).toEqual(['declined true', 'number 512345678']);
  });

  it('the optional business address and phone are sent only when filled in', () => {
    const base = { ...INITIAL_FORM, name: 'X', subdomain: 'x', ownerEmail: 'a@b.co' };
    expect(toSetupRequest(base).contact).toEqual({});
    expect(toSetupRequest({ ...base, businessAddress: ' 12 Herzl St, Haifa ', businessPhone: '' }).contact).toEqual({ address: '12 Herzl St, Haifa' });
    expect(toSetupRequest({ ...base, businessAddress: 'A', businessPhone: '04-1234567' }).contact).toEqual({ address: 'A', phone: '04-1234567' });
  });
});

describe('provisionStudio', () => {
  it('keeps the payments answers on the new studio, and a failure there never fails the sign-up', async () => {
    const applyPayments = vi.fn(async () => {});
    const input = ProvisionStudioSchema.parse({ ...base, paymentProvider: 'offline', invoicingProvider: 'none', payments: { cardsWanted: true, invoicingElsewhere: true } });
    expect(await provisionStudio({ ...fakeDeps(), applyPayments }, input)).toMatchObject({ ok: true });
    expect(applyPayments).toHaveBeenCalledWith('tenant-new', { cardsWanted: true, cardsDeclined: false, invoicingElsewhere: true });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    applyPayments.mockRejectedValue(new Error('down'));
    expect(await provisionStudio({ ...fakeDeps(), applyPayments }, input)).toMatchObject({ ok: true });
    spy.mockRestore();
  });

  it('creates an offline + no-documents studio and invites the owner as its admin', async () => {
    const deps = fakeDeps();
    const input = ProvisionStudioSchema.parse({ ...base, paymentProvider: 'offline', invoicingProvider: 'none' });
    const result = await provisionStudio(deps, input);
    expect(result).toEqual({ ok: true, tenantId: 'tenant-new', subdomain: 'creativeballet', owner: { status: 'invited' } });
    expect(deps.provisionStudio).toHaveBeenCalledWith(expect.objectContaining({ paymentProvider: 'offline', invoicingProvider: 'none' }));
    expect(deps.inviteUser).toHaveBeenCalledWith('owner@example.com', 'creativeballet');
    expect(deps.assignOwner).toHaveBeenCalledWith('tenant-new', 'user-new');
  });

  it('a studio made by hand starts the same 14-day free trial as a self-serve one (opening, 26 Dec 2026)', async () => {
    const deps = fakeDeps({ now: () => new Date('2027-01-01T10:00:00.000Z') });
    await provisionStudio(deps, ProvisionStudioSchema.parse(base));
    expect(deps.startTrial).toHaveBeenCalledWith('tenant-new', {
      endsAt: '2027-01-15T10:00:00.000Z',
      bookingsCloseAt: bookingsCloseAfterTrial('2027-01-15T10:00:00.000Z'),
    });
  });

  it('a trial that cannot be started stops before the owner is invited (never a studio that is free for ever)', async () => {
    const deps = fakeDeps({ startTrial: vi.fn(async () => { throw new Error('db down'); }) });
    await expect(provisionStudio(deps, ProvisionStudioSchema.parse(base))).rejects.toThrow('db down');
    expect(deps.inviteUser).not.toHaveBeenCalled();
  });

  it('a failed check before creating anything never starts a trial', async () => {
    const deps = fakeDeps({ findProfileByEmail: vi.fn(async () => ({ id: 'u-1', tenant_id: 'other' })) });
    await provisionStudio(deps, ProvisionStudioSchema.parse(base));
    expect(deps.startTrial).not.toHaveBeenCalled();
  });

  it('refuses an email that belongs to another studio, before creating anything', async () => {
    const deps = fakeDeps({ findProfileByEmail: vi.fn(async () => ({ id: 'u-1', tenant_id: 'other' })) });
    const result = await provisionStudio(deps, ProvisionStudioSchema.parse(base));
    expect(result).toEqual({ ok: false, error: 'email_in_other_studio' });
    expect(deps.provisionStudio).not.toHaveBeenCalled();
    expect(deps.inviteUser).not.toHaveBeenCalled();
  });

  it('a failed invite still returns the studio, so the invite can be sent again', async () => {
    const deps = fakeDeps({ inviteUser: vi.fn(async () => { throw new Error('smtp down'); }) });
    const result = await provisionStudio(deps, ProvisionStudioSchema.parse(base));
    expect(result).toMatchObject({ ok: true, tenantId: 'tenant-new', owner: { status: 'failed', reason: 'invite_failed' } });
    expect(deps.assignOwner).not.toHaveBeenCalled();
  });
});

describe('the platform owner as a studio owner', () => {
  const superAdmin = { id: 'u-owner', tenant_id: 'platform', role: ['super_admin'] };

  it("refuses the platform owner's own email, before creating anything", async () => {
    const deps = fakeDeps({ findProfileByEmail: vi.fn(async () => superAdmin) });
    const result = await provisionStudio(deps, ProvisionStudioSchema.parse(base));
    expect(result).toEqual({ ok: false, error: 'email_is_platform_owner' });
    expect(deps.provisionStudio).not.toHaveBeenCalled();
    expect(deps.assignOwner).not.toHaveBeenCalled();
  });

  it('never makes a super admin one studio\'s admin, even inside that studio', async () => {
    const deps = fakeDeps({ findProfileByEmail: vi.fn(async () => ({ ...superAdmin, tenant_id: 'tenant-new' })) });
    expect(await inviteStudioOwner(deps, 'tenant-new', 'owner@example.com')).toEqual({
      status: 'failed',
      reason: 'email_is_platform_owner',
    });
    expect(deps.assignOwner).not.toHaveBeenCalled();
  });

  it('assign_studio_owner skips super_admin profiles in the database too', () => {
    expect(migration).toMatch(/AND NOT \('super_admin' = ANY \(role\)\)/);
  });
});

describe('inviteStudioOwner (send again)', () => {
  it('an owner who already accepted is made admin, not invited twice', async () => {
    const deps = fakeDeps({ findProfileByEmail: vi.fn(async () => ({ id: 'u-1', tenant_id: 'tenant-new' })) });
    expect(await inviteStudioOwner(deps, 'tenant-new', 'owner@example.com')).toEqual({ status: 'already_owner' });
    expect(deps.inviteUser).not.toHaveBeenCalled();
    expect(deps.assignOwner).toHaveBeenCalledWith('tenant-new', 'u-1');
  });

  it('never moves an account from another studio', async () => {
    const deps = fakeDeps({ findProfileByEmail: vi.fn(async () => ({ id: 'u-1', tenant_id: 'other' })) });
    expect(await inviteStudioOwner(deps, 'tenant-new', 'owner@example.com')).toEqual({
      status: 'failed',
      reason: 'email_in_other_studio',
    });
    expect(deps.assignOwner).not.toHaveBeenCalled();
  });
});

/** Postgres ILIKE with the default backslash escape, for checking patterns in tests. */
function ilikeMatches(pattern: string, value: string): boolean {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '\\') re += pattern[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    else if (ch === '%') re += '.*';
    else if (ch === '_') re += '.';
    else re += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, 'i').test(value);
}

describe('owner email lookup is exact', () => {
  it('an underscore or percent in the email is not a wildcard', () => {
    const pattern = exactIlikePattern('a_b@x.com');
    expect(ilikeMatches('a_b@x.com', 'axb@x.com')).toBe(true); // the bug, unescaped
    expect(ilikeMatches(pattern, 'axb@x.com')).toBe(false);
    expect(ilikeMatches(pattern, 'a_b@x.com')).toBe(true);
    expect(ilikeMatches(pattern, 'A_B@X.com')).toBe(true); // still case-insensitive
    expect(ilikeMatches(exactIlikePattern('100%@x.com'), '100abc@x.com')).toBe(false);
    expect(exactIlikePattern('a\\b_c%d')).toBe('a\\\\b\\_c\\%d');
  });

  it('the Edge Function uses the exact pattern', () => {
    const src = readFileSync(resolve(__dirname, '../../../../supabase/functions/provision-studio/index.ts'), 'utf8');
    expect(src).toMatch(/\.ilike\("email", exactIlikePattern\(email\)\)/);
  });
});
