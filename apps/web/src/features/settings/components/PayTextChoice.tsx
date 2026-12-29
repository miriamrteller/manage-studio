import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { studioShouldPickPayText, payWayLines } from '@shared/payText';
import { useStudioPayWays } from '@/features/pay-direct/useStudioPayWays';
import { usePayTextChoice } from '@/features/pay-direct/usePayTextChoice';
import { friendlyError } from '@/lib/userError';

/**
 * Easy to find, step 6 (owner rule 24 Dec 2026: one record, shown wherever it belongs).
 * When a studio has written how to pay in two places (its own words and its ways to pay),
 * ask once, politely, which clients should see. Never blocks anything: "Maybe later" hides
 * it for now, and nothing changes until the studio picks. "Just the ways to pay" keeps the
 * words, so they can be brought back.
 */
export function PayTextChoice() {
  const { t } = useTranslation();
  const { ways } = useStudioPayWays();
  const { query, save } = usePayTextChoice();
  const [later, setLater] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!ways.data || !query.data) return null;

  const pick = async (choice: 'ways' | 'both' | null) => {
    setError(null);
    try {
      await save.mutateAsync(choice);
    } catch (err) {
      setError(friendlyError(err, t));
    }
  };

  if (query.data.choice === 'ways' && query.data.ownWords?.trim()) {
    return (
      <div className="rounded-lg border border-border bg-muted/40 p-4 space-y-2" data-testid="pay-text-chosen">
        <p className="text-sm text-foreground">{t('settings.pay_text.chosen_ways')}</p>
        <Button type="button" variant="outline" size="sm" disabled={save.isPending} onClick={() => void pick(null)}>
          {t('settings.pay_text.bring_back')}
        </Button>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      </div>
    );
  }

  const facts = { ownWords: query.data.ownWords, choice: query.data.choice, ways: ways.data };
  if (later || !studioShouldPickPayText(facts)) return null;

  return (
    <section className="rounded-lg border border-primary/30 bg-primary/5 p-4 space-y-3" aria-labelledby="pay-text-title" data-testid="pay-text-choice">
      <h3 id="pay-text-title" className="font-semibold text-foreground">{t('settings.pay_text.title')}</h3>
      <p className="text-sm text-muted-foreground">{t('settings.pay_text.body')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-md border border-border bg-background p-3 text-sm">
          <p className="mb-1 text-xs font-medium text-muted-foreground">{t('settings.pay_text.own_words')}</p>
          <p className="whitespace-pre-line" dir="auto">{query.data.ownWords}</p>
        </div>
        <div className="rounded-md border border-border bg-background p-3 text-sm">
          <p className="mb-1 text-xs font-medium text-muted-foreground">{t('settings.pay_text.ways')}</p>
          {payWayLines(ways.data).map((w) => (
            <p key={w.method} className="whitespace-pre-line" dir="auto">
              <span className="font-medium">{w.name ?? t(`settings.photo_shop.accepts_${w.method}`)}</span>
              {w.text ? `: ${w.text}` : ''}
            </p>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={save.isPending} onClick={() => void pick('ways')}>
          {t('settings.pay_text.just_ways')}
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={save.isPending} onClick={() => void pick('both')}>
          {t('settings.pay_text.keep_both')}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setLater(true)}>
          {t('settings.pay_text.later')}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t('settings.pay_text.can_undo')}</p>
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
    </section>
  );
}
