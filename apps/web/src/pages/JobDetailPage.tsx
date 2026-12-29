import { useParams } from 'react-router-dom';
import { JobDetail } from '@/features/jobs/components/JobDetail';

export default function JobDetailPage() {
  const { id } = useParams<{ id: string }>();
  if (!id) return null;
  // Its own page for each: going straight to another one never carries typed text over to it.
  return <JobDetail key={id} engagementId={id} />;
}
