import { useEffect } from 'react';
import { EmailPurposeHint } from '@/components/EmailPurposeHint';
import { useTranslation } from 'react-i18next';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import type { Kept } from '@/hooks/useKeptTyping';
import { isExistingEmailError } from '../../intakeService';
import { SelectedClassAgeAlert } from '../../lib/selectedClassAgeValidation';
import type { EnrolmentMode } from '../../hooks/useEnrolmentContext';
import type { SelectStudentFields } from '../../hooks/useSelectStudentFields';
import { GuestExistingAccountPrompt } from '../GuestExistingAccountPrompt';
import type { SelectStudentFormState, SharedAgeAlertProps } from './types';
import { friendlyError } from '@/lib/userError';
import { PasteMessage, useFilledFromMessage } from '@/features/paste-message/PasteMessage';
import type { MessageReading } from '@shared/messageReading';
import { NewClientCameFrom } from '@/features/client-sources/NewClientCameFrom';
import type { CameFromValue } from '@/features/client-sources/cameFromValue';

/** An adult enrolling themselves (asks for a guardian if the date of birth shows under 18). */
export function NewAdultForm({
  kept,
  mode,
  fields,
  formState,
  ageAlert,
  adultDobBlocked,
  adultAge,
  adultNeedsGuardian,
  showAdultExistingPrompt,
  adultEmailChecking,
  onCreateAdult,
  onCreateMinorWithGuardian,
  onBack,
  onCancel,
  onSignInRequest,
  onEmailPayLink,
}: {
  /** What was typed on this step before, kept by the step itself. */
  kept: Kept;
  mode: EnrolmentMode;
  fields: SelectStudentFields;
  formState: SelectStudentFormState;
  ageAlert: SharedAgeAlertProps;
  adultDobBlocked: boolean;
  adultAge: number;
  adultNeedsGuardian: boolean;
  showAdultExistingPrompt: boolean;
  adultEmailChecking: boolean;
  onCreateAdult: (fields: {
    name: string;
    email?: string;
    phone?: string;
    date_of_birth?: string;
    came_from?: CameFromValue;
  }) => Promise<void>;
  onCreateMinorWithGuardian: (fields: {
    student_name: string;
    student_date_of_birth: string;
    guardian_name: string;
    guardian_email?: string;
    guardian_phone?: string;
    came_from?: CameFromValue;
  }) => Promise<void>;
  onBack: () => void;
  onCancel?: () => void;
  onSignInRequest?: () => void;
  /** The studio already has this email: email it a link straight to payment. */
  onEmailPayLink?: (input: { email: string; student?: { name: string; dateOfBirth: string } }) => Promise<void>;
}) {
  const { t } = useTranslation();
  const {
    adultName,
    setAdultName,
    adultEmail,
    setAdultEmail,
    adultPhone,
    setAdultPhone,
    adultDob,
    setAdultDob,
    guardianName,
    setGuardianName,
    guardianEmail,
    setGuardianEmail,
    guardianPhone,
    setGuardianPhone,
    cameFrom,
    setCameFrom,
  } = fields;
  const { error, setError, isSubmitting, setIsSubmitting, setForceExistingEmailPrompt } = formState;

  // Paste a message (studio admins only): fill what the message says, keep what it doesn't.
  const filled = useFilledFromMessage();
  const fillFromMessage = (reading: MessageReading) => {
    const keys: string[] = [];
    const take = (key: string, value: string | null, apply: (v: string) => void) => {
      if (!value) return;
      apply(value);
      keys.push(key);
    };
    take('adultName', reading.personName, setAdultName);
    take('adultEmail', reading.email, (v) => {
      setAdultEmail(v);
      setForceExistingEmailPrompt(false);
    });
    take('adultPhone', reading.phone, setAdultPhone);
    take('adultDob', reading.birthDate, setAdultDob);
    filled.mark(keys);
  };

  // Under 18 after all: the email and phone they typed become the parent's (still editable), instead
  // of going out of sight and being dropped.
  useEffect(() => {
    if (!adultNeedsGuardian) return;
    if (!guardianEmail && adultEmail) setGuardianEmail(adultEmail);
    if (!guardianPhone && adultPhone) setGuardianPhone(adultPhone);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the parent's fields open
  }, [adultNeedsGuardian]);

  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        setForceExistingEmailPrompt(false);
        if (showAdultExistingPrompt) return;
        if (adultDobBlocked) return;
        setIsSubmitting(true);
        try {
          if (adultNeedsGuardian) {
            await onCreateMinorWithGuardian({
              student_name: adultName,
              student_date_of_birth: adultDob,
              guardian_name: guardianName,
              guardian_email: guardianEmail || undefined,
              guardian_phone: guardianPhone || undefined,
              ...(mode === 'admin' ? { came_from: cameFrom } : {}),
            });
            return;
          }
          await onCreateAdult({
            name: adultName,
            email: adultEmail || undefined,
            phone: adultPhone || undefined,
            date_of_birth: adultDob || undefined,
            ...(mode === 'admin' ? { came_from: cameFrom } : {}),
          });
        } catch (err) {
          if (isExistingEmailError(err)) {
            setForceExistingEmailPrompt(true);
            setError(null);
          } else {
            setError(friendlyError(err, t));
          }
        } finally {
          setIsSubmitting(false);
        }
      }}
    >
      <KeptTyping kept={kept} />
      <p className="text-sm text-gray-600">
        {mode === 'guest'
          ? t('pages.enrolment.guest_adult_desc')
          : t('pages.enrolment.new_adult_desc')}
      </p>
      {mode === 'admin' && <PasteMessage form="adult" showOther onReading={fillFromMessage} />}
      <fieldset className="border rounded p-4 space-y-3">
        <legend className="text-sm font-semibold px-1">{t('pages.enrolment.personal_section')}</legend>
        <input
          type="text"
          required
          className={`form-input w-full ${filled.edge('adultName')}`}
          value={adultName}
          onChange={(e) => {
            filled.changed('adultName');
            setAdultName(e.target.value);
          }}
          placeholder={t('form.person.name')}
        />
        <input
          type="email"
          required={mode === 'guest'}
          className={`form-input w-full ${filled.edge('adultEmail')}`}
          value={adultEmail}
          onChange={(e) => {
            filled.changed('adultEmail');
            setAdultEmail(e.target.value);
            setForceExistingEmailPrompt(false);
          }}
          placeholder={t('form.person.email')}
        />
        {mode !== 'admin' && <EmailPurposeHint purpose="enrolment" />}
        {showAdultExistingPrompt && onSignInRequest && (
          <GuestExistingAccountPrompt
            onSignIn={onSignInRequest}
            email={adultEmail}
            onEmailLink={onEmailPayLink ? () => onEmailPayLink({ email: adultEmail }) : undefined}
          />
        )}
        <input
          type="tel"
          className={`form-input w-full ${filled.edge('adultPhone')}`}
          value={adultPhone}
          onChange={(e) => {
            filled.changed('adultPhone');
            setAdultPhone(e.target.value);
          }}
          placeholder={t('form.person.phone')}
        />
        <input
          type="date"
          className={`form-input w-full ${filled.edge('adultDob')}`}
          value={adultDob}
          onChange={(e) => {
            filled.changed('adultDob');
            setAdultDob(e.target.value);
          }}
          placeholder={t('form.person.date_of_birth')}
          aria-label={t('form.person.date_of_birth')}
        />
        {adultDob && !Number.isNaN(adultAge) && (
          <p
            className={[
              'inline-flex w-fit rounded-full border px-2 py-0.5 text-xs font-medium',
              adultNeedsGuardian
                ? 'border-amber-300 bg-amber-50 text-amber-800'
                : 'border-green-300 bg-green-50 text-green-800',
            ].join(' ')}
            role="status"
          >
            {adultNeedsGuardian
              ? t('pages.enrolment.status_minor')
              : t('pages.enrolment.status_adult')}
          </p>
        )}
        <SelectedClassAgeAlert
          {...ageAlert}
          dateOfBirth={adultDob}
          studentName={adultName || t('pages.enrolment.personal_section')}
        />
      </fieldset>
      {adultNeedsGuardian && (
        <fieldset className="border rounded p-4 space-y-3">
          <legend className="text-sm font-semibold px-1">{t('pages.enrolment.guardian_section')}</legend>
          <p className="text-sm text-gray-600">
            {t('pages.enrolment.minor_requires_guardian')}
          </p>
          <input
            type="text"
            required
            className="form-input w-full"
            value={guardianName}
            onChange={(e) => setGuardianName(e.target.value)}
            placeholder={t('form.person.name')}
          />
          <input
            type="email"
            required
            className="form-input w-full"
            value={guardianEmail}
            onChange={(e) => setGuardianEmail(e.target.value)}
            placeholder={t('form.person.email')}
          />
          {mode !== 'admin' && <EmailPurposeHint purpose="enrolment" />}
          <input
            type="tel"
            className="form-input w-full"
            value={guardianPhone}
            onChange={(e) => setGuardianPhone(e.target.value)}
            placeholder={t('form.person.phone')}
          />
        </fieldset>
      )}
      {mode === 'admin' && (
        <NewClientCameFrom email={adultNeedsGuardian ? guardianEmail : adultEmail} value={cameFrom} onChange={setCameFrom} sideBySide />
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2">
        {mode !== 'guest' && (
          <Button type="button" variant="outline" className="flex-1" onClick={onBack}>
            {t('common.back')}
          </Button>
        )}
        {mode === 'guest' && onCancel && (
          <Button type="button" variant="outline" className="flex-1" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        )}
        <Button
          type="submit"
          variant="primary"
          className="flex-1"
          // The email is being checked: show it is busy, so the client knows why Next waits.
          isLoading={adultEmailChecking}
          disabled={
            isSubmitting ||
            showAdultExistingPrompt ||
            adultDobBlocked
          }
        >
          {isSubmitting ? t('common.loading') : t('common.next')}
        </Button>
      </div>
    </form>
  );
}
