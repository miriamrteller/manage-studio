import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { sendFeedback } from '@/lib/monitoring/sendFeedback';
import type { Release } from './releases';
import { monthName } from './availability';
import { languageOf } from '@shared/i18n/languages';

export interface WhatsNewDialogProps {
  open: boolean;
  onClose: () => void;
  /** Months to show, newest first: [YYYY-MM, items]. The popup passes one month. */
  months: [string, Release[]][];
  /** The popup's own title ("What's new in January") or the menu's ("What's new"). */
  mode: 'popup' | 'history';
  tenantId: string;
  onShowMe: (guideId: string) => void;
}

/**
 * "What's new": short notes for each new feature, an optional "Show me" tour, and an optional
 * feedback box that goes to Platform > Feedback. Never blocks anything: Close always works.
 */
export function WhatsNewDialog({ open, onClose, months, mode, tenantId, onShowMe }: WhatsNewDialogProps) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [feedback, setFeedback] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const language = languageOf(i18n.language);
  const kept = useKeptTyping({ key: 'whats-new-feedback', values: { feedback }, restore: (v) => setFeedback(v.feedback) });

  const title =
    mode === 'popup' && months[0]
      ? t('whats_new.title_month', { month: monthName(months[0][0], language) })
      : t('whats_new.title');

  const send = async () => {
    const text = feedback.trim();
    if (!text) return;
    setStatus('sending');
    const ok = await sendFeedback({ kind: 'idea', message: `What's new: ${text}`, tenantId });
    setStatus(ok ? 'sent' : 'failed');
    if (ok) {
      kept.done();
      setFeedback('');
    }
  };

  const showMe = (guideId: string) => {
    onClose();
    onShowMe(guideId);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        {months.length === 0 && <p className="text-sm text-muted-foreground">{t('whats_new.empty')}</p>}

        {months.map(([month, items]) => (
          <section key={month} className="mb-4" aria-label={monthName(month, language)}>
            {mode === 'history' && <h3 className="mb-2 font-semibold">{monthName(month, language)}</h3>}
            <ul className="divide-y divide-gray-200">
              {items.map((item) => (
                <li key={item.id} className="py-3">
                  {item.needsAction && (
                    <p
                      role="note"
                      className="mb-2 rounded border-s-4 border-amber-500 bg-amber-50 px-3 py-2 text-sm"
                    >
                      <strong>{t('whats_new.needs_you')}</strong>{' '}
                      {t(`whats_new.items.${item.id}.action`)}
                    </p>
                  )}
                  <p className="font-medium">{t(`whats_new.items.${item.id}.title`)}</p>
                  <p className="text-sm text-muted-foreground">{t(`whats_new.items.${item.id}.body`)}</p>
                  {item.tour && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="mt-2"
                      onClick={() => showMe(item.tour!)}
                    >
                      {t('whats_new.show_me')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}

        <div className="mt-2 space-y-2">
          <KeptTyping kept={kept} />
          <label htmlFor={`${id}-feedback`} className="block text-sm font-medium">
            {t('whats_new.feedback_label')}
          </label>
          <textarea
            id={`${id}-feedback`}
            className="w-full rounded-md border border-gray-300 p-2 text-sm"
            rows={2}
            maxLength={2000}
            value={feedback}
            placeholder={t('whats_new.feedback_placeholder')}
            onChange={(e) => {
              setFeedback(e.target.value);
              if (status !== 'sending') setStatus('idle');
            }}
          />
          <p role="status" className="min-h-5 text-sm text-muted-foreground">
            {status === 'sent' && t('whats_new.feedback_sent')}
            {status === 'failed' && t('whats_new.feedback_failed')}
          </p>
        </div>

        <div className="mt-2 flex justify-end gap-2">
          {feedback.trim() && (
            <Button type="button" variant="outline" disabled={status === 'sending'} onClick={() => void send()}>
              {t('whats_new.feedback_send')}
            </Button>
          )}
          <Button type="button" onClick={onClose}>
            {t('common.close', 'Close')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
