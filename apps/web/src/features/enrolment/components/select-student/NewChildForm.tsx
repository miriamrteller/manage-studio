import { useTranslation } from 'react-i18next';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import type { Kept } from '@/hooks/useKeptTyping';
import { SelectedClassAgeAlert } from '../../lib/selectedClassAgeValidation';
import type { GuardianProfile } from '../../onboardingService';
import type { SelectStudentFields } from '../../hooks/useSelectStudentFields';
import type { SelectStudentFormState, SharedAgeAlertProps } from './types';
import { friendlyError } from '@/lib/userError';

/** A signed-in parent adds a new child to their own family. */
export function NewChildForm({
  kept,
  guardian,
  fields,
  formState,
  ageAlert,
  studentDobBlocked,
  onCreateMinor,
  onBack,
}: {
  /** What was typed on this step before, kept by the step itself. */
  kept: Kept;
  guardian: GuardianProfile | null;
  fields: SelectStudentFields;
  formState: SelectStudentFormState;
  ageAlert: SharedAgeAlertProps;
  studentDobBlocked: boolean;
  onCreateMinor: (fields: { student_name: string; student_date_of_birth: string }) => Promise<void>;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const { studentName, setStudentName, studentDob, setStudentDob } = fields;
  const { error, setError, isSubmitting, setIsSubmitting } = formState;

  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        if (studentDobBlocked) return;
        setIsSubmitting(true);
        try {
          await onCreateMinor({ student_name: studentName, student_date_of_birth: studentDob });
        } catch (err) {
          setError(friendlyError(err, t));
        } finally {
          setIsSubmitting(false);
        }
      }}
    >
      <KeptTyping kept={kept} />
      <p className="text-sm text-gray-600">{t('pages.enrolment.new_child_desc')}</p>
      {guardian && (
        <div className="rounded border border-gray-200 bg-gray-50 p-4 text-sm space-y-1">
          <p className="font-medium">{t('pages.enrolment.guardian_section')}</p>
          <p>{guardian.name}</p>
          {guardian.email && <p>{guardian.email}</p>}
          {guardian.phone && <p>{guardian.phone}</p>}
        </div>
      )}
      <fieldset className="border rounded p-4 space-y-3">
        <legend className="text-sm font-semibold px-1">{t('pages.enrolment.student_section')}</legend>
        <label className="block text-sm">
          <span className="block font-medium mb-1">{t('form.person.name')}</span>
          <input type="text" required autoComplete="off" className="form-input w-full" value={studentName} onChange={(e) => setStudentName(e.target.value)} />
        </label>
        <label className="block text-sm">
          <span className="block font-medium mb-1">{t('form.person.date_of_birth')}</span>
          <input type="date" required className="form-input w-full" value={studentDob} onChange={(e) => setStudentDob(e.target.value)} />
        </label>
        <SelectedClassAgeAlert
          {...ageAlert}
          dateOfBirth={studentDob}
          studentName={studentName || t('pages.enrolment.student_section')}
        />
      </fieldset>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2">
        <Button type="button" variant="outline" className="flex-1" onClick={onBack}>
          {t('common.back')}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="flex-1"
          disabled={
            isSubmitting ||
            studentDobBlocked
          }
        >
          {isSubmitting ? t('common.loading') : t('common.next')}
        </Button>
      </div>
    </form>
  );
}
