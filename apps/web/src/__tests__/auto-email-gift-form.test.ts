import { describe, expect, it } from 'vitest';
import { emptyGiftForm, giftFormOf, giftFromForm } from '@/features/auto-emails/giftForm';

describe('gift form in automatic emails (owner, 29 Dec 2026)', () => {
  it('starts with no gift and saves none', () => {
    expect(giftFromForm(emptyGiftForm())).toEqual({ gift: null });
  });

  it('reads a discount as typed, in percent or as an amount', () => {
    expect(giftFromForm({ ...emptyGiftForm(), type: 'discount', value: '15' })).toEqual({ gift: { type: 'discount', unit: 'percent', value: 15, days: 30 } });
    expect(giftFromForm({ ...emptyGiftForm(), type: 'discount', unit: 'amount', value: '50' })).toEqual({ gift: { type: 'discount', unit: 'amount', value: 5000, days: 30 } });
    expect(giftFromForm({ ...emptyGiftForm(), type: 'discount', value: '95' })).toEqual({ problem: 'value' });
    expect(giftFromForm({ ...emptyGiftForm(), type: 'discount', value: '10', days: '0' })).toEqual({ problem: 'days' });
  });

  it('needs words for an offer, and round-trips a saved gift', () => {
    expect(giftFromForm({ ...emptyGiftForm(), type: 'offer', text: ' ' })).toEqual({ problem: 'text' });
    const gift = { type: 'discount' as const, unit: 'amount' as const, value: 5050, days: 14 };
    expect(giftFromForm(giftFormOf(gift))).toEqual({ gift });
  });
});
