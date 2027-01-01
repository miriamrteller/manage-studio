import { useEffect, useRef, useState, type ClipboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FormInput } from '@/components/ui/form';
import { cleanEmailHtml, emptyEmailHtml } from '@/features/platform/lib/cleanEmailHtml';
import { saveSavedEmail, type SavedEmail } from '@/features/platform/services/savedEmailService';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { queryKeys } from '@/lib/queryKeys';
import { directionOf, languageOf, SUPPORTED_LANGUAGES, type Language } from '@shared/i18n/languages';
import { LanguageButtons } from './LanguageButtons';

/** Add a saved email, or change one: a language at a time. */
export function SavedEmailEditor({ saved, onClose }: { saved: SavedEmail | null; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [lang, setLang] = useState<Language>(() => {
    const mine = languageOf(i18n.language, 'en');
    return saved && !saved.words[mine] ? (Object.keys(saved.words)[0] as Language) : mine;
  });
  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{saved ? t('platform_emails.saved.edit_title', { name: saved.name }) : t('platform_emails.saved.add')}</DialogTitle>
        </DialogHeader>
        <LanguageButtons codes={SUPPORTED_LANGUAGES} value={lang} onChange={setLang} />
        <Words key={lang} saved={saved} lang={lang} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}

function Words({ saved, lang, onClose }: { saved: SavedEmail | null; lang: Language; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [name, setName] = useState(saved?.name ?? '');
  const [subject, setSubject] = useState(saved?.words[lang]?.subject ?? '');
  const [html, setHtml] = useState(saved?.words[lang]?.html ?? '');
  const [empty, setEmpty] = useState(false);
  const kept = useKeptTyping({
    key: `saved-email:${saved?.id ?? 'new'}:${lang}`,
    values: { name, subject, html },
    restore: (v) => {
      setName(v.name);
      setSubject(v.subject);
      setHtml(v.html);
    },
  });
  const save = useMutation({
    mutationFn: () => saveSavedEmail(saved?.id ?? null, { name, lang, subject, html: cleanEmailHtml(html) }),
    onSuccess: async (result) => {
      if (result !== 'saved') return;
      kept.done();
      await qc.invalidateQueries({ queryKey: queryKeys.platformSavedEmails() });
      onClose();
    },
  });
  const problem = empty ? 'bad_words' : save.isError || save.data === 'failed' ? 'save_failed' : save.data && save.data !== 'saved' ? save.data : null;
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        const missing = !name.trim() || !subject.trim() || emptyEmailHtml(html);
        setEmpty(missing);
        if (!missing && !save.isPending) save.mutate();
      }}
    >
      <KeptTyping kept={kept} />
      <FormInput name="saved-email-name" label={t('platform_emails.saved.name_label')} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      <FormInput
        name="saved-email-subject"
        dir="auto"
        label={t('platform_emails.saved.subject_label')}
        helperText={t('platform_emails.saved.subject_hint')}
        value={subject}
        maxLength={200}
        onChange={(e) => setSubject(e.target.value)}
      />
      <div className="space-y-2">
        <p id="saved-email-body" className="text-sm font-medium">{t('platform_emails.saved.body_label')}</p>
        <p id="saved-email-body-hint" className="text-sm text-muted-foreground">{t('platform_emails.saved.body_hint')}</p>
        <LayoutBox html={html} onChange={setHtml} lang={lang} />
      </div>
      {problem && <p role="alert" className="text-sm text-destructive">{t(`platform_emails.saved.${problem}`)}</p>}
      <Button type="submit" isLoading={save.isPending} disabled={save.isPending}>{t('common.save')}</Button>
    </form>
  );
}

/** A box that keeps the layout of what is pasted into it. What goes in is cleaned first. */
function LayoutBox({ html, onChange, lang }: { html: string; onChange: (html: string) => void; lang: Language }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Only what didn't come from typing in the box itself: writing that back would move the cursor.
    if (box.current && box.current.innerHTML !== html) box.current.innerHTML = cleanEmailHtml(html);
  }, [html]);
  const paste = (event: ClipboardEvent<HTMLDivElement>) => {
    const pasted = event.clipboardData.getData('text/html');
    if (!pasted || !box.current) return;
    event.preventDefault();
    const clean = cleanEmailHtml(pasted);
    const selection = window.getSelection();
    if (emptyEmailHtml(box.current.innerHTML) || !selection?.rangeCount || !box.current.contains(selection.anchorNode)) {
      box.current.innerHTML = emptyEmailHtml(box.current.innerHTML) ? clean : box.current.innerHTML + clean;
    } else {
      const range = selection.getRangeAt(0);
      range.deleteContents();
      range.insertNode(range.createContextualFragment(clean));
      range.collapse(false);
    }
    onChange(box.current.innerHTML);
  };
  return (
    <div
      ref={box}
      role="textbox"
      aria-multiline="true"
      aria-labelledby="saved-email-body"
      aria-describedby="saved-email-body-hint"
      contentEditable
      suppressContentEditableWarning
      dir={directionOf(lang)}
      lang={lang}
      className="max-h-[45vh] min-h-40 overflow-auto rounded border border-border bg-white p-3 text-black"
      onPaste={paste}
      onInput={(event) => onChange(event.currentTarget.innerHTML)}
    />
  );
}
