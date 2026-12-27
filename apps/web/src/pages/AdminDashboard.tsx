import { AdminPanel } from '../components/Dashboard';
import { LegalPackBanner } from '@/components/legal/LegalPackBanner';
import { PlanPaymentBanner } from '@/components/billing/PlanPaymentBanner';
import { TrialBanner } from '@/components/billing/TrialBanner';
import { TermsChangeNotice } from '@/components/legal/TermsChangeNotice';
import { CardPaymentsHomeCard } from '@/features/card-payments/CardPaymentsHomeCard';
import { NoWayToBePaidHomeCard } from '@/features/pay-direct/NoWayToBePaidHomeCard';

/**
 * AdminDashboard: Light composition page
 * - Acts as a route container, not a logic container
 * - Delegates admin logic to useAdminDashboard hook (in AdminPanel)
 * - Delegates UI to AdminPanel component
 * - WCAG: Semantic structure maintained in child components
 */

export default function AdminDashboard() {
  return (
    <>
      <PlanPaymentBanner />
      <TrialBanner />
      <TermsChangeNotice />
      <LegalPackBanner />
      <CardPaymentsHomeCard />
      <NoWayToBePaidHomeCard />
      <AdminPanel />
    </>
  );
}
