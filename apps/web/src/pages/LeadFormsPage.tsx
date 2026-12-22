import { NamedFormsManager } from '@/features/crm/components/NamedFormsManager';

/** Admin → Leads → Forms (/admin/leads/forms). */
export default function LeadFormsPage() {
  return (
    <div className="space-y-4">
      <NamedFormsManager />
    </div>
  );
}
