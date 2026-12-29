import { useTranslation } from 'react-i18next';
import { WhatsAppButton } from '@/components/ui/whatsapp-button';

/**
 * The client's phone and email right under their name (owner, 29 Dec 2026), each one press to call
 * or write. For a child it is the parent's, with the parent's name. "All details" opens the rest.
 */
export function ClientContactLine({
  contactName,
  phone,
  email,
  detailsOpen,
  detailsId,
  onToggleDetails,
}: {
  /** The parent's name, when the person's contact is someone else. */
  contactName: string | null;
  phone: string | null;
  email: string | null;
  detailsOpen: boolean;
  detailsId: string;
  onToggleDetails: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm" data-testid="client-contact">
      {contactName && (
        <span className="text-gray-600">
          {t('pages.students.contact_section_guardian')}: <bdi>{contactName}</bdi>
        </span>
      )}
      {phone && (
        <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className="font-medium text-primary underline underline-offset-2">
          <bdi dir="ltr">{phone}</bdi>
        </a>
      )}
      {phone && (
        <WhatsAppButton phoneNumber={phone} name={contactName || undefined} variant="outline" className="font-medium text-primary underline underline-offset-2" />
      )}
      {email && (
        <a href={`mailto:${email}`} className="break-all font-medium text-primary underline underline-offset-2">
          <bdi dir="ltr">{email}</bdi>
        </a>
      )}
      {!phone && !email && <span className="text-gray-500">{t('pages.students.no_contact')}</span>}
      <button
        type="button"
        className="text-gray-600 underline underline-offset-2"
        aria-expanded={detailsOpen}
        aria-controls={detailsId}
        onClick={onToggleDetails}
      >
        {t(detailsOpen ? 'pages.people.hide_details' : 'pages.people.all_details')}
      </button>
    </div>
  );
}
