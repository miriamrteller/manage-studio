/**
 * Bug (26 Dec 2026): Finance > Overview "Received by month" showed ₪0, ₪1 … ₪4 up the side
 * when a studio had no payments yet. The money axis now uses round steps over at least ₪1,000.
 */
import { describe, it, expect } from 'vitest';
import { formatCurrency } from '@shared/format';
import { majorToMinor } from '@shared/money';
import { MIN_MONEY_AXIS_MAJOR, moneyAxisTicks } from '@/features/finance-admin/lib/financeCharts';

describe('money axis ticks', () => {
  it('no payments yet: ₪0 to ₪1,000 in round steps, not ₪0–₪4', () => {
    expect(moneyAxisTicks(Array(12).fill(0))).toEqual([0, 250, 500, 750, 1000]);
    expect(MIN_MONEY_AXIS_MAJOR).toBe(1000);
  });

  it('small totals keep the ₪1,000 floor and never show fractions or repeated labels', () => {
    const ticks = moneyAxisTicks([3, 0, 7.5]);
    expect(ticks).toEqual([0, 250, 500, 750, 1000]);
    expect(new Set(ticks).size).toBe(ticks.length);
  });

  it('real totals set the scale, rounded up to a nice top', () => {
    expect(moneyAxisTicks([0, 3200, 12850, 900])).toEqual([0, 5000, 10000, 15000]);
    expect(moneyAxisTicks([1840, 2210])).toEqual([0, 1000, 2000, 3000]);
  });

  it('a month where refunds beat income goes below zero', () => {
    const ticks = moneyAxisTicks([-600, 2400]);
    expect(ticks[0]).toBeLessThanOrEqual(-600);
    expect(ticks).toContain(0);
    expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(2400);
  });

  it('every tick is a whole amount and the top covers the highest month', () => {
    for (const values of [[0], [1], [999], [1001], [47_300], [123_456.78]]) {
      const ticks = moneyAxisTicks(values);
      expect(ticks.every((v) => Number.isInteger(v)), String(values)).toBe(true);
      expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(Math.max(...values));
      expect(ticks.length).toBeLessThanOrEqual(8);
    }
  });

  it('labels read as whole shekels', () => {
    const label = formatCurrency(majorToMinor(1000), 'ILS', 'en');
    expect(label).toMatch(/1,000/);
  });
});
