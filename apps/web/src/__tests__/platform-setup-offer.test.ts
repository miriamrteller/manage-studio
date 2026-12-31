/**
 * The set-up offer for the first paying studios, and set-up bought later: Accept charges nothing,
 * Pay charges the saved card once, No thanks is one press (with an optional answer) and passes
 * the place on, a studio that paid the full set-up gets the difference refunded (and OpalSwift
 * is told when it can't be), and OpalSwift is emailed at each step. Place picking is race-safe in
 * SQL: supabase/tests/platform-billing/30_setup_offer_test.sql.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { MockTakbullApi } from '../../../../supabase/functions/_shared/payments/takbull/mock';
import { helpPartsChargeAgorot, setupChargeAgorot, setupOfferChargeAgorot } from '@shared/platformPlan';

// Amounts follow PLATFORM_PRICES_LIVE (₪1 test amounts before launch, the real prices after).
const OFFER = setupOfferChargeAgorot();
const SETUP_LATER = setupChargeAgorot({ paidForHelpAgorot: 0 });
const TWO_PARTS = helpPartsChargeAgorot(['cards', 'data']);
import {
  acceptSetupOffer,
  buyHelpPartsLater,
  buySetupLater,
  declineSetupOffer,
  ownerSetupEmail,
  paySetupOffer,
  refundSetupDifference,
  runSetupOffers,
  setupOfferEmail,
  type OwnerEvent,
} from '../../../../supabase/functions/_shared/payments/takbull/platform-setup-offer';
import { SETUP_OFFER_PLACES, SETUP_OFFER_DAYS, SETUP_OFFER_PRICE_AGOROT, SETUP_OFFER_REFUND_AGOROT } from '@shared/platformPlan';

const TENANT = '00000000-0000-4000-8000-0000000000aa';
const NOW = new Date('2027-01-05T10:00:00Z');

beforeEach(() => {
  vi.stubGlobal('Deno', { env: { get: (k: string) => (k === 'SUPABASE_URL' ? 'https://db.example.test' : undefined) } });
});

function seed(offer: Record<string, unknown> | null, extra: Record<string, Array<Record<string, unknown>>> = {}) {
  const fake = makeFakeSupabase({
    tenants: [{ id: TENANT, name: 'Lens Studio', contact_email: 'studio@example.test', language_default: 'en', legal_profile: {} }],
    studio_subscriptions: [{ tenant_id: TENANT, card_last4: '1111', setup_included: false }],
    platform_payments: [{ id: 'pay-1', tenant_id: TENANT, status: 'succeeded', takbull_transaction_id: 'tx-1', setup_agorot: 0 }],
    platform_setup_purchases: [],
    platform_help_purchases: [],
    platform_setup_offers: offer
      ? [{
        id: 'offer-1', tenant_id: TENANT, kind: 'offer', status: 'open', first_payment_id: 'pay-1',
        price_agorot: SETUP_OFFER_PRICE_AGOROT, expires_at: '2027-01-10T10:00:00Z', charge_status: 'none',
        refund_agorot: null, refund_status: 'none', refund_attempts: 0, managed_alone: null, chosen_part: null, ...offer,
      }]
      : [],
    ...extra,
  } as Record<string, Array<Record<string, unknown>>>);
  const rpc = vi.fn(async (name: string): Promise<{ data: unknown; error: null }> => (name === 'get_studio_card_token' ? { data: 'tok-1', error: null } : { data: [], error: null }));
  (fake.client as unknown as { rpc: typeof rpc }).rpc = rpc;
  const events: OwnerEvent[] = [];
  const deps = { api: new MockTakbullApi(), now: () => NOW, offersOn: true, notifyOwner: async (e: OwnerEvent) => { events.push(e); } };
  return { ...fake, rpc, events, deps, offer: () => fake.db.tables.platform_setup_offers[0] };
}

describe('set-up offer settings', () => {
  it('3 places, 7 days, ₪99, and ₪291 back for a studio that paid ₪390', () => {
    expect([SETUP_OFFER_PLACES, SETUP_OFFER_DAYS, SETUP_OFFER_PRICE_AGOROT, SETUP_OFFER_REFUND_AGOROT]).toEqual([3, 7, 9900, 29100]);
  });
});

describe('the emails', () => {
  it('promises written guides only to studios that have them; the others are told what the Help page offers', () => {
    const base = { kind: 'offer' as const, studioName: 'Glow', expiresAt: '2027-01-12T10:00:00Z', refundAgorot: null, pageUrl: 'https://glow.example.test/admin/settings/setup-offer' };
    const none = setupOfferEmail({ ...base, language: 'en', hasGuides: false });
    expect(none.html).not.toContain('Help guides');
    expect(none.html).toContain('send us a question from there');
    expect(setupOfferEmail({ ...base, language: 'he', hasGuides: false }).html).toContain('אפשר לשלוח לנו משם שאלה');
    expect(setupOfferEmail({ ...base, language: 'en', hasGuides: true }).html).toContain('Help guides: short guides for the main jobs.');
  });

  it('the offer leads with free help, then the optional call: price, package, pace, refund, end date, both buttons, in English and Hebrew', () => {
    const en = setupOfferEmail({ kind: 'offer', language: 'en', studioName: 'Lens', expiresAt: '2027-01-12T10:00:00Z', refundAgorot: null, pageUrl: 'https://lens.example.test/admin/settings/setup-offer' });
    expect(en.subject).toBe('Getting started with OpalSwift');
    // Free help first (owner, 23 Dec 2026): the studio's Help page, the site's FAQ, and a contact that arrives.
    expect(en.html).toContain('https://lens.example.test/admin/help');
    expect(en.html).toContain('https://opalswift.com/#faq');
    expect(en.html).toContain('hello@opalswift.com');
    expect(en.html.indexOf('admin/help')).toBeLessThan(en.html.indexOf('₪99'));
    expect(en.html).toContain("You can set everything up on your own, and that's completely fine");
    expect(en.html).not.toMatch(/first (3|three)|usually/);
    expect(en.html).toContain('It costs ₪99, once');
    expect(en.html).toContain('Everything together (1 hour)');
    expect(en.html).toContain('import your client list with you');
    expect(en.html).toContain('Just one part (30 minutes)');
    expect(en.html).toContain('moving your data in');
    expect(en.html).toContain('one call a week');
    expect(en.html).toContain('you get the full ₪99 back');
    expect(en.html).toContain('please let us know by');
    expect(en.html).toContain('/admin/settings/setup-offer?answer=accept');
    expect(en.html).toContain('/admin/settings/setup-offer?answer=decline');
    expect(en.html).toContain("No thanks, I'm fine");
    const he = setupOfferEmail({ kind: 'offer', language: 'he', studioName: 'Lens', expiresAt: '2027-01-12T10:00:00Z', refundAgorot: null, pageUrl: 'https://x.test/admin/settings/setup-offer' });
    expect(he.html).toContain('dir="rtl"');
    // A real link that starts at the address: mail apps would link "-hello@…" from "ל-hello@…".
    expect(he.html).toMatch(/ל-<a href="mailto:hello@opalswift\.com"[^>]*>hello@opalswift\.com<\/a>/);
    expect(he.html).toContain('https://x.test/admin/help');
    expect(he.html).toContain('לא תודה');
    expect(he.html).toContain('ספרו לנו עד');
    expect(he.html).toContain('רק חלק אחד');
    expect(he.html).toContain('שיחה אחת בשבוע');
  });

  it('the refund notice for a help part names the part price', () => {
    const en = setupOfferEmail({ kind: 'refund', language: 'en', studioName: 'Lens', expiresAt: null, refundAgorot: 5000, chosenPart: 'data', pageUrl: 'https://x.test/admin/settings/setup-offer' });
    expect(en.subject).toContain('₪50');
    expect(en.html).toContain('help with one part costs');
    expect(en.html).toContain('instead of ₪149');
    expect(en.html).not.toContain('answer=');
  });

  it('the refund notice says how much comes back and has no buttons', () => {
    const en = setupOfferEmail({ kind: 'refund', language: 'en', studioName: 'Lens', expiresAt: null, refundAgorot: 29100, pageUrl: 'https://x.test/admin/settings/setup-offer' });
    expect(en.subject).toContain('291');
    expect(en.html).toContain("You don't need to do anything");
    expect(en.html).not.toContain('answer=');
  });

  it("OpalSwift's emails name the studio and what to do", () => {
    expect(ownerSetupEmail({ type: 'paid', tenantId: TENANT, amountAgorot: 9900, choice: 'full' }, 'Lens').subject).toContain('arrange the session');
    expect(ownerSetupEmail({ type: 'declined', tenantId: TENANT, managedAlone: true }, 'Lens').text).toContain('managed on their own');
    expect(ownerSetupEmail({ type: 'refund_failed', tenantId: TENANT, amountAgorot: 29100, attempts: 5, message: 'x', final: true }, 'Lens').subject).toContain('by hand');
  });
});

describe('answering the offer', () => {
  it('Accept records the answer and tells OpalSwift once, but charges nothing', async () => {
    const s = seed({});
    expect(await acceptSetupOffer(s.client as never, TENANT, s.deps)).toEqual({ ok: true, status: 'accepted' });
    expect(await acceptSetupOffer(s.client as never, TENANT, s.deps)).toEqual({ ok: true, status: 'accepted' });
    expect(s.offer().status).toBe('accepted');
    expect(s.deps.api.tokenCharges).toHaveLength(0);
    expect(s.events).toEqual([{ type: 'accepted', tenantId: TENANT }]);
  });

  it('Pay charges the offer price once, and OpalSwift is told to arrange the session', async () => {
    const s = seed({ status: 'accepted' });
    expect(await paySetupOffer(s.client as never, TENANT, 'full', s.deps)).toEqual({ ok: true, status: 'paid' });
    expect(s.deps.api.tokenCharges).toHaveLength(1);
    expect(s.deps.api.tokenCharges[0].OrderTotalSum).toBe(OFFER / 100);
    expect(s.deps.api.tokenCharges[0].order_reference).toBe('so_offer-1');
    expect(s.deps.api.tokenCharges[0].CreditCard.CardExternalToken).toBe('tok-1');
    expect(s.offer()).toMatchObject({ status: 'paid', charge_status: 'succeeded' });
    expect(s.db.tables.studio_subscriptions[0].setup_included).toBe(true);
    expect(s.events).toEqual([{ type: 'paid', tenantId: TENANT, amountAgorot: OFFER, choice: 'full' }]);
    expect(await paySetupOffer(s.client as never, TENANT, 'full', s.deps)).toEqual({ ok: true, status: 'paid' });
    expect(s.deps.api.tokenCharges).toHaveLength(1);
  });

  it('Pay for one part charges the offer price for that part and adds it to the studio', async () => {
    const s = seed({ status: 'accepted' }, { studio_subscriptions: [{ tenant_id: TENANT, card_last4: '1111', setup_included: false, help_parts: ['data'] }] });
    expect(await paySetupOffer(s.client as never, TENANT, 'data', s.deps)).toEqual({ ok: false, code: 'bad_choice' });
    expect(await paySetupOffer(s.client as never, TENANT, null, s.deps)).toEqual({ ok: false, code: 'bad_choice' });
    expect(s.deps.api.tokenCharges).toHaveLength(0);
    expect(await paySetupOffer(s.client as never, TENANT, 'cards', s.deps)).toEqual({ ok: true, status: 'paid' });
    expect(s.deps.api.tokenCharges).toHaveLength(1);
    expect(s.deps.api.tokenCharges[0].OrderTotalSum).toBe(OFFER / 100);
    expect(s.deps.api.tokenCharges[0].Products![0].ProductName).toContain('קבלת תשלומים בכרטיס אשראי');
    expect(s.offer()).toMatchObject({ status: 'paid', chosen_part: 'cards' });
    expect(s.db.tables.studio_subscriptions[0].setup_included).toBe(false);
    expect(s.rpc).toHaveBeenCalledWith('add_studio_help_parts', { p_tenant_id: TENANT, p_parts: ['cards'] });
    expect(s.events).toEqual([{ type: 'paid', tenantId: TENANT, amountAgorot: OFFER, choice: 'cards' }]);
    expect(ownerSetupEmail(s.events[0], 'Lens').text).toContain('help with card payments');
  });

  it('a refused card can be tried again; an unclear answer is never charged again', async () => {
    const s = seed({});
    s.deps.api.nextTokenAnswer = { internalCode: 1, orderStatus: 1, internalDescription: 'refused' };
    expect(await paySetupOffer(s.client as never, TENANT, 'full', s.deps)).toMatchObject({ ok: false, code: 'declined' });
    s.deps.api.nextTokenAnswer = { internalCode: 0, orderStatus: 2 };
    expect(await paySetupOffer(s.client as never, TENANT, 'full', s.deps)).toMatchObject({ ok: false, code: 'unclear' });
    expect(await paySetupOffer(s.client as never, TENANT, 'full', s.deps)).toMatchObject({ ok: false, code: 'unclear' });
    expect(s.deps.api.tokenCharges).toHaveLength(2);
    expect(s.events.map((e) => e.type)).toEqual(['charge_unclear']);
  });

  it('an offer past its end date can no longer be accepted or paid', async () => {
    const s = seed({ expires_at: '2027-01-05T09:00:00Z' });
    expect(await acceptSetupOffer(s.client as never, TENANT, s.deps)).toEqual({ ok: false, code: 'closed' });
    expect(await paySetupOffer(s.client as never, TENANT, 'full', s.deps)).toEqual({ ok: false, code: 'closed' });
    expect(s.deps.api.tokenCharges).toHaveLength(0);
  });

  it('No thanks is one press, passes the place on, and takes the optional answer afterwards', async () => {
    const s = seed({});
    expect(await declineSetupOffer(s.client as never, TENANT, null, s.deps)).toEqual({ ok: true, status: 'declined' });
    expect(s.offer().status).toBe('declined');
    expect(s.rpc).toHaveBeenCalledWith('assign_setup_offers', { p_places: 3, p_days: 7, p_price_agorot: 9900, p_setup_fee: 39000, p_part_price: 14900, p_gap_days: 7 });
    expect(await declineSetupOffer(s.client as never, TENANT, true, s.deps)).toEqual({ ok: true, status: 'declined' });
    expect(s.offer().managed_alone).toBe(true);
    expect(s.events).toEqual([
      { type: 'declined', tenantId: TENANT, managedAlone: null },
      { type: 'declined', tenantId: TENANT, managedAlone: true },
    ]);
  });
});

describe('new places', () => {
  it('each new place is emailed; a studio that paid the full set-up is refunded the difference', async () => {
    const s = seed(null, {
      platform_payments: [{ id: 'pay-1', tenant_id: TENANT, status: 'succeeded', takbull_transaction_id: 'tx-1', setup_agorot: 39000 }],
    });
    const row = { id: 'offer-2', tenant_id: TENANT, kind: 'refund', status: 'paid', first_payment_id: 'pay-1', refund_agorot: 29100, refund_attempts: 0 };
    s.db.tables.platform_setup_offers.push({ ...row });
    s.rpc.mockImplementation(async (name: string) => (name === 'assign_setup_offers' ? { data: [row], error: null } : { data: null, error: null }));
    const sent: string[] = [];
    const r = await runSetupOffers(s.client as never, { ...s.deps, sendOffer: async (o) => { sent.push(o.id); } });
    expect(r).toEqual({ offered: 0, refunds: 1 });
    expect(s.deps.api.refunds).toEqual([expect.objectContaining({ RefundType: 4, RefundAmount: 291, TransactionInternalNumber: 'tx-1' })]);
    expect(sent).toEqual(['offer-2']);
    expect(s.offer().refund_status).toBe('refunded');
    expect(s.events).toEqual([{ type: 'refunded', tenantId: TENANT, amountAgorot: 29100 }]);
  });

  it('setup-offer-sent-by-itself: while the switch is off no place is given and nothing is sent', async () => {
    const s = seed(null, {
      platform_payments: [{ id: 'pay-1', tenant_id: TENANT, status: 'succeeded', takbull_transaction_id: 'tx-1', setup_agorot: 0 }],
    });
    const sent: string[] = [];
    const r = await runSetupOffers(s.client as never, { ...s.deps, offersOn: false, sendOffer: async (o) => { sent.push(o.id); } });
    expect(r).toEqual({ offered: 0, refunds: 0 });
    expect(s.rpc).not.toHaveBeenCalledWith('assign_setup_offers', expect.anything());
    expect(sent).toEqual([]);
    expect(s.deps.api.refunds).toEqual([]);
  });

  it('a failed refund is recorded and OpalSwift is alerted; set-up bought later is refunded by hand', async () => {
    const s = seed(null, {
      platform_payments: [{ id: 'pay-1', tenant_id: TENANT, status: 'succeeded', takbull_transaction_id: 'tx-1', setup_agorot: 39000 }],
    });
    s.db.tables.platform_setup_offers.push({ id: 'o', tenant_id: TENANT, refund_attempts: 0 });
    s.deps.api.refund = async () => { throw new Error('Takbull down'); };
    expect(await refundSetupDifference(s.client as never, { id: 'o', tenant_id: TENANT, first_payment_id: 'pay-1', refund_agorot: 29100, refund_attempts: 0 }, s.deps)).toBe(false);
    expect(s.offer()).toMatchObject({ refund_status: 'failed', refund_attempts: 1 });
    expect(s.events[0]).toMatchObject({ type: 'refund_failed', attempts: 1, final: false });

    s.db.tables.platform_payments[0].setup_agorot = 0;
    expect(await refundSetupDifference(s.client as never, { id: 'o', tenant_id: TENANT, first_payment_id: 'pay-1', refund_agorot: 29100, refund_attempts: 1 }, s.deps)).toBe(false);
    expect(s.events[1]).toMatchObject({ type: 'refund_failed', final: true });
    expect(s.offer().refund_attempts).toBe(5);
  });

  it('a studio that paid for a help part with its plan gets ₪50 back from that payment; one bought later is refunded by hand', async () => {
    const s = seed(null, {
      platform_payments: [{ id: 'pay-1', tenant_id: TENANT, status: 'succeeded', takbull_transaction_id: 'tx-1', setup_agorot: 0, help_agorot: 14900 }],
    });
    s.db.tables.platform_setup_offers.push({ id: 'o', tenant_id: TENANT, refund_attempts: 0 });
    const row = { id: 'o', tenant_id: TENANT, first_payment_id: 'pay-1', refund_agorot: 5000, refund_attempts: 0, chosen_part: 'data' as const };
    expect(await refundSetupDifference(s.client as never, row, s.deps)).toBe(true);
    expect(s.deps.api.refunds).toEqual([expect.objectContaining({ RefundType: 4, RefundAmount: 50, TransactionInternalNumber: 'tx-1' })]);

    s.db.tables.platform_payments[0].help_agorot = 0;
    expect(await refundSetupDifference(s.client as never, row, s.deps)).toBe(false);
    expect(s.events[1]).toMatchObject({ type: 'refund_failed', final: true, message: 'help was bought after the plan payment' });
  });
});

describe('set-up bought later', () => {
  it('a studio with a paid plan adds set-up on its saved card, once', async () => {
    const s = seed(null);
    expect(await buySetupLater(s.client as never, TENANT, s.deps)).toEqual({ ok: true, status: 'paid' });
    expect(s.deps.api.tokenCharges[0].order_reference).toMatch(/^sp_/);
    expect(s.db.tables.studio_subscriptions[0].setup_included).toBe(true);
    expect(s.events).toEqual([{ type: 'setup_bought_later', tenantId: TENANT, amountAgorot: SETUP_LATER }]);
    expect(await buySetupLater(s.client as never, TENANT, s.deps)).toEqual({ ok: false, code: 'already_included' });
    expect(s.deps.api.tokenCharges).toHaveLength(1);
  });

  it('not before the plan is paid, and not while the studio has an open offer', async () => {
    const unpaid = seed(null, { platform_payments: [] });
    expect(await buySetupLater(unpaid.client as never, TENANT, unpaid.deps)).toEqual({ ok: false, code: 'no_plan' });
    const offered = seed({});
    expect(await buySetupLater(offered.client as never, TENANT, offered.deps)).toEqual({ ok: false, code: 'offer_open' });
    expect(offered.deps.api.tokenCharges).toHaveLength(0);
  });
});

describe('help with one part bought later', () => {
  it('charges the part price for each part, one receipt line a part, and tells OpalSwift', async () => {
    const s = seed(null);
    expect(await buyHelpPartsLater(s.client as never, TENANT, ['data', 'cards', 'nope'], s.deps)).toEqual({ ok: true, status: 'paid' });
    const charge = s.deps.api.tokenCharges[0];
    expect(charge.order_reference).toMatch(/^hp_/);
    expect(charge.OrderTotalSum).toBe(TWO_PARTS / 100);
    expect(charge.Products?.map((p) => p.ProductName)).toEqual([
      'עזרה בחלק אחד: קבלת תשלומים בכרטיס אשראי (30 דקות)',
      'עזרה בחלק אחד: העברת הנתונים (30 דקות)',
    ]);
    expect(s.db.tables.platform_help_purchases[0]).toMatchObject({ parts: ['cards', 'data'], amount_agorot: TWO_PARTS, status: 'succeeded' });
    expect(s.rpc).toHaveBeenCalledWith('add_studio_help_parts', { p_tenant_id: TENANT, p_parts: ['cards', 'data'] });
    expect(s.events).toEqual([{ type: 'help_paid', tenantId: TENANT, parts: ['cards', 'data'], later: true }]);
    // A part never counts as a paid set-up.
    expect(s.db.tables.studio_subscriptions[0].setup_included).toBe(false);
    // The price reads what was already paid for help from the one database function.
    expect(s.rpc).toHaveBeenCalledWith('studio_help_paid_agorot', { p_tenant_id: TENANT });
  });

  it('never a part already paid for, nothing with full set-up, and not before the plan is paid', async () => {
    const owned = seed(null, { studio_subscriptions: [{ tenant_id: TENANT, card_last4: '1111', setup_included: false, help_parts: ['cards'] }] });
    expect(await buyHelpPartsLater(owned.client as never, TENANT, ['cards'], owned.deps)).toEqual({ ok: false, code: 'no_parts' });
    const full = seed(null, { studio_subscriptions: [{ tenant_id: TENANT, card_last4: '1111', setup_included: true }] });
    expect(await buyHelpPartsLater(full.client as never, TENANT, ['data'], full.deps)).toEqual({ ok: false, code: 'already_included' });
    const unpaid = seed(null, { platform_payments: [] });
    expect(await buyHelpPartsLater(unpaid.client as never, TENANT, ['data'], unpaid.deps)).toEqual({ ok: false, code: 'no_plan' });
    expect([...owned.deps.api.tokenCharges, ...full.deps.api.tokenCharges, ...unpaid.deps.api.tokenCharges]).toHaveLength(0);
  });

  it("OpalSwift's email names the parts", () => {
    const mail = ownerSetupEmail({ type: 'help_paid', tenantId: TENANT, parts: ['cards', 'offer'], later: false }, 'Lens Studio');
    expect(mail.subject).toBe('Help paid: arrange 2 30-minute sessions with Lens Studio');
    expect(mail.text).toContain('help with card payments, what they offer and prices together with its plan');
  });
});
