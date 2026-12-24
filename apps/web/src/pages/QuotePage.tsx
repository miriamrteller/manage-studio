import { useParams } from 'react-router-dom';
import { LinkStoppedBox } from '@/components/shared/LinkStoppedBox';
import { PublicQuoteView } from '@/features/quotes/components/public/PublicQuoteView';

/** Public /quote/:token — tenant branding comes from AppLayout (subdomain). */
export default function QuotePage() {
  const { token } = useParams<{ token: string }>();
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return <LinkStoppedBox />;
  return <PublicQuoteView token={token} />;
}
