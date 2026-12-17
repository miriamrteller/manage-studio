/**
 * Studio shop (clothes, shoes ...) cart total, before any discount. The database works out
 * the same sum when the order is made (private.shop_order_create) and takes discounts off then.
 */
export interface ShopCartLine {
  item: { price_minor: number };
  quantity: number;
}

export function shopCartTotalMinor(lines: readonly ShopCartLine[]): number {
  return lines.reduce((sum, line) => sum + line.item.price_minor * line.quantity, 0);
}
