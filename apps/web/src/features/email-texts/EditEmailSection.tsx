import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EMAIL_TEXT_SLOTS, emailSlotMax, type EmailTextSlot } from '@shared/index';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import { FormTextarea } from '@/components/ui/form';
import type { EditableEmail } from './useEditableEmail';
import { EmailTestButton } from './EmailTestButton';
import type { Language } from '@shared/i18n/languages';
import { directionOf } from '@shared/i18n/languages';

/**
 * "Edit email text" in a send window (owner, 17 Dec 2026). Two boxes, in the language the studio
 * uses the app in: the message (after "Hello <name>,") and an optional sign-off (under the button).
 * The other language is written for the studio and shown under each box; "Change the Hebrew"
 * (or English) lets it change that too. Everything else in the email stays locked.
 * Notes about the words never block, except an emptied message, which keeps the last words.
 */
export function EditEmailSection({
  ed,
  disabled,
  note,
  hint,
}: {
  ed: EditableEmail;
  disabled?: boolean;
  /** Under the boxes: when the words are saved and where they are used. */
  note?: string;
  /** Above the boxes: what is added for them (greeting, classes, button ...). */
  hint?: string;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [changingOther, setChangingOther] = useState<Record<EmailTextSlot, boolean>>({ message: false, signoff: false });
  const [dismissed, setDismissed] = useState<Record<EmailTextSlot, boolean>>({ message: false, signoff: false });
  const [left, setLeft] = useState<Record<EmailTextSlot, boolean>>({ message: false, signoff: false });
  if (!ed.key) return null;
  const langName = (lng: Language) => t(`email_texts.lang_${lng}`);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-start gap-2">
        <Button type="button" variant="ghost" size="sm" aria-expanded={ed.editing} disabled={disabled} onClick={() => ed.setEditing(!ed.editing)}>
          {t('email_texts.edit')}
        </Button>
        <EmailTestButton ed={ed} disabled={disabled} />
      </div>
      {ed.editing && (
        <div className="space-y-4 rounded-md border p-3">
          <KeptTyping kept={ed.kept} />
          <p className="text-xs text-muted-foreground">{hint ?? t('email_texts.hint')}</p>
          {EMAIL_TEXT_SLOTS.map((slot) => {
            const notes = ed.warnings[slot];
            const showNotes = left[slot] && !dismissed[slot] && notes.length > 0;
            const otherText = ed.shown[slot][ed.other];
            return (
              <div key={slot} className="space-y-1">
                <div dir={directionOf(ed.lang)} lang={ed.lang}>
                  <FormTextarea
                    htmlFor={`${id}-${slot}`}
                    label={t(`email_texts.label_${slot}`, { lang: langName(ed.lang) })}
                    value={ed.shown[slot][ed.lang]}
                    rows={slot === 'message' ? 4 : 2}
                    maxLength={emailSlotMax(slot)}
                    disabled={disabled}
                    placeholder={slot === 'signoff' ? t('email_texts.signoff_placeholder') : undefined}
                    onChange={(e) => {
                      setDismissed((d) => ({ ...d, [slot]: false }));
                      ed.setOwn(slot, e.target.value);
                    }}
                    onBlur={() => {
                      setLeft((l) => ({ ...l, [slot]: true }));
                      void ed.refreshOther(slot);
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">
                    {t(ed.ownOther[slot] ? 'email_texts.other_yours' : 'email_texts.other_written', { lang: langName(ed.other) })}
                  </p>
                  {changingOther[slot] ? (
                    <div dir={directionOf(ed.other)} lang={ed.other}>
                      <FormTextarea
                        htmlFor={`${id}-${slot}-other`}
                        label={t(`email_texts.label_${slot}`, { lang: langName(ed.other) })}
                        value={otherText}
                        rows={slot === 'message' ? 4 : 2}
                        maxLength={emailSlotMax(slot)}
                        disabled={disabled}
                        onChange={(e) => ed.setOther(slot, e.target.value)}
                        onBlur={() => setLeft((l) => ({ ...l, [slot]: true }))}
                      />
                    </div>
                  ) : (
                    <p
                      dir={directionOf(ed.other)}
                      lang={ed.other}
                      className="whitespace-pre-line rounded border border-dashed bg-muted/40 px-3 py-2 text-sm text-muted-foreground"
                    >
                      {ed.translating[slot] ? t('email_texts.writing', { lang: langName(ed.other) }) : otherText || t('email_texts.none')}
                    </p>
                  )}
                  {!changingOther[slot] && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={disabled || ed.translating[slot]}
                      onClick={() => setChangingOther((c) => ({ ...c, [slot]: true }))}
                    >
                      {t('email_texts.change_other', { lang: langName(ed.other) })}
                    </Button>
                  )}
                  {ed.translateFailed[slot] && (
                    <p role="status" className="text-xs text-amber-800">
                      {t('email_texts.write_failed', { lang: langName(ed.other) })}
                    </p>
                  )}
                </div>
                {showNotes && (
                  <div role="status" className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
                    <ul className="list-disc ps-4">
                      {notes.map((w) => (
                        <li key={w}>{t(`email_texts.warn.${w}`)}</li>
                      ))}
                    </ul>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setDismissed((d) => ({ ...d, [slot]: true }))}>
                      {t('email_texts.ok')}
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
          {!ed.isStandard && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => {
                setChangingOther({ message: false, signoff: false });
                ed.resetToStandard();
              }}
            >
              {t('email_texts.use_standard')}
            </Button>
          )}
          <p className="text-xs text-muted-foreground">{note ?? t('email_texts.send_note')}</p>
        </div>
      )}
      {ed.saveError && (
        <p role="alert" className="text-sm text-destructive">
          {t('email_texts.save_error')}
        </p>
      )}
    </div>
  );
}
