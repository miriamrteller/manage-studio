import { isOwnWayMethod, ownWayName, type OwnWayMethod, type RecordMethod } from '@shared/paymentMethods';
import { useStudioPayDirectWays } from '@/features/pay-direct/useStudioPayWays';

/** The studio's own ways among the methods Record a payment offers (Zelle …), in order. */
export function ownWaysIn(methods: readonly RecordMethod[]): OwnWayMethod[] {
  return methods.filter(isOwnWayMethod);
}

/**
 * The studio's own ways (Zelle …) as <option>s under the built-in methods in Record a payment
 * (owner, 29 Dec 2026). Each by the name the studio gave it. Nothing (and nothing read) when the
 * studio has none on.
 */
export function OwnWayOptions({ methods }: { methods: readonly RecordMethod[] }) {
  const own = ownWaysIn(methods);
  return own.length ? <OwnWayOptionList own={own} /> : null;
}

function OwnWayOptionList({ own }: { own: OwnWayMethod[] }) {
  const ways = useStudioPayDirectWays();
  return (
    <>
      {own.map((m) => (
        <option key={m} value={m}>{ownWayName(m, ways) ?? m}</option>
      ))}
    </>
  );
}

/** An own way's name, for a radio label. */
export function OwnWayName({ method }: { method: OwnWayMethod }) {
  const ways = useStudioPayDirectWays();
  return <>{ownWayName(method, ways) ?? method}</>;
}
