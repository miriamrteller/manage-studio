import { useWorkModes } from '@/hooks/useWorkModes';
import { localeFor } from '@shared/format';
import { useNavigate, useLocation } from 'react-router-dom';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { FilterMultiSelect, type FilterOption } from '@/components/shared/table';
import {
  filterEnrolmentsByStatus,
  getEnrolmentStatusFilterOptions,
} from '@/features/enrolment/lib/enrolmentFilterOptions';
import { NoFamilyAccountError } from '@/features/enrolment/lib/resolveGuardianProfile';
import { useParentPortal, type EngagementWithOffering } from './useParentPortal';
import { EditChildModal } from './EditChildModal';
import { AddChildModal } from './AddChildModal';
import { EnrolmentRow } from './EnrolmentRow';
import { GuardianSelfSection, GuardianSetupRequiredCard } from './GuardianSelfSection';
import { UpcomingSessionsSection } from './UpcomingSessionsSection';
import { ContactPreferencesEditor } from '@/components/shared/ContactPreferencesEditor';
import { AccountMenu } from '@/components/shared/AccountMenu';
import { buildUpcomingSessions } from '@/features/enrolment/lib/upcomingSessions';
import { formatPersonDateOfBirthDisplay } from '@/lib/personAge';
import { readPortalHighlightState } from '@/lib/portalHighlight';
import { useTenant } from '@/hooks/useTenant';
import { PersonConsentPanel } from '@/components/legal/PersonConsentPanel';
import { PortalClassCards } from '@/features/class-cards/components/PortalClassCards';
import { PortalShop, type ShopPerson } from '@/features/shop/components/PortalShop';
import { formatCurrency, formatDate } from '@shared/format';
import { STUDIO_TIME_ZONE } from '@shared/studioTime';
import { CLIENT_PORTAL_PATH } from '@shared/appPaths';
import { isMinor } from '@shared/age';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { StillToPayBar } from '@/components/shared/StillToPayBar';
import { JobPaymentService } from '@/features/jobs/services/jobPaymentService';
import { currencyOf } from '@shared/currency';
import { MyDetailsDialog } from './MyDetailsDialog';
import { useMyOwed } from './useMyOwed';

export function ParentPortal() {
  const tenant = useTenant();
  // "Add child" only when parents pay for children (Settings › Business).
  const { families } = useWorkModes();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [portalHighlight] = useState(() => readPortalHighlightState(location.state));
  const { data, isLoading, error } = useParentPortal();
  const [editingChildId, setEditingChildId] = useState<string | null>(null);
  const [showAddChild, setShowAddChild] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  // A tidier parent account (audit C14 to C17): one Enrol per person, a "still to pay" bar,
  // and consents under My details. On the release list, so studios see it on the same day.
  const tidier = useIsReleased()('tidier_parent_account');
  const owedQuery = useMyOwed(tidier);
  const [selectedEnrolmentStatuses, setSelectedEnrolmentStatuses] = useState<FilterOption[]>([]);
  const [showSuccessBanner, setShowSuccessBanner] = useState(Boolean(portalHighlight?.enrolmentSuccess));
  const scrolledRef = useRef(false);

  const children = data?.children;
  const guardian = data?.guardian;
  const guardianMissing = data?.guardianMissing ?? false;
  const payments = data?.payments ?? [];
  const enrolmentsByPerson = data?.enrolmentsByPerson;

  const enrolmentStatusOptions = useMemo(() => getEnrolmentStatusFilterOptions(t), [t]);
  const enrolmentStatusFilterValues = selectedEnrolmentStatuses.map((s) => s.value);

  const filteredChildren = useMemo(() => {
    const childList = children ?? [];
    if (enrolmentStatusFilterValues.length === 0) return childList;
    return childList.filter((child) => {
      const enrolments = enrolmentsByPerson?.[child.id] ?? [];
      return filterEnrolmentsByStatus(enrolments, enrolmentStatusFilterValues).length > 0;
    });
  }, [children, enrolmentsByPerson, enrolmentStatusFilterValues]);

  const getVisibleEnrolments = (personId: string): EngagementWithOffering[] => {
    const enrolments = enrolmentsByPerson?.[personId] ?? [];
    return filterEnrolmentsByStatus(enrolments, enrolmentStatusFilterValues);
  };

  const personNames = useMemo(() => {
    const names: Record<string, string> = {};
    for (const child of children ?? []) names[child.id] = child.name;
    if (guardian) names[guardian.personId] = guardian.name;
    return names;
  }, [children, guardian]);

  const upcomingSessions = useMemo(
    () => buildUpcomingSessions(enrolmentsByPerson ?? {}, personNames),
    [enrolmentsByPerson, personNames],
  );

  const showPersonNameOnUpcoming = Object.keys(personNames).length > 1;

  // Shop orders are for one person and paid through an active class enrolment: children first.
  const shopPeople = useMemo<ShopPerson[]>(() => {
    const isEnrolled = (id: string) => (enrolmentsByPerson?.[id] ?? []).some((e) => e.status === 'active');
    const list = (children ?? []).map((c) => ({ id: c.id, name: c.name, enrolled: isEnrolled(c.id) }));
    if (guardian) list.push({ id: guardian.personId, name: guardian.name, enrolled: isEnrolled(guardian.personId) });
    return list;
  }, [children, guardian, enrolmentsByPerson]);

  const highlightPersonId = useMemo(() => {
    if (portalHighlight?.highlightPersonId) return portalHighlight.highlightPersonId;
    if (!portalHighlight?.highlightEngagementId || !enrolmentsByPerson) return undefined;
    for (const [personId, enrolments] of Object.entries(enrolmentsByPerson)) {
      if (enrolments.some((entry) => entry.id === portalHighlight.highlightEngagementId)) {
        return personId;
      }
    }
    return undefined;
  }, [enrolmentsByPerson, portalHighlight?.highlightEngagementId, portalHighlight?.highlightPersonId]);

  useEffect(() => {
    if (!portalHighlight || isLoading || scrolledRef.current) return;

    const frame = requestAnimationFrame(() => {
      const targetId = portalHighlight.highlightEngagementId
        ? `portal-enrolment-${portalHighlight.highlightEngagementId}`
        : highlightPersonId === guardian?.personId
          ? 'portal-guardian-self'
          : highlightPersonId
            ? `portal-child-${highlightPersonId}`
            : null;

      if (targetId) {
        document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      scrolledRef.current = true;
      if (location.state) {
        navigate(location.pathname, { replace: true, state: null });
      }
    });

    return () => cancelAnimationFrame(frame);
  }, [guardian?.personId, highlightPersonId, isLoading, location.pathname, location.state, navigate, portalHighlight]);

  if (isLoading) {
    return (
      <div role="status" aria-live="polite">
        {t('common.loading')}
      </div>
    );
  }

  if (error) {
    return (
      <div role="alert" className="bg-red-50 border border-red-200 rounded p-4 text-red-700">
        {error instanceof NoFamilyAccountError ? t('errors.no_family_account') : t('errors.dashboard_load_failed')}
      </div>
    );
  }

  const editingChild = (children ?? []).find((child) => child.id === editingChildId) ?? null;

  const owed = owedQuery.data ?? [];
  const owedTotal = owed.reduce((sum, item) => sum + item.amountMinor, 0);
  const onlyOwed = owed.length === 1 ? owed[0] : null;
  const owedPath = onlyOwed
    ? onlyOwed.publicToken
      ? JobPaymentService.payUrlFor(onlyOwed.publicToken)
      : onlyOwed.kind === 'class_place'
        ? `/enrol/pay/${encodeURIComponent(onlyOwed.engagementId)}`
        : null
    : null;
  const owedAction = owedPath
    ? {
        label: t('pages.jobs.client_portal.pay'),
        onClick: () =>
          owedPath.startsWith('/enrol/') ? navigate(owedPath, { state: { from: CLIENT_PORTAL_PATH } }) : window.location.assign(owedPath),
      }
    : owed.length > 1
      ? {
          label: t('pages.client_portal.to_pay_see'),
          onClick: () => document.getElementById('portal-children-heading')?.scrollIntoView({ behavior: 'smooth' }),
        }
      : null;

  const myDetailsPeople = [
    ...(guardian ? [{ id: guardian.personId, name: guardian.name, dateOfBirth: guardian.dateOfBirth, self: true }] : []),
    ...(children ?? []).map((child) => ({ id: child.id, name: child.name, dateOfBirth: child.date_of_birth })),
  ];

  const guardianSection = guardian ? (
    <GuardianSelfSection
      guardian={guardian}
      enrolments={getVisibleEnrolments(guardian.personId)}
      highlightedEngagementId={portalHighlight?.highlightEngagementId}
      onEnrol={() =>
        navigate('/enrol', {
          state: {
            personId: guardian.personId,
            from: CLIENT_PORTAL_PATH,
            mode: 'parent',
          },
        })
      }
    />
  ) : null;

  return (
    <div className="space-y-8">
      {showSuccessBanner && (
        <div
          className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-900"
          role="status"
        >
          <p className="font-medium">{t('pages.portal.enrolment_success_title')}</p>
          <p className="mt-1">{t('pages.portal.enrolment_success_desc')}</p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-2 h-auto px-0 text-green-800 underline"
            onClick={() => setShowSuccessBanner(false)}
          >
            {t('common.close')}
          </Button>
        </div>
      )}

      <section className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-primary mb-2">
            {t('pages.portal_dashboard')}
          </h1>
          <p className="text-gray-600">{t('pages.portal.subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <AccountMenu
            onPreferences={() => setPrefsOpen(true)}
            onDetails={tidier && tenant && myDetailsPeople.length > 0 ? () => setDetailsOpen(true) : undefined}
          />
          {!tidier && (
            <Button variant="primary" onClick={() => navigate('/enrol')}>
              {t('pages.portal.enrol_new')}
            </Button>
          )}
        </div>
      </section>

      {tidier && owed.length > 0 && (
        <StillToPayBar amountMinor={owedTotal} currency={currencyOf(owed[0].currency)} action={owedAction} />
      )}

      <ContactPreferencesEditor open={prefsOpen} onOpenChange={setPrefsOpen} />
      {tidier && tenant && (
        <MyDetailsDialog
          open={detailsOpen}
          onOpenChange={setDetailsOpen}
          tenantId={tenant.id}
          studioName={tenant.name}
          people={myDetailsPeople}
        />
      )}

      {!tidier && guardianSection}

      {guardianMissing && !guardian && (
        <GuardianSetupRequiredCard
          onCompleteProfile={() =>
            navigate('/enrol', { state: { from: CLIENT_PORTAL_PATH, mode: 'parent' } })
          }
        />
      )}

      <PortalClassCards myPersonId={guardian?.personId ?? null} />

      <PortalShop people={shopPeople} />

      <section aria-labelledby="portal-children-heading">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <h3 id="portal-children-heading" className="text-lg font-semibold text-gray-900">
            {t('pages.portal.children_heading')}
          </h3>
          <div className="flex flex-wrap items-end gap-2">
            <FilterMultiSelect
              id="portal-enrolment-status-filter"
              label={t('pages.portal.filter_by_enrolment_status')}
              options={enrolmentStatusOptions}
              selected={selectedEnrolmentStatuses}
              onChange={setSelectedEnrolmentStatuses}
              className="min-w-48"
            />
            {families && (
              <Button variant="outline" size="sm" onClick={() => setShowAddChild(true)}>
                {t('pages.portal.add_child')}
              </Button>
            )}
          </div>
        </div>

        {(children ?? []).length === 0 ? (
          <div className="rounded-lg border border-dashed border-gray-300 p-6 text-center text-sm text-gray-600">
            <p>{t('pages.portal.no_children')}</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {families && (
                <Button variant="outline" onClick={() => setShowAddChild(true)}>
                  {t('pages.portal.add_child')}
                </Button>
              )}
              <Button variant="primary" onClick={() => navigate('/enrol')}>
                {t('pages.portal.enrol_new')}
              </Button>
            </div>
          </div>
        ) : filteredChildren.length === 0 ? (
          <p className="text-sm text-gray-500">{t('pages.portal.no_enrolments_for_filter')}</p>
        ) : (
          <ul className="space-y-4">
            {filteredChildren.map((child) => {
              const enrolments = getVisibleEnrolments(child.id);
              const childHighlighted = child.id === highlightPersonId;
              return (
                <li
                  key={child.id}
                  id={`portal-child-${child.id}`}
                  className={[
                    'rounded-lg border bg-white p-4 shadow-sm',
                    childHighlighted ? 'border-green-400 ring-2 ring-green-200' : 'border-gray-200',
                  ].join(' ')}
                >
                  <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-gray-900">{child.name}</p>
                      {child.date_of_birth && (
                        <p className="text-sm text-gray-500">
                          {t('form.person.date_of_birth')}:{' '}
                          {formatPersonDateOfBirthDisplay(child.date_of_birth, t, i18n.language)}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setEditingChildId(child.id)}
                      >
                        {t('pages.portal.edit_child')}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          navigate('/enrol', { state: { personId: child.id, from: CLIENT_PORTAL_PATH } })
                        }
                      >
                        {t('pages.classes.enrol')}
                      </Button>
                    </div>
                  </div>

                  {enrolments.length === 0 ? (
                    <p className="text-sm text-gray-500">{t('pages.portal.no_enrolments')}</p>
                  ) : (
                    <ul className="mt-2" aria-label={t('pages.portal.enrolments_for', { name: child.name })}>
                      {enrolments.map((enrolment) => (
                        <EnrolmentRow
                          key={enrolment.id}
                          enrolment={enrolment}
                          highlighted={enrolment.id === portalHighlight?.highlightEngagementId}
                        />
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {tidier && (children ?? []).length > 0 && (
          <div className="mt-4">
            <Button variant="outline" onClick={() => navigate('/enrol', { state: { from: CLIENT_PORTAL_PATH, mode: 'parent' } })}>
              {t('pages.portal.enrol_someone_else')}
            </Button>
          </div>
        )}
      </section>

      {tidier && guardianSection}

      {editingChild && (
        <EditChildModal child={editingChild} onClose={() => setEditingChildId(null)} />
      )}

      {showAddChild && <AddChildModal onClose={() => setShowAddChild(false)} />}

      <UpcomingSessionsSection
        sessions={upcomingSessions}
        showPersonName={showPersonNameOnUpcoming}
      />

      <section aria-labelledby="portal-payments-heading">
        <h3 id="portal-payments-heading" className="text-lg font-semibold text-gray-900 mb-4">
          {t('pages.portal.payments_heading')}
        </h3>

        {payments.length === 0 ? (
          <p className="text-sm text-gray-500">{t('pages.portal.no_payments')}</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-gray-200">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 text-start">
                <tr>
                  <th className="px-4 py-2 font-medium text-gray-700">{t('pages.portal.payment_date')}</th>
                  <th className="px-4 py-2 font-medium text-gray-700">{t('pages.portal.payment_amount')}</th>
                  <th className="px-4 py-2 font-medium text-gray-700">{t('pages.portal.payment_status')}</th>
                  <th className="px-4 py-2 font-medium text-gray-700">{t('pages.portal.payment_invoice')}</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((payment) => (
                  <tr key={payment.id} className="border-t border-gray-100">
                    <td className="px-4 py-2 text-gray-700">
                      {payment.paid_at
                        ? formatDate(payment.paid_at, localeFor(i18n.language), { month: 'short', timeZone: STUDIO_TIME_ZONE })
                        : '—'}
                    </td>
                    <td className="px-4 py-2 font-medium text-gray-900">
                      {formatCurrency(payment.total_amount_minor, payment.currency, i18n.language)}
                    </td>
                    <td className="px-4 py-2 text-gray-700">
                      {t(`finance.payment_status.${payment.status}`, { defaultValue: payment.status })}
                    </td>
                    <td className="px-4 py-2 text-gray-600">
                      {payment.external_document_number ? (
                        payment.invoice_url ? (
                          <a
                            href={payment.invoice_url}
                            className="text-primary underline"
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {payment.external_document_number}
                          </a>
                        ) : (
                          payment.external_document_number
                        )
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {!tidier && tenant && (guardian || (children ?? []).length > 0) && (
        <section aria-labelledby="portal-consents-heading" className="space-y-3">
          <h3 id="portal-consents-heading" className="text-lg font-semibold text-gray-900">
            {t('legal.consents.portal_heading')}
          </h3>
          <p className="text-sm text-gray-600">{t('legal.consents.portal_hint')}</p>
          {guardian && (
            <PersonConsentPanel
              tenantId={tenant.id}
              personId={guardian.personId}
              personName={guardian.name}
              studioName={tenant.name}
              source="portal"
              title={guardian.name}
            />
          )}
          {(children ?? []).map((child) => (
            <PersonConsentPanel
              key={child.id}
              tenantId={tenant.id}
              personId={child.id}
              personName={child.name}
              studioName={tenant.name}
              isMinor={child.date_of_birth ? isMinor(child.date_of_birth) : true}
              source="portal"
              title={child.name}
            />
          ))}
        </section>
      )}
    </div>
  );
}
