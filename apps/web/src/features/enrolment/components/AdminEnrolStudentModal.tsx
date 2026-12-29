import { useEffect, useMemo, useState } from 'react';
import { classWhen } from '@/lib/classWhen';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { EnrolmentService } from '../service';
import { AdminEnrolmentService, buildPaymentLink } from '../lib/adminEnrolmentService';
import { formatAgeRange } from '../lib/check-requirements';
import { useEnrolmentClassPicker } from '../hooks/useEnrolmentClassPicker';
import { usePersonPendingPayments } from '../hooks/usePersonExistingEnrolments';
import { buildEnrolledOfferingKey } from '../lib/enrolled-offerings';
import { savedEnrolmentFirstPayment } from '@shared/classCharge';
import { ConfirmDirectPayment } from '@/features/pay-direct/ConfirmDirectPayment';
import { invalidateAfterOfflinePayment } from '@/features/students/lib/offlinePaymentCaches';
import { EnrolmentClassSelectList } from './EnrolmentClassSelectList';
import { AgeOverridePanel } from './AgeOverridePanel';
import {
  AdminEnrolmentPaymentStep,
  type AdminPaymentChoice,
} from './AdminEnrolmentPaymentStep';
import { useClasses } from '@/features/classes/hooks/useClasses';
import { useLevels } from '@/features/levels/hooks/useLevels';
import { useTerms } from '@/features/terms/hooks/useTerms';
import { enrolmentShowingForAgeMessage } from '@/lib/personAge';
import { useTenant } from '@/hooks/useTenant';
import { formatOfferingPrice } from '@/lib/formatOfferingPrice';
import { computeClassTotal } from '../lib/computeClassTotal';
import { mapEnrolmentFlowError } from '../lib/mapEnrolmentFlowError';
import { EditEmailSection } from '@/features/email-texts/EditEmailSection';
import { useReleasedEditableEmail } from '@/features/email-texts/useEditableEmail';
import type { Engagement, Offering } from '@shared/schemas';
import { ageAt, parseLocalDate, personAgeAtSeasonStart } from '@shared/age';
import { currencyOf } from '@shared/currency';

import { queryKeys } from '@/lib/queryKeys';
type AdminEnrolStep = 'class' | 'payment' | 'done';

export type { AdminPaymentChoice };

interface AdminEnrolStudentModalProps {
  personId: string;
  personName: string;
  personDateOfBirth?: string | null;
  familyId?: string | null;
  guardianEmail?: string | null;
  guardianName?: string | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

/**
 * AdminEnrolStudentModal: Enrol an existing student in a class from the admin UI.
 * Supports pay-now (Stripe), send completion link by email, or record offline payment.
 */
export function AdminEnrolStudentModal({
  personId,
  personName,
  personDateOfBirth,
  familyId,
  guardianEmail,
  guardianName,
  isOpen,
  onClose,
  onSuccess,
}: AdminEnrolStudentModalProps) {
  const { t, i18n } = useTranslation();
  // The studio's own words in the pay link email (owner, 17 Dec 2026).
  const linkWords = useReleasedEditableEmail('enrolment_link');
  const tenant = useTenant();
  const queryClient = useQueryClient();

  const [step, setStep] = useState<AdminEnrolStep>('class');
  const [selectedClass, setSelectedClass] = useState<Offering | null>(null);
  const [paymentChoice, setPaymentChoice] = useState<AdminPaymentChoice | null>(null);
  const [completionLink, setCompletionLink] = useState<string | null>(null);
  const [linkWarning, setLinkWarning] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [showFullLink, setShowFullLink] = useState(false);
  const [engagementId, setEnrolmentId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);
  const [showAllClasses, setShowAllClasses] = useState(false);
  const [ageOverrideConfirmed, setAgeOverrideConfirmed] = useState(false);
  const [ageOverrideReason, setAgeOverrideReason] = useState('');
  const [paymentConfirmed, setPaymentConfirmed] = useState<string | null>(null);

  const { classes, isLoading: classesLoading, error: classesError } = useClasses({
    publicOnly: false,
  });
  const { terms } = useTerms({ page: 1 });
  const { levels } = useLevels();

  const classPicker = useEnrolmentClassPicker({
    personId,
    personDateOfBirth,
    classes,
    terms,
    allowAgeOverride: true,
    showAllClasses,
  });

  // A place already made and waiting for payment (e.g. the parent chose to pay the studio
  // directly): the class shows "Waiting for payment" and the studio confirms the payment here.
  const { data: pendingByKey } = usePersonPendingPayments(personId, isOpen);
  const pendingFor = (cls: { id: string; season_id?: string | null }): Engagement | undefined =>
    cls.season_id ? pendingByKey?.get(buildEnrolledOfferingKey(cls.id, cls.season_id)) : undefined;
  const getClassAvailability = (cls: Offering) => {
    const availability = classPicker.getClassAvailability(cls);
    return pendingFor(cls) ? { ...availability, waitingForPayment: true, selectable: true } : availability;
  };

  const levelNameById = useMemo(
    () => new Map(levels.map((l) => [l.id, l.name])),
    [levels],
  );

  const displaySeasonStart = useMemo(() => {
    const fromClass = classes.find((c) => c.season_start_date)?.season_start_date;
    if (fromClass) return fromClass;
    const seasonId = classes.find((c) => c.season_id)?.season_id;
    return seasonId ? classPicker.seasonStartById[seasonId] : undefined;
  }, [classes, classPicker.seasonStartById]);

  const studentAge = useMemo(() => {
    if (!personDateOfBirth || !displaySeasonStart) return null;
    const age = ageAt(personDateOfBirth, parseLocalDate(displaySeasonStart));
    return Number.isNaN(age) ? null : age;
  }, [personDateOfBirth, displaySeasonStart]);

  useEffect(() => {
    if (isOpen) {
      setStep('class');
      setSelectedClass(null);
      setPaymentChoice(null);
      setEnrolmentId(null);
      setError(null);
      setIsSubmitting(false);
      setDoneMessage(null);
      setCompletionLink(null);
      setLinkWarning(null);
      setCopyFeedback(null);
      setShowFullLink(false);
      setShowAllClasses(false);
      setAgeOverrideConfirmed(false);
      setAgeOverrideReason('');
      setPaymentConfirmed(null);
    }
  }, [isOpen]);

  const selectedClassEligible = selectedClass ? classPicker.isClassAgeEligible(selectedClass) : true;
  const selectedClassAlreadyEnrolled = selectedClass
    ? classPicker.isClassAlreadyEnrolled(selectedClass)
    : false;

  const { enrolledKeysLoading, isClassAlreadyEnrolled } = classPicker;
  const selectedPending = selectedClass ? pendingFor(selectedClass) : undefined;

  useEffect(() => {
    if (!selectedClass || enrolledKeysLoading) return;
    if (isClassAlreadyEnrolled(selectedClass) && !selectedPending) {
      setSelectedClass(null);
    }
  }, [selectedClass, enrolledKeysLoading, isClassAlreadyEnrolled, selectedPending]);
  const selectedClassAges = selectedClass
    ? formatAgeRange(selectedClass.min_age, selectedClass.max_age)
    : null;
  const selectedClassSeasonStart = selectedClass
    ? classPicker.classSeasonStartDate(selectedClass)
    : null;
  const selectedClassStudentAge =
    personDateOfBirth && selectedClassSeasonStart
      ? personAgeAtSeasonStart(personDateOfBirth, selectedClassSeasonStart)
      : null;

  const invalidateStudentCaches = async () => {
    if (!tenant) return;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.studentDetailEnrolments(tenant.id, personId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.studentsListEnrolments(tenant.id) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.enrolments(tenant.id) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.personExistingEnrolments(tenant.id, personId) }),
    ]);
  };

  const createPendingEnrolment = async (): Promise<string> => {
    if (!tenant || !selectedClass) {
      throw new Error('Missing tenant or class');
    }

    const created = await EnrolmentService.create(tenant, {
      person_id: personId,
      offering_id: selectedClass.id,
      season_id: selectedClass.season_id,
      status: 'pending_payment',
      age_override_confirmed: !selectedClassEligible ? ageOverrideConfirmed : undefined,
      age_override_reason: !selectedClassEligible ? ageOverrideReason : undefined,
    });

    return created.id;
  };

  const classNotReady =
    classPicker.enrolledKeysLoading ||
    !selectedClass ||
    selectedClassAlreadyEnrolled ||
    isSubmitting ||
    (!selectedClassEligible && !ageOverrideConfirmed);

  const handleClassNext = async () => {
    if (!selectedClass || !tenant || selectedClassAlreadyEnrolled) return;
    if (!selectedClassEligible && !ageOverrideConfirmed) return;
    setError(null);
    setIsSubmitting(true);
    try {
      if (!(await linkWords.save())) return;
      const id = await createPendingEnrolment();
      setEnrolmentId(id);
      setStep('payment');
    } catch (err) {
      setError(mapEnrolmentFlowError(err, t, 'admin'));
    } finally {
      setIsSubmitting(false);
    }
  };

  // One step (owner, 13 Nov 2026: fewest taps): with the parent's email known, choosing the class
  // and pressing one button enrols and emails the pay link. Other ways to pay stay one tap away.
  const quickEmail = guardianEmail?.trim() || null;
  const handleEnrolAndSendLink = async () => {
    if (!selectedClass || !tenant || !quickEmail || selectedClassAlreadyEnrolled) return;
    if (!selectedClassEligible && !ageOverrideConfirmed) return;
    setError(null);
    setIsSubmitting(true);
    try {
      // The email reads the saved words, so the ones typed here are saved first.
      if (!(await linkWords.save())) return;
      const id = await createPendingEnrolment();
      setEnrolmentId(id);
      const pricing = computeClassTotal(selectedClass, tenant);
      const completion = await AdminEnrolmentService.sendPaymentLinkEmail(tenant, {
        recipientEmail: quickEmail,
        recipientName: guardianName ?? personName,
        studentName: personName,
        className: selectedClass.name,
        engagementId: id,
        totalMinor: pricing.totalMinor,
        currency: pricing.currency,
      });
      await handlePaymentComplete({
        message: completion.emailSent
          ? t('pages.admin_enrol.link_sent', { email: quickEmail })
          : t('pages.admin_enrol.link_not_emailed', { email: quickEmail }),
        paymentChoice: 'send_link',
        paymentUrl: completion.paymentUrl,
        warning: completion.warning,
      });
    } catch (err) {
      setError(mapEnrolmentFlowError(err, t, 'admin'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePaymentComplete = async (result: {
    message: string;
    paymentChoice: AdminPaymentChoice;
    paymentUrl?: string;
    warning?: string;
  }) => {
    setPaymentChoice(result.paymentChoice);
    setDoneMessage(result.message);
    setCompletionLink(result.paymentUrl ?? null);
    setLinkWarning(result.warning ?? null);
    setStep('done');
    await invalidateStudentCaches();
    onSuccess?.();
  };

  const title =
    step === 'done'
      ? t('pages.admin_enrol.done_title')
      : t('pages.admin_enrol.title', { name: personName });

  const hiddenByAgeCount = classes.length - classPicker.availableClasses.length;

  return (
    <Modal
      isOpen={isOpen}
      title={title}
      onClose={onClose}
      className="max-w-2xl w-full"
    >
      {step === 'class' && (
        <div className="space-y-4">
          <p className="text-sm text-gray-600">{t('pages.admin_enrol.class_desc')}</p>

          {studentAge != null && classPicker.ageFilteringActive && (
            <p className="text-sm text-gray-700" role="status">
              {enrolmentShowingForAgeMessage(studentAge, t)}
            </p>
          )}

          {classesLoading || classPicker.enrolledKeysLoading ? (
            <p className="text-sm text-gray-500">{t('common.loading')}</p>
          ) : null}

          {classesError && (
            <p className="text-sm text-destructive" role="alert">
              {classesError}
            </p>
          )}

          {!classesLoading &&
            !classPicker.enrolledKeysLoading &&
            classPicker.displayClasses.length === 0 && (
            <p className="text-sm text-gray-500">{t('pages.enrolment.no_classes')}</p>
          )}

          {hiddenByAgeCount > 0 && (
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={showAllClasses}
                onChange={(e) => setShowAllClasses(e.target.checked)}
              />
              {t('pages.enrolment.show_all_classes')}
            </label>
          )}

          {!classesLoading && !classPicker.enrolledKeysLoading && classPicker.displayClasses.length > 0 && (
            <EnrolmentClassSelectList
              classes={classPicker.displayClasses}
              selectedClassId={selectedClass?.id ?? null}
              onSelectClass={(cls) => {
                setSelectedClass(cls as Offering);
                setError(null);
                setPaymentConfirmed(null);
                setAgeOverrideConfirmed(false);
                setAgeOverrideReason('');
              }}
              getClassAvailability={getClassAvailability}
              classSeasonStartDate={classPicker.classSeasonStartDate}
              personDateOfBirth={personDateOfBirth}
              listClassName="space-y-2 max-h-64 overflow-y-auto"
              showAgeMismatchDetail
              renderClassDetails={(cls) => {
                const levelName = cls.category_id ? levelNameById.get(cls.category_id) : null;
                const detailParts = [
                  levelName && levelName !== cls.name ? levelName : null,
                  classWhen(cls, t, i18n.language),
                ].filter(Boolean);

                return (
                  <>
                    <p className="font-medium">{cls.name}</p>
                    {detailParts.length > 0 && (
                      <p className="text-xs text-gray-500 mt-0.5">{detailParts.join(' · ')}</p>
                    )}
                    {cls.location && (
                      <p className="text-xs text-gray-500 mt-0.5">{cls.location}</p>
                    )}
                    <p className="text-sm font-medium mt-1">
                      {tenant &&
                        formatOfferingPrice(
                          t,
                          computeClassTotal(cls, tenant).chargeMinor,
                          currencyOf(tenant.currency),
                          i18n.language,
                          cls,
                        )}
                    </p>
                  </>
                );
              }}
            />
          )}

          {paymentConfirmed && (
            <p role="status" className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-900">
              {paymentConfirmed}
            </p>
          )}

          {selectedClass && selectedPending && (
            <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/40 p-3">
              <p className="text-sm text-gray-800">
                {t('pages.admin_enrol.waiting_for_payment', { name: personName })}
              </p>
              <ConfirmDirectPayment
                key={selectedPending.id}
                engagementId={selectedPending.id}
                defaultAmountMinor={savedEnrolmentFirstPayment(selectedPending, selectedClass.price_minor).amountMinor}
                currency={selectedClass.currency ?? tenant?.currency}
                onRecorded={() => {
                  invalidateAfterOfflinePayment(queryClient, tenant?.id, personId);
                  void invalidateStudentCaches();
                  setPaymentConfirmed(t('pages.admin_enrol.payment_confirmed', { name: personName }));
                  setSelectedClass(null);
                  onSuccess?.();
                }}
              />
            </div>
          )}

          {selectedClass && !selectedPending && !selectedClassEligible && (
            <AgeOverridePanel
              studentAge={selectedClassStudentAge}
              classAges={selectedClassAges}
              confirmed={ageOverrideConfirmed}
              reason={ageOverrideReason}
              onConfirmedChange={setAgeOverrideConfirmed}
              onReasonChange={setAgeOverrideReason}
            />
          )}

          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}

          {selectedPending ? (
            <div className="flex gap-2 pt-2">
              <Button variant="outline" className="flex-1" onClick={onClose}>
                {t('common.close')}
              </Button>
            </div>
          ) : quickEmail ? (
            <div className="space-y-2 pt-2">
              <EditEmailSection ed={linkWords} disabled={isSubmitting} hint={t('email_texts.hint_enrolment_link')} />
              <Button
                variant="primary"
                className="w-full"
                disabled={classNotReady}
                onClick={() => void handleEnrolAndSendLink()}
              >
                {isSubmitting ? t('common.loading') : t('pages.admin_enrol.enrol_and_send_link', { email: quickEmail })}
              </Button>
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={onClose}>
                  {t('common.cancel')}
                </Button>
                <Button
                  variant="outline"
                  className="flex-1"
                  disabled={classNotReady}
                  onClick={() => void handleClassNext()}
                >
                  {t('pages.admin_enrol.other_ways_to_pay')}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2 pt-2">
              <Button variant="outline" className="flex-1" onClick={onClose}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="primary"
                className="flex-1"
                disabled={classNotReady}
                onClick={() => void handleClassNext()}
              >
                {isSubmitting ? t('common.loading') : t('common.next')}
              </Button>
            </div>
          )}
        </div>
      )}

      {step === 'payment' && selectedClass && engagementId && tenant && (
        <AdminEnrolmentPaymentStep
          tenant={tenant}
          engagementId={engagementId}
          personId={personId}
          personName={personName}
          familyId={familyId}
          guardianEmail={guardianEmail}
          guardianName={guardianName}
          classRow={selectedClass}
          emailInputId="modal-payment-link-email"
          offlineMethodId="modal-offline-method"
          onComplete={(result) => void handlePaymentComplete(result)}
          onPrevious={() => setStep('class')}
        />
      )}

      {step === 'done' && (
        <div className="space-y-4">
          <p className="text-sm text-gray-700">{doneMessage}</p>
          {paymentChoice === 'send_link' && engagementId && (
            <div className="space-y-2">
              {linkWarning && (
                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded p-2">
                  {linkWarning}
                </p>
              )}
              <p className="text-xs text-gray-500 break-all">
                {t('pages.admin_enrol.link_copy')}:{' '}
                {(() => {
                  const full = completionLink ?? buildPaymentLink(engagementId);
                  return showFullLink || full.length <= 110
                    ? full
                    : `${full.slice(0, 72)}...${full.slice(-24)}`;
                })()}
              </p>
              <Button
                variant="ghost"
                className="w-full"
                onClick={() => setShowFullLink((v) => !v)}
              >
                {showFullLink
                  ? t('common.hide', { defaultValue: 'Hide full link' })
                  : t('common.show', { defaultValue: 'Show full link' })}
              </Button>
              <Button
                variant="outline"
                className="w-full"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(completionLink ?? buildPaymentLink(engagementId));
                    setCopyFeedback(
                      t('pages.admin_enrol.link_copied', {
                        defaultValue: 'Completion link copied to clipboard.',
                      }),
                    );
                  } catch {
                    setCopyFeedback(
                      t('pages.admin_enrol.link_copy_failed', {
                        defaultValue: 'Could not copy automatically. Select and copy the link manually.',
                      }),
                    );
                  }
                }}
              >
                {t('pages.admin_enrol.copy_link_action', { defaultValue: 'Copy completion link' })}
              </Button>
              {copyFeedback && <p className="text-xs text-gray-600">{copyFeedback}</p>}
            </div>
          )}
          <Button variant="primary" className="w-full" onClick={onClose}>
            {t('common.close')}
          </Button>
        </div>
      )}
    </Modal>
  );
}
