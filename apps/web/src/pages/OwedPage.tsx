import { Navigate } from 'react-router-dom';
import { OwedToYou } from '@/features/finance-admin/components/OwedToYou';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';

/** Finance > Owed to you (/admin/finance/owed). Until it is out for this studio: Finance. */
export default function OwedPage() {
  const released = useIsReleased()('owed_to_you');
  if (!released) return <Navigate to="/admin/finance" replace />;
  return <OwedToYou />;
}
