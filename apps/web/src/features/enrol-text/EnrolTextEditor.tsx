import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { ENROL_TEXT_MAX, enrolStandardText, type EnrolText } from '@shared/index';
import { Button } from '@/components/ui/button';
import { FormTextarea } from '@/components/ui/form';

/**
 * The two boxes (English, Hebrew) for the studio's own enrol reminder words. Only the paragraph
 * after "Hello <name>," is editable: the greeting, class line, Enrol now button, link and stop
 * line stay automatic around it, so they can't be broken.
 */
export function EnrolTextEditor({
  value,
  studio,
  onChange,
  disabled,
}: {
  value: EnrolText;
  studio: string;
  onChange: (next: EnrolText) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  const standard = enrolStandardText(studio);
  const isStandard = value.en.trim() === standard.en && value.he.trim() === standard.he;
  return (
    <div className="space-y-3 rounded-md border p-3">
      <p className="text-xs text-muted-foreground">{t('enrol_text.hint')}</p>
      <div className="grid gap-4 md:grid-cols-2">
        {(['en', 'he'] as const).map((lng) => (
          <div key={lng} dir={lng === 'he' ? 'rtl' : 'ltr'} lang={lng}>
            <FormTextarea
              htmlFor={`${id}-${lng}`}
              label={t(`enrol_text.label_${lng}`)}
              value={value[lng]}
              rows={4}
              maxLength={ENROL_TEXT_MAX}
              disabled={disabled}
              onChange={(e) => onChange({ ...value, [lng]: e.target.value })}
            />
          </div>
        ))}
      </div>
      {!isStandard && (
        <Button variant="ghost" size="sm" disabled={disabled} onClick={() => onChange(standard)}>
          {t('enrol_text.use_standard')}
        </Button>
      )}
    </div>
  );
}
