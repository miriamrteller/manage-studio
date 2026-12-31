import { MagicImport } from '@/features/import/MagicImport';
import { NewWorkPausedNote, useNewWorkPaused } from '@/components/billing/planPause';

export default function ImportPage() {
  // The first pause step (31 Dec 2026): no imports while the studio isn't paying, said kindly.
  const newWorkPaused = useNewWorkPaused();
  if (newWorkPaused) {
    return (
      <div className="p-4">
        <NewWorkPausedNote className="max-w-2xl" />
      </div>
    );
  }
  return <MagicImport />;
}
