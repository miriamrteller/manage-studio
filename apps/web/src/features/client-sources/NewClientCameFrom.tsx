import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { useDebounce } from '@/hooks/useDebounce';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { personPagePath } from '@/features/people/lib/personPagePath';
import { cameFromKey } from '@shared/clientSources';
import { CameFromFields } from './CameFromFields';
import type { CameFromValue } from './cameFromValue';
import { ClientSourceService } from './clientSourceService';
import { useClientSources } from './useClientSources';

/**
 * "Where did they come from?" and "Who sent them?" on every form where the studio adds a client
 * (owner, 29 Dec 2026: "new client form is missing where it came from"). Optional everywhere.
 * An email that is already a client's: their page has the answer, so it is shown instead of asked
 * again. new-client-came-from-guard.test.ts keeps every such form using this.
 */
export function NewClientCameFrom({
  email,
  value,
  onChange,
  sideBySide,
}: {
  /** The email typed for the client on this form. */
  email: string;
  value: CameFromValue;
  onChange: (value: CameFromValue) => void;
  sideBySide?: boolean;
}) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const { labelOf } = useClientSources();
  const typed = useDebounce(email.trim().toLowerCase(), 400);
  const known = useQuery({
    queryKey: queryKeys.clientCameFrom('email', tenant?.id, typed),
    queryFn: () => ClientSourceService.clientWithEmail(tenant!.id, typed),
    enabled: !!tenant?.id && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(typed),
  });
  const client = known.data;
  const sender = client ? (client.sentBy.person_id ? client.sentByClientName : client.sentBy.name) : null;
  const answered = client ? cameFromKey(client.cameFrom) !== null || !!sender : false;

  return (
    <div className="space-y-2">
      {client && (
        <p role="status" className="text-sm">
          {t('client_sources.already_client', { name: client.name })}{' '}
          {answered && (
            <>
              {t('client_sources.came_from')}: {[labelOf(client.cameFrom), sender].filter(Boolean).join(' · ')}.{' '}
              <Link className="text-primary underline" to={personPagePath(client.id)}>
                {t('client_sources.change_on_page')}
              </Link>
            </>
          )}
        </p>
      )}
      {!answered && <CameFromFields value={value} onChange={onChange} allowEmpty sideBySide={sideBySide} />}
    </div>
  );
}
