import { useTranslation } from 'react-i18next';
import type { JobStatus } from '../services/jobService';
import { JOB_STATUS_BADGE, jobStatusKey } from '../lib/jobStatus';

/** A project's (shoot's) status as a small badge: the same everywhere it is shown. */
export function JobStatusBadge({ status }: { status: JobStatus }) {
  const { t } = useTranslation();
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs ${JOB_STATUS_BADGE[status]}`}>
      {t(jobStatusKey(status))}
    </span>
  );
}
