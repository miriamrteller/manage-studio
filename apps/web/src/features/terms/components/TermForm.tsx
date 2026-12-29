import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { type Season } from '@shared/schemas';
import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { z } from 'zod';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import { FormInput, FormSelect } from '../../../components/ui/form';
import { nextTermDefaults } from '../lib/nextTerm';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { friendlyError } from '@/lib/userError';

// Schema source: SPEC.md — Terms table
// Columns: id, tenant_id, name, start_date, end_date, status, created_at
// Notes:
// - System fields (id, tenant_id, created_at) are NOT in form
// - Dates are in ISO format (YYYY-MM-DD)
// - Status: planning, active, completed
// - end_date must be after start_date (validated in server)

// Form schema for creating/editing terms (without system fields)
// Status values must match DB CHECK constraint: ('upcoming', 'active', 'completed', 'archived')
const TermFormSchema = z.object({
  name: z.string().min(1, 'Term name required').optional(),
  start_date: z.string().date('Invalid date format').optional(),
  end_date: z.string().date('Invalid date format').optional(),
  status: z.enum(['upcoming', 'active', 'completed', 'archived']).optional(),
});

interface TermFormProps {
  term?: Partial<Season>;
  /** The studio's terms: a new term starts right after the latest one (editable). */
  existingTerms?: Partial<Season>[];
  onSubmit: (data: Partial<Season>) => Promise<void>;
  isLoading?: boolean;
}

export const TermForm = ({ term, existingTerms = [], onSubmit, isLoading }: TermFormProps) => {
  const { t } = useTranslation();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState(false);

  const form = useForm({
    resolver: zodResolver(TermFormSchema),
    defaultValues: (term || nextTermDefaults(existingTerms)) as Partial<Season>,
    mode: 'onBlur',
  });

  const [name, startDate, endDate, status] = form.watch(['name', 'start_date', 'end_date', 'status']);
  const kept = useKeptTyping({
    key: `term:${term?.id ?? 'new'}`,
    values: { name: name ?? '', start_date: startDate ?? '', end_date: endDate ?? '', status: (status ?? '') as string },
    restore: (v) => form.reset({ ...form.getValues(), ...v } as Partial<Season>, { keepDefaultValues: true }),
  });

  const handleSubmit = async (data: Partial<Season>) => {
    try {
      setSubmitError(null);
      setSubmitSuccess(false);
      await onSubmit(data);
      kept.done();
      setSubmitSuccess(true);
      if (!term) {
        form.reset();
      }
    } catch (error) {
      setSubmitError(
        friendlyError(error, t)
      );
    }
  };

  const isCreating = !term?.id;

  return (
    <form
      onSubmit={form.handleSubmit(handleSubmit)}
      className="space-y-4 p-4"
    >
      <KeptTyping kept={kept} />
      {/* Error message */}
      {submitError && (
        <div className="alert-error" role="alert">
          {submitError}
        </div>
      )}

      {/* Success message */}
      {submitSuccess && (
        <div className="alert-success" role="status">
          {isCreating
            ? t('common.success_created')
            : t('common.success_updated')}
        </div>
      )}

      {/* Term Name field — REQUIRED */}
      <FormInput
        htmlFor="name"
        label={t('form.term.name')}
        placeholder={t('form.term.name')}
        error={form.formState.errors.name?.message}
        required
        {...form.register('name')}
      />

      {/* Start Date field — REQUIRED, ISO format */}
      <FormInput
        htmlFor="start_date"
        label={t('form.term.start_date')}
        type="date"
        error={form.formState.errors.start_date?.message}
        required
        {...form.register('start_date')}
      />

      {/* End Date field — REQUIRED, ISO format */}
      <FormInput
        htmlFor="end_date"
        label={t('form.term.end_date')}
        type="date"
        error={form.formState.errors.end_date?.message}
        required
        {...form.register('end_date')}
      />

      {/* Status field — enum dropdown */}
      <FormSelect
        htmlFor="status"
        label={t('form.term.status')}
        error={form.formState.errors.status?.message}
        {...form.register('status')}
      >
        <option value="">-- {t('common.select')} --</option>
        <option value="upcoming">{t('form.term.status_upcoming')}</option>
        <option value="active">{t('form.term.status_active')}</option>
        <option value="completed">{t('form.term.status_completed')}</option>
        <option value="archived">{t('form.term.status_archived')}</option>
      </FormSelect>

      {/* Form buttons */}
      <div className="flex gap-2 pt-4">
        <Button
          type="submit"
          variant="primary"
          disabled={isLoading || form.formState.isSubmitting}
          isLoading={isLoading || form.formState.isSubmitting}
        >
          {isCreating ? t('common.create') : t('common.save')}
        </Button>
        <Button
          type="reset"
          variant="outline"
          onClick={() => {
            form.reset();
            setSubmitError(null);
            setSubmitSuccess(false);
          }}
        >
          {t('form.cancel')}
        </Button>
      </div>
    </form>
  );
};
