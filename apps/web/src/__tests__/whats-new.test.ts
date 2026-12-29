/**
 * "Get new features early" and the monthly "What's new".
 * Run: pnpm -C apps/web test whats-new.test.ts
 */
import { describe, expect, it } from 'vitest';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';
import { HELP_TOPICS } from '@/features/help/helpTopics';
import { RELEASES, type Release } from '@/features/whats-new/releases';
import {
  historyByMonth,
  isReleasedFor,
  monthlyArrival,
  popupItems,
} from '@/features/whats-new/availability';
import { isEarlyStudio, isOwnStudio } from '@/features/whats-new/earlyFeatures';
import { studioDate } from '@shared/studioTime';

type Items = Record<string, { title?: string; body?: string; action?: string }>;

describe('release list', () => {
  it('every entry has a unique id and a real date', () => {
    const ids = RELEASES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of RELEASES) {
      expect(r.id).toMatch(/^[a-z0-9_]+$/);
      expect(r.liveOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(r.liveOn))).toBe(false);
    }
  });

  it('every entry has short notes in English and Hebrew', () => {
    for (const lang of [en, he]) {
      const items = (lang as unknown as { whats_new: { items: Items } }).whats_new.items;
      for (const r of RELEASES) {
        const item = items[r.id];
        expect(item?.title, `${r.id} title`).toBeTruthy();
        expect(item?.body, `${r.id} body`).toBeTruthy();
        expect(item!.title!.length, `${r.id} title is short`).toBeLessThanOrEqual(60);
        expect(item!.body!.length, `${r.id} body is short`).toBeLessThanOrEqual(160);
        if (r.needsAction) expect(item?.action, `${r.id} says what to do`).toBeTruthy();
      }
    }
  });

  it('"Show me" only names guides that exist', () => {
    const guides = new Set(HELP_TOPICS.map((g) => g.id));
    for (const r of RELEASES) if (r.tour) expect(guides.has(r.tour), r.tour).toBe(true);
  });
});

describe('when a feature arrives', () => {
  const feature: Release = { id: 'x', liveOn: '2026-12-16' };

  it('monthly studios get it on the next 1st; a 1st stays that day', () => {
    expect(monthlyArrival('2026-12-16')).toBe('2027-01-01');
    expect(monthlyArrival('2026-11-30')).toBe('2026-12-01');
    expect(monthlyArrival('2027-02-01')).toBe('2027-02-01');
  });

  it('early studios get it the day it goes live; others on the 1st', () => {
    expect(isReleasedFor(feature, '2026-12-16', true)).toBe(true);
    expect(isReleasedFor(feature, '2026-12-31', false)).toBe(false);
    expect(isReleasedFor(feature, '2027-01-01', false)).toBe(true);
    expect(isReleasedFor(feature, '2026-12-15', true)).toBe(false);
  });

  it('a feature that is not held back reaches everyone on its day', () => {
    expect(isReleasedFor({ ...feature, gated: false }, '2026-12-16', false)).toBe(true);
  });

  it('the 1st follows Israel time, not the browser clock', () => {
    // 31 Dec 23:30 UTC is already 1 Jan in Israel.
    expect(studioDate(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
  });
});

describe('the What\'s new popup', () => {
  const list: Release[] = [
    { id: 'a', liveOn: '2026-12-05' },
    { id: 'b', liveOn: '2026-12-20', needsAction: true },
    { id: 'old', liveOn: '2026-10-03' },
  ];

  it('monthly studios see the month\'s items once, action first', () => {
    expect(popupItems(list, '2026-12-31', false, new Set())).toEqual([]);
    expect(popupItems(list, '2027-01-01', false, new Set()).map((r) => r.id)).toEqual(['b', 'a']);
    expect(popupItems(list, '2027-01-02', false, new Set(['a', 'b']))).toEqual([]);
  });

  it('early studios see each item as it arrives', () => {
    expect(popupItems(list, '2026-12-06', true, new Set()).map((r) => r.id)).toEqual(['a']);
    expect(popupItems(list, '2026-12-21', true, new Set(['a'])).map((r) => r.id)).toEqual(['b']);
  });

  it('the menu lists every month so far, newest first', () => {
    expect(historyByMonth(list, '2027-01-02', false).map(([m]) => m)).toEqual(['2027-01', '2026-11']);
  });
});

describe('who gets features early', () => {
  it('the studio switch, OpalSwift HQ and the dev website', () => {
    expect(isEarlyStudio({ switchOn: false, subdomain: 'creativeballet', devSite: false })).toBe(false);
    expect(isEarlyStudio({ switchOn: true, subdomain: 'creativeballet', devSite: false })).toBe(true);
    expect(isEarlyStudio({ switchOn: false, subdomain: 'hq', devSite: false })).toBe(true);
    expect(isEarlyStudio({ switchOn: false, subdomain: 'creativeballet', devSite: true })).toBe(true);
  });
});

describe('a feature awaiting proof (owner rule 21 Dec 2026: nothing claimed until it works)', () => {
  const waiting: Release = { id: 'waiting', liveOn: '2026-12-01', awaitingProof: true };

  it("shows only in OpalSwift's own studio and the dev website", () => {
    expect(isReleasedFor(waiting, '2027-02-01', true)).toBe(false);
    expect(isReleasedFor(waiting, '2027-02-01', true, true)).toBe(true);
    expect(isOwnStudio({ subdomain: 'hq', devSite: false })).toBe(true);
    expect(isOwnStudio({ subdomain: 'creativeballet', devSite: false })).toBe(false);
  });

  it("is never in What's new until the flag comes off", () => {
    expect(popupItems([waiting], '2026-12-02', true, new Set())).toEqual([]);
    expect(historyByMonth([waiting], '2026-12-02', true)).toEqual([]);
  });
});

describe('a feature for one invoicing provider (receipts download for YPay, 29 Dec 2026)', () => {
  const ypayOnly: Release = { id: 'ypay_only', liveOn: '2026-12-01', gated: false, invoicingProviders: ['ypay'] };

  it("reaches and is announced only to studios with that provider", () => {
    expect(popupItems([ypayOnly], '2026-12-02', false, new Set(), 'ypay').map((r) => r.id)).toEqual(['ypay_only']);
    expect(popupItems([ypayOnly], '2026-12-02', false, new Set(), 'takbull')).toEqual([]);
    expect(popupItems([ypayOnly], '2026-12-02', false, new Set(), null)).toEqual([]);
    expect(historyByMonth([ypayOnly], '2026-12-02', false, 'ypay')).toHaveLength(1);
    expect(historyByMonth([ypayOnly], '2026-12-02', false, 'takbull')).toEqual([]);
  });

  it('a release with no provider list is for every studio', () => {
    const all: Release = { id: 'all', liveOn: '2026-12-01', gated: false };
    expect(popupItems([all], '2026-12-02', false, new Set(), 'takbull')).toHaveLength(1);
    expect(popupItems([all], '2026-12-02', false, new Set())).toHaveLength(1);
  });
});
