import { describe, expect, it } from 'vitest';
import type { OwedItem } from '@shared/owed';
import { askChoices, canAskAgain, suggestedAmountMinor } from '@/features/ask-payment/askChoices';

const owed = (over: Partial<OwedItem>): OwedItem => ({
  key: 'job:r1',
  kind: 'request',
  personId: 'p1',
  personName: 'Client',
  name: 'Deposit',
  forWhat: 'other',
  context: null,
  amountMinor: 30000,
  currency: 'ILS',
  since: '2026-12-01',
  dueDate: null,
  requestId: 'r1',
  engagementId: 'e1',
  publicToken: 'tok',
  proofSent: false,
  ...over,
});

describe('Ask for a payment: choices (owner 23 Dec 2026, fewest steps to payment)', () => {
  it('puts what they owe first, then what is left of a project, then Something else', () => {
    const choices = askChoices({
      owed: [owed({})],
      projects: [
        {
          engagementId: 'e2',
          packageName: 'Wedding',
          priceMinor: 300000,
          requests: [{ amount_minor: 90000, status: 'paid' }],
        },
      ],
    });
    expect(choices.map((c) => c.kind)).toEqual(['owed', 'project', 'other']);
    expect(choices[1]).toMatchObject({ engagementId: 'e2', label: 'Wedding', amountMinor: 210000 });
  });

  it('leaves out a project that has nothing left to ask for', () => {
    const choices = askChoices({
      owed: [],
      projects: [{ engagementId: 'e2', packageName: 'Wedding', priceMinor: 1000, requests: [{ amount_minor: 1000, status: 'sent' }] }],
    });
    expect(choices.map((c) => c.kind)).toEqual(['other']);
  });

  it('offers only owed items that have a pay link to send', () => {
    expect(canAskAgain(owed({}))).toBe(true);
    expect(canAskAgain(owed({ kind: 'class_place', requestId: null }))).toBe(true);
    expect(canAskAgain(owed({ kind: 'monthly_failed', requestId: null }))).toBe(false);
    expect(canAskAgain(owed({ kind: 'month_part', requestId: null }))).toBe(false);
  });

  it('fills the amount in when the words name something the studio sells', () => {
    const sells = [{ name: 'Private lesson', amountMinor: 18000 }, { name: 'Free chat', amountMinor: 0 }];
    expect(suggestedAmountMinor(' private LESSON ', sells)).toBe(18000);
    expect(suggestedAmountMinor('Free chat', sells)).toBeNull();
    expect(suggestedAmountMinor('Something new', sells)).toBeNull();
  });
});
