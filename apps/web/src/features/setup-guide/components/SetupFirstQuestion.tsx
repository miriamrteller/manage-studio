import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { setupFirstChoices, type SetupFacts, type SetupFirstAnswer, type SetupModes } from '@shared/setupChecklist';

/**
 * "What would help you most first?" at the top of the setup guide (owner, 29 Dec 2026): one
 * optional tap, and the guide and OpalSwift's emails start there. After a tap it is one line, with
 * Change. Nothing shows once what was chosen is done, or when there is nothing to choose between.
 */
export function SetupFirstQuestion({
  first,
  modes,
  facts,
  onAnswer,
}: {
  first: SetupFirstAnswer | null;
  modes: SetupModes;
  facts: SetupFacts;
  onAnswer: (answer: SetupFirstAnswer) => void;
}) {
  const { t } = useTranslation();
  const [changing, setChanging] = useState(false);
  // The button that was pressed goes away, so the keyboard stays here and not at the top of the page.
  const place = useRef<HTMLDivElement>(null);
  const move = (next: () => void) => {
    next();
    place.current?.focus({ preventScroll: true });
  };
  const choices = setupFirstChoices(modes, facts);
  const canChoose = choices.length >= 2;
  const answer = (value: SetupFirstAnswer) =>
    move(() => {
      setChanging(false);
      onAnswer(value);
    });
  const asks = canChoose && (first === null || changing);
  const chosen = !asks && first !== null && first !== 'not_now' && choices.includes(first) ? first : null;

  return (
    <div ref={place} tabIndex={-1} className={asks || chosen ? 'outline-none' : 'sr-only'}>
      {/* Always here, so a screen reader hears the change. */}
      <div role="status" className={chosen ? 'rounded-md bg-primary/5 px-4 py-3 text-sm' : 'sr-only'}>
        {chosen && (
          <p>
            {t('setup_guide.first.starting_with')} <strong>{t(`setup_guide.first.choice.${chosen}`)}</strong>
            {canChoose && (
              <>
                {' · '}
                <button type="button" className="underline outline-offset-2 focus-visible:outline-2" onClick={() => move(() => setChanging(true))}>
                  {t('setup_guide.first.change')}
                </button>
              </>
            )}
          </p>
        )}
      </div>
      {asks && (
        <section aria-labelledby="setup-first-title" className="space-y-3 rounded-md border border-primary/30 bg-primary/5 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <h3 id="setup-first-title" className="font-semibold">{t('setup_guide.first.title')}</h3>
              <p className="text-sm text-muted-foreground">{t('setup_guide.first.hint')}</p>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={() => answer('not_now')}>
              {t('setup_guide.first.not_now')}
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            {choices.map((choice) => (
              <Button key={choice} type="button" variant="outline" size="sm" aria-pressed={first === choice} onClick={() => answer(choice)}>
                {t(`setup_guide.first.choice.${choice}`)}
              </Button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
