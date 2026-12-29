import {
  AUTO_EMAIL_GIFT_DAYS,
  AUTO_EMAIL_GIFT_MAX_DAYS,
  AUTO_EMAIL_GIFT_MAX_PERCENT,
  AUTO_EMAIL_GIFT_TEXT_MAX,
  type AutoEmailGift,
} from '@shared/index';
import { amountInputFromMinor, parseAmountInput } from '@shared/money';

/** The gift as the email window edits it (owner, 29 Dec 2026): the numbers as typed. */
export interface GiftForm {
  type: 'none' | 'discount' | 'offer';
  unit: 'percent' | 'amount';
  value: string;
  days: string;
  text: string;
}

export function emptyGiftForm(): GiftForm {
  return { type: 'none', unit: 'percent', value: '10', days: String(AUTO_EMAIL_GIFT_DAYS), text: '' };
}

export function giftFormOf(gift: AutoEmailGift | null): GiftForm {
  if (!gift) return emptyGiftForm();
  const base = { ...emptyGiftForm(), days: String(gift.days) };
  if (gift.type === 'offer') return { ...base, type: 'offer', text: gift.text };
  return {
    ...base,
    type: 'discount',
    unit: gift.unit,
    value: gift.unit === 'percent' ? String(gift.value) : amountInputFromMinor(gift.value),
  };
}

export type GiftProblem = 'value' | 'days' | 'text';

/** The gift to save, or what is wrong with it. 'none' (or a service email) saves no gift. */
export function giftFromForm(form: GiftForm): { gift: AutoEmailGift | null } | { problem: GiftProblem } {
  if (form.type === 'none') return { gift: null };
  const days = Number(form.days.trim());
  if (!Number.isInteger(days) || days < 1 || days > AUTO_EMAIL_GIFT_MAX_DAYS) return { problem: 'days' };
  if (form.type === 'offer') {
    const text = form.text.trim().replace(/\s+/g, ' ').slice(0, AUTO_EMAIL_GIFT_TEXT_MAX);
    return text ? { gift: { type: 'offer', text, days } } : { problem: 'text' };
  }
  if (form.unit === 'percent') {
    const value = Number(form.value.trim());
    if (!Number.isInteger(value) || value < 1 || value > AUTO_EMAIL_GIFT_MAX_PERCENT) return { problem: 'value' };
    return { gift: { type: 'discount', unit: 'percent', value, days } };
  }
  const minor = parseAmountInput(form.value);
  return minor === null ? { problem: 'value' } : { gift: { type: 'discount', unit: 'amount', value: minor, days } };
}
