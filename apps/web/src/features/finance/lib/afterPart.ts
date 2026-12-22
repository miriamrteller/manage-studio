/**
 * After part of a class card or shop order is paid, the customer gets it as after a full
 * payment (the card starts, the order counts as paid); the rest stays owed. Said on the form so
 * nothing is handed over or held back by surprise (owner, 22 Dec 2026).
 */
export function afterPartKey(sale: { classCard?: boolean; shopOrder?: boolean; forWhat?: string | null }): string | null {
  if (sale.classCard || sale.forWhat === 'class_card') return 'finance.record_payment.choice.gets_class_card';
  if (sale.shopOrder || sale.forWhat === 'shop_order') return 'finance.record_payment.choice.gets_shop_order';
  return null;
}
