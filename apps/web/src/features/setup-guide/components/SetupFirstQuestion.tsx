import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { isFirstDone, setupFirstChoices, type SetupFacts, type SetupFirstAnswer, type SetupModes } from '@shared/setupChecklist';

/**
 * "What would help you most first?" at the top of the setup guide (owner, 29 Dec 2026): one
 * optional tap, and the guide and OpalSwift's emails start there. After a tap it is one line, with
 * Change. Nothing shows once what was chosen is done, or when there is nothing to choose between.
 */
export function SetupFirstQuestion({
  first,
  modes,
  facts,
  failed,
  onAnswer,
}: {
  first: SetupFirstAnswer | null;
  modes: SetupModes;
  facts: SetupFacts;
  failed: boolean;
  onAnswer: (answer: SetupFirstAnswer) => void;
}) {
  const { t } = useTranslation();
  const [changing, setChanging] = useState(false);
  const choices = setupFirstChoices(modes, facts);
  const answer = (value: SetupFirstAnswer) => {
    setChanging(false);
    onAnswer(value);
  };
  const problem = failed && (
    <p role="alert" className="text-sm text-destructive">{t('setup_guide.first.failed')}</p>
  );

  if (first !== null && !changing) {
    if (first === 'not_now' || isFirstDone(first, facts)) return problem || null;
    return (
      <div className="space-y-1">
        <p role="status" className="rounded-md bg-primary/5 px-4 py-3 text-sm">
          {t('setup_guide.first.starting_with')} <strong>{t(`setup_guide.first.choice.${first}`)}</strong>
          {' · '}
          <button type="button" className="underline outline-offset-2 focus-visible:outline-2" onClick={() => setChanging(true)}>
            {t('setup_guide.first.change')}
          </button>
        </p>
        {problem}
      </div>
    );
  }
  // With one thing left there is nothing to choose: the guide already starts there.
  if (choices.length < 2) return problem || null;
  return (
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
      {problem}
    </section>
  );
}
