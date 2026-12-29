/**
 * A coupon that makes one booking at a time free (owner, 29 Dec 2026). It is an ordinary coupon
 * kept as 100 percent, so nothing else about coupons changes: 1 to 90 percent and amounts are
 * discounts up to the studio's maximum, and 100 is "Free". The database has the same rule in
 * private.coupon_is_free (guarded by supabase/tests/package-booking).
 */
export const FREE_COUPON_PERCENT = 100;

export function couponIsFree(coupon: { unit: string; value: number }): boolean {
  return coupon.unit === 'percent' && coupon.value === FREE_COUPON_PERCENT;
}
