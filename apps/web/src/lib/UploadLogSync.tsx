import { useEffect } from 'react';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { flushUploadLogSoon } from './uploadLog';

/**
 * Sends upload records left in this browser by an earlier visit (a page closed or the
 * network lost halfway through an upload), once a studio admin is signed in.
 * Renders nothing and never shows an error.
 */
export function UploadLogSync() {
  const { user } = useCurrentUser();
  const isAdmin = !!user?.role?.some((r) => r === 'tenant_admin' || r === 'super_admin');
  useEffect(() => {
    if (isAdmin) flushUploadLogSoon();
  }, [isAdmin]);
  return null;
}
