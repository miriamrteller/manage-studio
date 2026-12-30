import { useEntityLabels } from '@/hooks/useEntityLabels';
import { useState } from 'react';
import { memberRoleLabel, personStatusLabel } from '@/lib/recordLabels';
import { ClientMoneyButtons } from '@/features/client-actions/ClientMoneyButtons';
import { ContactButtons } from '@/features/client-actions/ContactButtons';
import { personPagePath } from '@/features/people/lib/personPagePath';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { EmailClientsDialog } from '@/features/client-actions/EmailClientsDialog';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import { useFamilyDetail } from '../hooks/useFamilyDetail';
import { FamilyService } from '../service';
import { refreshFamilyCaches } from '../lib/invalidateFamilyCaches';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useTenant } from '@/hooks/useTenant';
import { useQueryClient } from '@tanstack/react-query';
import { friendlyError } from '@/lib/userError';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { BillingAccountDetail } from '@/features/billing/components/BillingAccountDetail';
import { useFamilyBillingAccountIds } from '@/features/billing/hooks';

interface FamilyDetailProps {
  id: string;
}

/**
 * FamilyDetail: Shows family contact info (editable) and linked people + members.
 * Matches SPEC module 2: "Detail with members, link adult student accounts".
 * No creation or deletion — families are read-only from this view.
 */
export function FamilyDetail({ id }: FamilyDetailProps) {
  const { t } = useTranslation();
  const { labels } = useEntityLabels();
  const navigate = useNavigate();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const [isEditing, setIsEditing] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const { family, people, members, isLoading, error } = useFamilyDetail(id);
  // One Families list (audit C2): who pays, and their invoice details, live on the family's page.
  const showPayers = useIsReleased()('one_families_list');
  const { data: billingAccountIds = [] } = useFamilyBillingAccountIds(id, showPayers);

  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const kept = useKeptTyping({
    key: isEditing ? `family-contact:${id}` : null,
    values: { contactName, contactEmail, contactPhone },
    restore: (v) => {
      setContactName(v.contactName);
      setContactEmail(v.contactEmail);
      setContactPhone(v.contactPhone);
    },
  });

  const startEditing = () => {
    setContactName(family?.contact_person_name ?? '');
    setContactEmail(family?.contact_email ?? '');
    setContactPhone(family?.contact_phone ?? '');
    setIsEditing(true);
    setSaveError(null);
  };

  const handleSave = async () => {
    if (!tenant || !family) return;
    try {
      const { family: updatedFamily, members: updatedMembers } =
        await FamilyService.updateContactWithGuardians(tenant, id, {
          contact_person_name: contactName || undefined,
          contact_email: contactEmail || undefined,
          contact_phone: contactPhone || undefined,
        });
      kept.done();
      await refreshFamilyCaches(queryClient, tenant.id, updatedFamily, updatedMembers);
      setIsEditing(false);
    } catch (err) {
      setSaveError(friendlyError(err, t));
    }
  };

  if (isLoading) {
    return <div className="p-6 text-center">{t('common.loading')}</div>;
  }

  if (error || !family) {
    return (
      <div className="p-6">
        <p className="text-red-600">{t('errors.not_found')}</p>
        <Button variant="outline" className="mt-4" onClick={() => navigate('/admin/people/families')}>
          {t('common.back')}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6 max-w-3xl mx-auto">
      {/* Back */}
      <Button variant="ghost" size="sm" onClick={() => navigate('/admin/people/families')}>
        ← {t('common.back')}
      </Button>

      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold" data-tab-name={labels.account.singular}>
            {family.name ?? <span className="italic text-gray-500">{t('pages.families.unnamed')}</span>}
          </h1>
          <p className="text-sm text-gray-500">{t('pages.families.detail_subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {/* Email the family from the family itself (owner, 2 Dec 2026). */}
          <Button variant="outline" disabled={people.length === 0} onClick={() => setEmailOpen(true)}>
            {t('pages.families.email_family')}
          </Button>
          {!isEditing && (
            <Button variant="secondary" onClick={startEditing}>
              {t('common.edit')}
            </Button>
          )}
        </div>
      </div>

      {emailOpen && (
        <EmailClientsDialog
          target={{ kind: 'people', personIds: people.map((person) => person.id) }}
          onClose={() => setEmailOpen(false)}
        />
      )}

      {/* Contact info */}
      <section className="card p-4 space-y-4">
        <h2 className="font-semibold text-gray-700">{t('pages.families.contact_section')}</h2>
        {isEditing ? (
          <div className="space-y-3">
            <KeptTyping kept={kept} />
            <div>
              <label className="block text-sm font-medium mb-1">{t('form.family.contact_person_name')}</label>
              <input
                type="text"
                className="form-input w-full"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">{t('form.family.contact_email')}</label>
              <input
                type="email"
                className="form-input w-full"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">{t('form.family.contact_phone')}</label>
              <input
                type="tel"
                className="form-input w-full"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
              />
            </div>
            {saveError && <p className="text-sm text-red-600">{saveError}</p>}
            <div className="flex gap-2">
              <Button variant="primary" onClick={handleSave}>{t('common.save')}</Button>
              <Button variant="outline" onClick={() => setIsEditing(false)}>{t('common.cancel')}</Button>
            </div>
          </div>
        ) : (
          <div className="space-y-2 text-sm">
            <dl className="space-y-2">
            <div className="flex gap-2">
              <dt className="font-medium text-gray-600 w-40">{t('form.family.contact_person_name')}</dt>
              <dd>{family.contact_person_name ?? '—'}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="font-medium text-gray-600 w-40">{t('form.family.contact_email')}</dt>
              <dd>{family.contact_email ?? '—'}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="font-medium text-gray-600 w-40">{t('form.family.contact_phone')}</dt>
              <dd>{family.contact_phone ?? '—'}</dd>
            </div>
            </dl>
            <ContactButtons
              name={family.contact_person_name ?? family.name ?? ''}
              phone={family.contact_phone}
              email={family.contact_email}
              personIds={people.map((person) => person.id)}
            />
          </div>
        )}
      </section>

      {/* Linked students */}
      <section className="card p-4 space-y-3">
        <h2 className="font-semibold text-gray-700">{t('pages.families.students_section')}</h2>
        {people.length === 0 ? (
          <p className="text-sm text-gray-500">{t('pages.families.no_students')}</p>
        ) : (
          <ul className="divide-y text-sm">
            {people.map((p) => (
              <li key={p.id} className="py-2 flex flex-wrap justify-between items-center gap-2">
                <span className="flex flex-wrap items-center gap-2">
                  <Link to={personPagePath(p.id)} className="font-medium underline underline-offset-2">{p.name}</Link>
                  <span className="text-xs text-gray-500">{personStatusLabel(t, p.status)}</span>
                </span>
                <span className="flex flex-wrap gap-2">
                  <ClientMoneyButtons person={{ id: p.id, name: p.name }} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Guardian / members */}
      <section className="card p-4 space-y-3">
        <h2 className="font-semibold text-gray-700">{t('pages.families.members_section')}</h2>
        {members.length === 0 ? (
          <p className="text-sm text-gray-500">{t('pages.families.no_members')}</p>
        ) : (
          <ul className="divide-y text-sm">
            {members.map((m) => (
              <li key={m.id} className="py-2">
                <div className="flex justify-between">
                  <span className="font-medium">{m.name}</span>
                  <span className="text-xs text-gray-500">{memberRoleLabel(t, m.role)}</span>
                </div>
                {m.email && <div className="text-gray-500">{m.email}</div>}
                {m.phone && <div className="text-gray-500">{m.phone}</div>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {showPayers && billingAccountIds.length > 0 && (
        <section className="card space-y-3" aria-labelledby="family-payers-heading">
          <h2 id="family-payers-heading" className="px-4 pt-4 font-semibold text-gray-700">
            {t('pages.families.payment_section')}
          </h2>
          {billingAccountIds.map((billingId) => (
            <BillingAccountDetail key={billingId} id={billingId} />
          ))}
        </section>
      )}

      {/* Data retention note */}
      <p className="text-xs text-gray-500">{t('pages.families.data_retention_note')}</p>
    </div>
  );
}
