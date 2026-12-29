import { useEffect, useId, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { studioIdea, type StudioIdea } from '@/features/ideas/ideaService';

const MAX_CHANGE_CHARS = 1000;

/**
 * /admin/ideas/:id — the plan for one of the studio's ideas (owner, 21 Dec 2026).
 * Opened from the plan email: "Yes, that's it" (?answer=yes confirms on arrival) or
 * "Suggest changes" (at most 2 rounds). Then OpalSwift decides; the studio hears either way.
 */
export default function StudioIdeaPage() {
  const { t } = useTranslation();
  const ids = useId();
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const [idea, setIdea] = useState<StudioIdea | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'busy' | 'not_found'>('loading');
  const [failed, setFailed] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [text, setText] = useState('');
  const started = useRef(false);
  const kept = useKeptTyping({ key: `studio-idea:${id}`, values: { text }, restore: (v) => setText(v.text) });

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const yes = params.get('answer') === 'yes';
    studioIdea(id, { action: 'get' })
      .then(async (found) => {
        if (yes && found.stage === 'with_studio') {
          setParams({}, { replace: true });
          return studioIdea(id, { action: 'accept' });
        }
        return found;
      })
      .then((found) => {
        setIdea(found);
        setState('ready');
      })
      .catch(() => setState('not_found'));
  }, [id, params, setParams]);

  const act = async (action: { action: 'accept' } | { action: 'suggest'; text: string }) => {
    setState('busy');
    setFailed(false);
    try {
      setIdea(await studioIdea(id, action));
      kept.done();
      setSuggesting(false);
      setText('');
    } catch {
      setFailed(true);
    }
    setState('ready');
  };

  if (state === 'loading') return <p role="status">{t('common.loading')}</p>;
  if (state === 'not_found' || !idea) {
    return (
      <p role="alert" className="text-muted-foreground">
        {t('studio_idea.not_found')}
      </p>
    );
  }

  const open = idea.stage === 'with_studio';
  const plan = idea.plan;
  return (
    <article className="max-w-2xl space-y-6">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold">{t('studio_idea.title')}</h1>
        <p className="text-lg" role="status">
          {t(`studio_idea.stages.${idea.stage}`)}
        </p>
      </header>

      <section className="card space-y-1 p-4" aria-labelledby={`${ids}-words`}>
        <h2 id={`${ids}-words`} className="text-sm font-semibold text-muted-foreground">
          {t('studio_idea.your_words')}
        </h2>
        <p className="whitespace-pre-wrap break-words" dir="auto">
          {idea.message}
        </p>
      </section>

      {plan && (
        <section className="card space-y-3 p-4" aria-labelledby={`${ids}-plan`}>
          <h2 id={`${ids}-plan`} className="text-lg font-semibold">
            {t('studio_idea.plan')}
          </h2>
          <dl className="space-y-2">
            {(['what', 'where', 'todo'] as const).map((k) => (
              <div key={k}>
                <dt className="text-sm font-medium text-muted-foreground">{t(`studio_idea.${k}`)}</dt>
                <dd dir="auto">{plan[k]}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {open && (
        <section className="space-y-3">
          {!suggesting && (
            <div className="flex flex-wrap gap-3">
              <Button type="button" disabled={state === 'busy'} onClick={() => act({ action: 'accept' })}>
                {t('studio_idea.yes')}
              </Button>
              {idea.rounds < idea.maxRounds && (
                <Button type="button" variant="outline" disabled={state === 'busy'} onClick={() => setSuggesting(true)}>
                  {t('studio_idea.suggest')}
                </Button>
              )}
            </div>
          )}
          {suggesting && (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (text.trim()) void act({ action: 'suggest', text: text.trim() });
              }}
            >
              <KeptTyping kept={kept} />
              <Label htmlFor={`${ids}-changes`} required>
                {t('studio_idea.changes_label')}{' '}
                <span className="text-sm font-normal text-muted-foreground">
                  ·{' '}
                  {t('studio_idea.round', {
                    round: idea.rounds + 1,
                    max: idea.maxRounds,
                  })}
                </span>
              </Label>
              <Textarea
                id={`${ids}-changes`}
                value={text}
                maxLength={MAX_CHANGE_CHARS}
                rows={4}
                placeholder={t('studio_idea.changes_placeholder')}
                onChange={(e) => setText(e.target.value)}
                dir="auto"
              />
              <div className="flex flex-wrap gap-3">
                <Button type="submit" disabled={state === 'busy' || !text.trim()}>
                  {t('studio_idea.send')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={state === 'busy'}
                  onClick={() => setSuggesting(false)}
                >
                  {t('common.cancel')}
                </Button>
              </div>
            </form>
          )}
          <p className="text-sm text-muted-foreground">{t('studio_idea.next')}</p>
        </section>
      )}

      <p role="alert" className="text-sm text-red-700">
        {failed ? t('studio_idea.failed') : ''}
      </p>
    </article>
  );
}
