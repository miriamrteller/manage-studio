import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { personPagePath } from '../lib/personPagePath';

/** A client's name that opens their page (owner, 29 Dec 2026), or plain text when no client is linked. */
export function PersonName({ personId, children }: { personId: string | null | undefined; children: ReactNode }) {
  if (!personId) return <>{children}</>;
  return (
    <Link to={personPagePath(personId)} className="underline underline-offset-2">
      {children}
    </Link>
  );
}
