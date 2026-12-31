import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { type Offering, type Category, type Season, type Staff, TimeSchema } from '@shared/schemas';
import { useTranslation } from 'react-i18next';
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { FormInput, FormSelect } from '@/components/ui/form';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useTenant } from '@/hooks/useTenant';
import { isMonthlyFeesNeedGrowError, monthlyFeesShown } from '@shared/providerPairing';
import { isDevSite } from '@/lib/devStudioPicker';
import { getOfferingCoverPublicUrl } from '../lib/offeringImageStorage';
import { useDefaultClassLocation } from '../hooks/useDefaultClassLocation';
import { friendlyError } from '@/lib/userError';
import { majorToMinor, minorToMajor } from '@shared/money';
import { currencyOf } from '@shared/currency';
import { NewWorkPausedNote, useNewWorkPaused } from '@/components/billing/planPause';

const optionalUuidField = z.preprocess(
  (val) => (val === '' ? null : val),
  z.string().guid().nullable().optional(),
);

const optionalLocationField = z.preprocess(
  (val) => {
    if (val == null || val === '') return null;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      return trimmed === '' ? null : trimmed;
    }
    return val;
  },
  z.string().max(500).nullable().optional(),
);

const ClassFormSchema = z.object({
  // Empty only when the studio has no terms: the class then goes in the "Ongoing" term.
  season_id: z.union([z.string().guid('Term is required'), z.literal('')]),
  category_id: optionalUuidField,
  staff_id: optionalUuidField,
  name: z.string().min(1, 'Class name required'),
  max_capacity: z.number().positive('Max capacity must be > 0'),
  min_age: z.union([z.number().int().nonnegative(), z.nan()]).nullable().optional(),
  max_age: z.union([z.number().int().nonnegative(), z.nan()]).nullable().optional(),
  price_major: z.number().nonnegative('Price must be >= 0'),
  price_per_class_major: z.union([z.number().positive(), z.nan()]).nullable().optional(),
  early_price_per_class_major: z.union([z.number().positive(), z.nan()]).nullable().optional(),
  min_price_per_class_major: z.union([z.number().positive(), z.nan()]).nullable().optional(),
  currency: z.string().optional(),
  day_of_week: z
    .union([z.number().int().min(0).max(6), z.nan()])
    .nullable()
    .optional(),
  start_time: TimeSchema,
  end_time: TimeSchema,
  is_public: z.enum(['true', 'false']).optional(),
  waiver_required: z.enum(['true', 'false']).optional(),
  billing_mode: z.enum(['one_time', 'recurring']).optional(),
  status: z.enum(['active', 'cancelled', 'full']).optional(),
  location: optionalLocationField,
});

type OfferingFormValues = z.infer<typeof ClassFormSchema>;
export type ClassFormImageIntent = { file: File } | { remove: true } | null;

interface ClassFormProps {
  classItem?: Partial<Offering>;
  terms: Season[];
  levels: Category[];
  teachers: Staff[];
  onSubmit: (data: Partial<Offering>, imageIntent: ClassFormImageIntent) => Promise<void>;
  isLoading?: boolean;
}

/**
 * A new class starts in the studio's current term: the active one, otherwise
 * the next upcoming one, otherwise the only term there is.
 */
export function defaultTermId(terms: Pick<Season, 'id' | 'status' | 'start_date'>[]): string {
  const active = terms.find((term) => term.status === 'active');
  if (active) return active.id;
  const upcoming = terms
    .filter((term) => term.status === 'upcoming')
    .sort((a, b) => a.start_date.localeCompare(b.start_date))[0];
  if (upcoming) return upcoming.id;
  return terms.length === 1 ? terms[0].id : '';
}

/** A studio with one teacher: a new class is theirs. */
export function defaultTeacherId(teachers: Pick<Staff, 'id'>[]): string {
  return teachers.length === 1 ? teachers[0].id : '';
}

/** One hour after a start time ("23:30" gives "00:30"); '' when it isn't a time. */
function hourAfter(start: string | undefined): string {
  const match = /^(\d{2}):(\d{2})/.exec(start ?? '');
  if (!match) return '';
  const minutes = (Number(match[1]) * 60 + Number(match[2]) + 60) % (24 * 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

function toFormValues(
  classItem: Partial<Offering> | undefined,
  defaultCurrency: string,
  monthlyAllowed = true,
): OfferingFormValues {
  return {
    season_id: classItem?.season_id || '',
    category_id: classItem?.category_id ?? '',
    staff_id: classItem?.staff_id ?? '',
    name: classItem?.name || '',
    max_capacity: classItem?.max_capacity ?? 10,
    min_age: classItem?.min_age ?? null,
    max_age: classItem?.max_age ?? null,
    price_major: classItem?.price_minor != null ? minorToMajor(classItem.price_minor) : 0,
    price_per_class_major: classItem?.price_per_class_minor != null ? minorToMajor(classItem.price_per_class_minor) : null,
    early_price_per_class_major:
      classItem?.early_price_per_class_minor != null ? minorToMajor(classItem.early_price_per_class_minor) : null,
    min_price_per_class_major:
      classItem?.min_price_per_class_minor != null ? minorToMajor(classItem.min_price_per_class_minor) : null,
    currency: classItem?.currency || defaultCurrency,
    day_of_week: classItem?.day_of_week ?? null,
    start_time: classItem?.start_time || '09:00',
    end_time: classItem?.end_time || '10:00',
    is_public: (classItem?.is_public ?? true) ? 'true' : 'false',
    // New classes need a signed form, as the database default; a studio can say no (e.g. a plan).
    // Off unless the studio switches it on (owner rule).
    waiver_required: (classItem?.waiver_required ?? false) ? 'true' : 'false',
    billing_mode: classItem?.billing_mode ?? (monthlyAllowed ? 'recurring' : 'one_time'),
    status: classItem?.status || 'active',
    location: classItem?.location ?? '',
  };
}

/** Term pricing fields: empty = not set. */
function majorToMinorOrNull(value: number | null | undefined): number | null {
  return value == null || Number.isNaN(value) || value <= 0 ? null : majorToMinor(value);
}

function toClassPayload(values: OfferingFormValues): Partial<Offering> {
  const billingMode = values.billing_mode ?? 'one_time';

  return {
    season_id: values.season_id || null,
    category_id: values.category_id || null,
    staff_id: values.staff_id || null,
    name: values.name,
    max_capacity: values.max_capacity,
    min_age: Number.isNaN(values.min_age) ? null : (values.min_age ?? null),
    max_age: Number.isNaN(values.max_age) ? null : (values.max_age ?? null),
    price_minor: majorToMinor(values.price_major),
    price_per_class_minor: majorToMinorOrNull(values.price_per_class_major),
    early_price_per_class_minor: majorToMinorOrNull(values.early_price_per_class_major),
    min_price_per_class_minor: majorToMinorOrNull(values.min_price_per_class_major),
    currency: values.currency,
    day_of_week: Number.isNaN(values.day_of_week) ? null : values.day_of_week ?? null,
    start_time: values.start_time,
    end_time: values.end_time,
    is_public: values.is_public === 'true',
    waiver_required: values.waiver_required === 'true',
    delivery_mode: 'scheduled',
    billing_mode: billingMode,
    billing_interval: billingMode === 'recurring' ? 'monthly' : null,
    status: values.status,
    location: values.location?.trim() || null,
  };
}

export function ClassForm({
  classItem,
  terms,
  levels,
  teachers,
  onSubmit,
  isLoading,
}: ClassFormProps) {
  const { t } = useTranslation();
  // The first pause step (31 Dec 2026): no new work, said kindly, while the studio isn't paying.
  const newWorkPaused = useNewWorkPaused();
  const tenant = useTenant();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [removeCover, setRemoveCover] = useState(false);

  // Monthly fees need Grow, Takbull (dev site only until confirmed) or pay at the studio: a
  // YPay / Invoice4U studio cannot make a class monthly. A class that is monthly already stays editable.
  const monthlyAllowed = monthlyFeesShown(tenant?.payment_provider, isDevSite()) || classItem?.billing_mode === 'recurring';
  // With terms, one must be chosen; with none, the class goes in "Ongoing" (season_id empty).
  const hasTerms = terms.length > 0;
  const schema = useMemo(
    () =>
      hasTerms
        ? ClassFormSchema.extend({ season_id: z.string().guid(t('form.class.term_required')) })
        : ClassFormSchema,
    [hasTerms, t],
  );
  const form = useForm<z.input<typeof ClassFormSchema>, unknown, OfferingFormValues>({
    resolver: zodResolver(schema),
    defaultValues: toFormValues(classItem, currencyOf(tenant?.currency), monthlyAllowed),
    mode: 'onBlur',
  });

  // New class: the end time follows the start time (one hour later) until it is changed by hand.
  const startTime = form.watch('start_time');
  /** The start time an end time typed last time came back with: that end time stays. */
  const endCameBackWith = useRef<string | null>(null);
  useEffect(() => {
    if (classItem?.id || form.getFieldState('end_time').isDirty || endCameBackWith.current === startTime) return;
    const end = hourAfter(startTime);
    if (end) form.setValue('end_time', end);
  }, [startTime, classItem?.id, form]);

  // A new class: prefill the term and teacher once they load (still editable).
  const isNew = !classItem?.id;
  const suggestedTerm = isNew ? defaultTermId(terms) : '';
  const suggestedTeacher = isNew ? defaultTeacherId(teachers) : '';
  useEffect(() => {
    if (suggestedTerm && !form.getValues('season_id')) form.setValue('season_id', suggestedTerm);
  }, [suggestedTerm, form]);
  useEffect(() => {
    if (suggestedTeacher && !form.getValues('staff_id')) form.setValue('staff_id', suggestedTeacher);
  }, [suggestedTeacher, form]);

  const existingCoverUrl = useMemo(
    () =>
      classItem?.cover_image_path
        ? getOfferingCoverPublicUrl(classItem.cover_image_path)
        : null,
    [classItem?.cover_image_path]
  );

  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!pendingFile) {
      setPendingPreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(pendingFile);
    setPendingPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [pendingFile]);

  const previewUrl = removeCover ? null : (pendingPreviewUrl ?? existingCoverUrl);

  // New class: start the location at the studio's usual one (only into an empty, untouched field).
  const defaultLocation = useDefaultClassLocation(!classItem?.id);
  useEffect(() => {
    if (!defaultLocation || classItem?.id) return;
    if (form.getFieldState('location').isDirty || form.getValues('location')) return;
    form.setValue('location', defaultLocation);
  }, [defaultLocation, classItem?.id, form]);

  // A new class's term, teacher, place and end time are filled in above, sometimes a moment later:
  // left as suggested they are kept as '', so they never pass for typing.
  const typed = form.watch();
  const unlessSuggested = (value: string | null | undefined, suggested: string | null) =>
    value === (suggested ?? '') ? '' : (value ?? '');
  const kept = useKeptTyping({
    key: `class:${classItem?.id ?? 'new'}`,
    values: isNew
      ? {
          ...typed,
          season_id: unlessSuggested(typed.season_id, suggestedTerm),
          staff_id: unlessSuggested(typed.staff_id as string | null, suggestedTeacher),
          location: unlessSuggested(typed.location as string | null, defaultLocation),
          end_time: unlessSuggested(typed.end_time, hourAfter(typed.start_time)),
        }
      : typed,
    restore: (v) => {
      endCameBackWith.current = v.end_time ? v.start_time : null;
      const suggested = isNew
        ? {
            season_id: v.season_id || suggestedTerm,
            staff_id: v.staff_id || suggestedTeacher,
            location: v.location || (defaultLocation ?? ''),
            end_time: v.end_time || hourAfter(v.start_time),
          }
        : {};
      form.reset({ ...form.getValues(), ...v, ...suggested }, { keepDefaultValues: true });
    },
  });

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setPendingFile(file);
    if (file) {
      setRemoveCover(false);
    }
  };

  const handleSubmit = async (values: OfferingFormValues) => {
    try {
      setSubmitError(null);
      setSubmitSuccess(false);
      const imageIntent: ClassFormImageIntent = pendingFile
        ? { file: pendingFile }
        : removeCover
          ? { remove: true }
          : null;

      await onSubmit(toClassPayload(values), imageIntent);
      kept.done();
      setSubmitSuccess(true);
      setPendingFile(null);
      setRemoveCover(false);
      if (!classItem?.id) {
        form.reset({
          ...toFormValues(undefined, currencyOf(tenant?.currency), monthlyAllowed),
          location: defaultLocation ?? '',
        });
      }
    } catch (error) {
      // The DB guard (monthly classes need a provider that can charge monthly): the form's
      // ordinary save error, no provider wording.
      if (isMonthlyFeesNeedGrowError(error)) {
        setSubmitError(t('common.error'));
        return;
      }
      if (error instanceof Error && error.message.startsWith('errors.')) {
        setSubmitError(t(error.message));
        return;
      }
      setSubmitError(friendlyError(error, t));
    }
  };

  const isCreating = !classItem?.id;
  // A folded field with a problem opens "Details we filled in for you", so nothing is hidden.
  const errors = form.formState.errors;
  const foldedHasError = Boolean(
    errors.season_id || errors.location || errors.category_id || errors.staff_id || errors.max_capacity ||
      errors.end_time || errors.min_age || errors.max_age || errors.billing_mode || errors.status ||
      errors.is_public || errors.waiver_required,
  );
  const dayOptions = [
    { value: '', label: `-- ${t('common.select')} --` },
    ...Array.from({ length: 7 }, (_, day) => ({
      value: String(day),
      label: t(`form.class.day_${day}`),
    })),
  ];

  // Editing a class the studio already has keeps working; only a new class waits.
  if (newWorkPaused && !classItem) return <NewWorkPausedNote />;

  return (
    <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4 p-4">
      <KeptTyping kept={kept} />
      {submitError && (
        <div className="alert-error" role="alert">
          {submitError}
        </div>
      )}

      {submitSuccess && (
        <div className="alert-success" role="status">
          {isCreating ? t('common.success_created') : t('common.success_updated')}
        </div>
      )}

      <FormInput
        htmlFor="name"
        label={t('form.class.name')}
        placeholder={t('form.class.name')}
        error={form.formState.errors.name?.message}
        required
        {...form.register('name')}
      />

      {/* Owner, 13 Nov 2026 (fewest steps): only what we can't know is shown; the rest is filled in. */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <FormSelect
          htmlFor="day_of_week"
          label={t('form.class.day_of_week')}
          error={form.formState.errors.day_of_week?.message}
          {...form.register('day_of_week', {
            // No day is null here too (after a reset): Number(null) would make it Sunday.
            setValueAs: (value) => (value === '' || value == null ? null : Number(value)),
          })}
          options={dayOptions}
        />

        <FormInput
          htmlFor="start_time"
          label={t('form.class.start_time')}
          type="time"
          error={form.formState.errors.start_time?.message}
          required
          {...form.register('start_time')}
        />

        <FormInput
          htmlFor="price_major"
          label={t('form.class.price_families_pay')}
          type="number"
          min="0"
          step="0.01"
          helperText={t('form.class.price_families_pay_help')}
          error={form.formState.errors.price_major?.message}
          required
          {...form.register('price_major', { valueAsNumber: true })}
        />
      </div>

      <details className="rounded-md border border-gray-200 p-3" open={foldedHasError || undefined}>
        <summary className="cursor-pointer font-medium">{t('studio_setup.filled_for_you')}</summary>
        <div className="mt-3 space-y-4">
          {hasTerms ? (
            <FormSelect
              htmlFor="season_id"
              label={t('form.class.term')}
              error={form.formState.errors.season_id?.message}
              required
              {...form.register('season_id')}
            >
              <option value="">-- {t('common.select')} --</option>
              {terms.map((term) => (
                <option key={term.id} value={term.id}>
                  {term.name}
                </option>
              ))}
            </FormSelect>
          ) : (
            <p className="text-sm text-muted-foreground" role="note">
              {t('form.class.ongoing_term_note')}
            </p>
          )}
          <FormInput
            htmlFor="location"
            label={t('form.class.location')}
            placeholder={t('form.class.location_placeholder')}
            error={form.formState.errors.location?.message}
            {...form.register('location')}
          />
          <FormSelect
            htmlFor="category_id"
            label={t('form.class.level')}
            error={form.formState.errors.category_id?.message}
            {...form.register('category_id')}
          >
            <option value="">-- {t('common.optional')} --</option>
            {levels.map((level) => (
              <option key={level.id} value={level.id}>
                {level.name}
              </option>
            ))}
          </FormSelect>
          <FormSelect
            htmlFor="staff_id"
            label={t('form.class.teacher')}
            error={form.formState.errors.staff_id?.message}
            {...form.register('staff_id')}
          >
            <option value="">-- {t('common.optional')} --</option>
            {teachers.map((teacher) => (
              <option key={teacher.id} value={teacher.id}>
                {teacher.name}
              </option>
            ))}
          </FormSelect>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <FormInput
              htmlFor="max_capacity"
              label={t('form.class.max_capacity')}
              type="number"
              min="1"
              error={form.formState.errors.max_capacity?.message}
              required
              {...form.register('max_capacity', { valueAsNumber: true })}
            />

            <FormInput
              htmlFor="end_time"
              label={t('form.class.end_time')}
              type="time"
              error={form.formState.errors.end_time?.message}
              required
              {...form.register('end_time')}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <FormInput
              htmlFor="min_age"
              label={t('form.class.min_age')}
              type="number"
              min="0"
              placeholder={t('form.class.age_placeholder')}
              error={form.formState.errors.min_age?.message}
              {...form.register('min_age', { valueAsNumber: true })}
            />

            <FormInput
              htmlFor="max_age"
              label={t('form.class.max_age')}
              type="number"
              min="0"
              placeholder={t('form.class.age_placeholder')}
              error={form.formState.errors.max_age?.message}
              {...form.register('max_age', { valueAsNumber: true })}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <FormInput
              htmlFor="price_per_class_major"
              label={t('form.class.price_per_class')}
              type="number"
              min="0"
              step="0.01"
              placeholder={t('form.class.price_per_class_placeholder')}
              error={form.formState.errors.price_per_class_major?.message}
              {...form.register('price_per_class_major', { valueAsNumber: true })}
            />
            <FormInput
              htmlFor="early_price_per_class_major"
              label={t('form.class.early_price_per_class')}
              type="number"
              min="0"
              step="0.01"
              placeholder={t('form.class.price_per_class_placeholder')}
              error={form.formState.errors.early_price_per_class_major?.message}
              {...form.register('early_price_per_class_major', { valueAsNumber: true })}
            />
            <FormInput
              htmlFor="min_price_per_class_major"
              label={t('form.class.min_price_per_class')}
              type="number"
              min="0"
              step="0.01"
              placeholder={t('form.class.min_price_per_class_placeholder')}
              error={form.formState.errors.min_price_per_class_major?.message}
              {...form.register('min_price_per_class_major', { valueAsNumber: true })}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <FormSelect
              htmlFor="billing_mode"
              label={t('form.class.billing_frequency')}
              error={form.formState.errors.billing_mode?.message}
              {...form.register('billing_mode')}
            >
              <option value="one_time">{t('billing.one_time', { defaultValue: 'One-time' })}</option>
              {/* Only offered where the studio's provider can charge monthly; a monthly class stays editable. */}
              {monthlyAllowed && <option value="recurring">{t('billing.monthly')}</option>}
            </FormSelect>

            <FormSelect
              htmlFor="status"
              label={t('form.class.status')}
              error={form.formState.errors.status?.message}
              {...form.register('status')}
            >
              <option value="active">{t('form.class.status_active')}</option>
              <option value="full">{t('form.class.status_full')}</option>
              <option value="cancelled">{t('form.class.status_cancelled')}</option>
            </FormSelect>
          </div>
          <FormSelect
            htmlFor="is_public"
            label={t('form.class.is_public')}
            error={form.formState.errors.is_public?.message}
            {...form.register('is_public')}
          >
            <option value="true">{t('common.yes')}</option>
            <option value="false">{t('common.no')}</option>
          </FormSelect>
          <FormSelect
            htmlFor="waiver_required"
            label={t('form.class.waiver_required')}
            helperText={t('form.class.waiver_required_help')}
            error={form.formState.errors.waiver_required?.message}
            {...form.register('waiver_required')}
          >
            <option value="true">{t('common.yes')}</option>
            <option value="false">{t('common.no')}</option>
          </FormSelect>
          <div className="space-y-2">
            <label htmlFor="cover_image" className="block text-sm font-medium text-gray-700">
              {t('form.class.cover_image')}
            </label>
            <input
              id="cover_image"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              className="block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm"
            />
            <p className="text-xs text-gray-500">{t('form.class.cover_image_hint')}</p>
            {previewUrl && (
              <img
                src={previewUrl}
                alt={t('form.class.cover_image')}
                className="h-24 w-40 rounded border border-gray-200 object-cover"
              />
            )}
            {(previewUrl || classItem?.cover_image_path) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setPendingFile(null);
                  setRemoveCover(true);
                }}
              >
                {t('form.class.remove_cover_image')}
              </Button>
            )}
          </div>
        </div>
      </details>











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
            form.reset(toFormValues(classItem, currencyOf(tenant?.currency), monthlyAllowed));
            setSubmitError(null);
            setSubmitSuccess(false);
            setPendingFile(null);
            setRemoveCover(false);
          }}
        >
          {t('form.cancel')}
        </Button>
      </div>
    </form>
  );
}
