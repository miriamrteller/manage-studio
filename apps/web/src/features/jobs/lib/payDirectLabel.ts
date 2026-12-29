import type { TFunction } from 'i18next';
import { joinWithOr } from '../services/clientPhotoShopService';
import { isOwnWayMethod, ownWayName, type PayDirectMethod, type PayDirectWay } from '@shared/paymentMethods';

const P = 'pages.client_portal.photo_shop';

/**
 * "by Bit" / "בביט" for one way. A studio's own way reads by its name ("by Zelle"), from the
 * studio's ways; "another way" once the studio has removed it.
 */
export function payByText(t: TFunction, method: PayDirectMethod, ways?: readonly PayDirectWay[] | null): string {
  if (isOwnWayMethod(method)) {
    const name = ownWayName(method, ways);
    return name ? t(`${P}.by_own`, { name }) : t(`${P}.by_own_gone`);
  }
  return t(`${P}.by_${method}`);
}

/** "Pay by Bit, by bank transfer or in cash" (he: "תשלום בביט, בהעברה בנקאית או במזומן"). */
export function payWaysLabel(t: TFunction, methods: PayDirectMethod[], ways?: readonly PayDirectWay[] | null): string {
  return t(`${P}.pay_ways`, { ways: joinWithOr(methods.map((m) => payByText(t, m, ways)), t(`${P}.or`)) });
}
