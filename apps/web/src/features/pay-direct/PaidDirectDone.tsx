import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { PayDirectMethod, PayDirectWay } from '@shared/paymentMethods';
import { payByText } from '@/features/jobs/lib/payDirectLabel';

/**
 * The end of paying the studio directly, as one clear screen (a client's ask, 24 Dec 2026:
 * "a screen that says CONFIRMED, so it's obvious they're done"). Used by every place a
 * client pays the studio directly: photo orders and pay links (deposits, bookings, classes).
 *
 * It never says the payment is confirmed: the studio still checks it. It says the order (or,
 * with no order, the step) is done, and what happens next.
 *  - `sent`: the payment screenshot arrived. Nothing more to do.
 *  - `promised`: cash / cheque chosen. One thing left: pay the studio.
 *  - `to_send`: Bit / bank transfer chosen, no screenshot yet. One step left.
 */
export type PaidDirectState = 'sent' | 'promised' | 'to_send';

export function PaidDirectDone({
  state,
  way,
  ways,
  price,
  isOrder,
  next,
  summary,
  children,
}: {
  state: PaidDirectState;
  way: PayDirectMethod;
  /** The studio's ways, for the name of its own way ("by Zelle"). */
  ways?: readonly PayDirectWay[] | null;
  /** The amount, formatted. */
  price: string;
  /** An order (photo order): "Your order is confirmed". Otherwise "All done". */
  isOrder: boolean;
  /** What the studio does next, in this place's own words. */
  next: string;
  /** One line about what was ordered or paid for. */
  summary?: string;
  /** Buttons: back, send (a different) screenshot. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const headingId = useId();
  const P = 'pay_direct.done';
  const how = payByText(t, way, ways);
  const done = state !== 'to_send';
  const title = !done ? (isOrder ? t(`${P}.title_in`) : t(`${P}.title_almost`)) : isOrder ? t(`${P}.title_order`) : t(`${P}.title_all`);
  const sub =
    state === 'sent' ? t(`${P}.sent`) : state === 'promised' ? t(`${P}.promised`, { how }) : t(`${P}.to_send`, { how });
  const boxTitle = state === 'sent' ? t(`${P}.next_title`) : state === 'promised' ? t(`${P}.left_title`) : t(`${P}.todo_title`);
  const boxBody =
    state === 'sent' ? next : state === 'promised' ? `${t(`${P}.pay_them`, { price, how })} ${next}` : t(`${P}.pay_and_send`, { price, how });

  return (
    <section
      aria-labelledby={headingId}
      role="status"
      className="space-y-4 rounded-lg border border-gray-200 bg-white p-5 text-start"
    >
      <div
        aria-hidden="true"
        className={`mx-auto flex h-20 w-20 items-center justify-center rounded-full text-5xl font-semibold text-white ${done ? 'bg-green-600' : 'bg-amber-500'}`}
      >
        {done ? '✓' : '!'}
      </div>
      <h2 id={headingId} className="text-center text-2xl font-semibold text-gray-900">
        {title}
      </h2>
      <p className="text-center text-base text-gray-700">{sub}</p>
      <div className="rounded-md border border-gray-200 bg-gray-50 p-3 text-sm text-gray-800">
        <p className="font-semibold">{boxTitle}</p>
        <p>{boxBody}</p>
      </div>
      {summary && <p className="rounded-md border border-gray-200 p-3 text-sm text-gray-800">{summary}</p>}
      {children && <div className="flex flex-col gap-2">{children}</div>}
    </section>
  );
}
