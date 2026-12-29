import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { EXISTING_STUDIO_PROFILE, wordIdFor, type StudioProfile, type WordChoices } from '@shared/index';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { supabase } from '@/lib/supabase';
import { useTenantLegalProfile } from '@/legal/useLegalDocument';
import { profileOf, workModesOf, type WorkModes } from '../lib/workModes';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { useSavedUndo } from '@/components/ui/saved-undo';
import { useSaveBusinessProfile, type BusinessProfileChange } from '../lib/useSaveBusinessProfile';
import { HEALTH_FUND_KEY, fetchSportsFitness } from '@/features/health-fund/service';
import { StudioWordField } from './StudioWordField';
import { BusinessFieldSetting } from './BusinessFieldSetting';

/** Active enrolments, so switching classes off can say they keep running. Never blocks. */
async function countActiveEnrolments(): Promise<number> {
  const { count, error } = await supabase
    .from('engagements')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'active');
  if (error) return 0;
  return count ?? 0;
}

/**
 * Settings: "Your business". How clients pay and which areas the studio uses. These only decide
 * what is shown and what is on by default: switching an area off hides it, never deletes data,
 * never stops billing, and is never refused.
 */
export function BusinessSettings() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const id = useId();
  // A tenant payload without a profile (an older cached one) reads as an existing studio.
  const saved = tenant ? (tenant.profile ?? EXISTING_STUDIO_PROFILE) : undefined;
  const [draft, setDraft] = useState<StudioProfile | null>(saved ?? null);
  const [notice, setNotice] = useState<number | null>(null);
  // "Clients sign a health declaration": the studio's setting, or its field's default until it sets one.
  const { data: legal } = useTenantLegalProfile();
  const savedHealth = legal?.healthDeclarations;
  const [health, setHealth] = useState<boolean | undefined>(savedHealth);
  // "Sports or fitness classes" (owner, 22 Dec 2026): shows Health fund apps under Classes.
  const sportsReleased = useIsReleased()('health_fund_apps');
  const sportsQuery = useQuery({
    queryKey: [...HEALTH_FUND_KEY, 'sports', tenant?.id],
    enabled: Boolean(tenant?.id) && sportsReleased,
    queryFn: () => fetchSportsFitness(tenant!.id),
  });
  const savedSports = sportsQuery.data;
  const [sports, setSports] = useState<boolean | undefined>(savedSports);
  // The studio's words, as last chosen here: both are saved together, so a second choice made
  // while the first is still saving must carry the first.
  const savedWords = JSON.stringify(tenant?.word_choices ?? {});
  const [words, setWords] = useState<WordChoices>(tenant?.word_choices ?? {});

  useEffect(() => {
    if (saved) setDraft(saved);
  }, [saved]);
  useEffect(() => {
    if (savedHealth !== undefined) setHealth(savedHealth);
  }, [savedHealth]);
  useEffect(() => {
    if (savedSports !== undefined) setSports(savedSports);
  }, [savedSports]);

  const save = useSaveBusinessProfile();
  const saving = useRef(false);
  useEffect(() => {
    saving.current = save.isPending;
  }, [save.isPending]);
  useEffect(() => {
    if (!saving.current) setWords(JSON.parse(savedWords) as WordChoices);
  }, [savedWords]);
  const savedUndo = useSavedUndo();

  /**
   * Every tick saves the moment it is tapped (owner, 27 Dec 2026: a studio switched Classes off
   * and it never saved, because the Save button below was missed). Undo puts the old value back.
   */
  const apply = (change: BusinessProfileChange, before: BusinessProfileChange) => {
    if (change.profile) setDraft(change.profile);
    if (change.healthDeclaration !== undefined) setHealth(change.healthDeclaration);
    if (change.sportsFitness !== undefined) setSports(change.sportsFitness);
    if (change.words) setWords(change.words);
    save.mutate(change, {
      onSuccess: async () => {
        savedUndo.show(() => {
          if (before.profile) setDraft(before.profile);
          if (before.healthDeclaration !== undefined) setHealth(before.healthDeclaration);
          if (before.sportsFitness !== undefined) setSports(before.sportsFitness);
          if (before.words) setWords(before.words);
          return save.mutateAsync(before);
        });
        // Informational only: running enrolments keep running when classes are hidden.
        const switchedClassesOff = Boolean(before.profile?.teachesClasses) && change.profile?.teachesClasses === false;
        setNotice(switchedClassesOff ? await countActiveEnrolments() : null);
      },
      onError: () => {
        // Show what is really saved again.
        if (before.profile) setDraft(before.profile);
        if (before.healthDeclaration !== undefined) setHealth(before.healthDeclaration);
        if (before.sportsFitness !== undefined) setSports(before.sportsFitness);
        if (before.words) setWords(before.words);
      },
    });
  };

  if (!tenant || !draft) return null;

  const modes = workModesOf(draft);
  const setMode = (patch: Partial<WorkModes>) =>
    apply({ profile: profileOf({ ...modes, ...patch }) }, { profile: draft });

  return (
    <section className="space-y-4" aria-labelledby={`${id}-title`}>
      <header className="space-y-1">
        <h2 id={`${id}-title`} className="text-lg font-semibold text-foreground">{t('settings.business.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('settings.business.intro')}</p>
      </header>

      <BusinessFieldSetting />

      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">{t('settings.business.work_legend')}</legend>
        <p className="text-xs text-muted-foreground">{t('settings.business.work_hint')}</p>
        {(['classes', 'projects', 'appointments'] as const).map((mode) => (
          <div key={mode} className="text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={modes[mode]}
                onChange={(e) => setMode({ [mode]: e.target.checked })}
                aria-describedby={`${id}-${mode}-hint`}
              />
              <span className="font-medium">{t(`settings.business.work_${mode}_label`)}</span>
            </label>
            <p id={`${id}-${mode}-hint`} className="ms-6 text-xs text-muted-foreground">
              {t(`settings.business.work_${mode}_hint`)}
            </p>
            {mode !== 'classes' && modes[mode] && (
              <StudioWordField
                kind={mode === 'projects' ? 'project' : 'appointment'}
                value={words[mode === 'projects' ? 'project' : 'appointment']}
                skin={tenant.skin}
                taken={modes[mode === 'projects' ? 'appointments' : 'projects'] ? wordIdFor(words, mode === 'projects' ? 'appointment' : 'project', tenant.skin) : null}
                saveOwn
                onChange={(choice) =>
                  apply({ words: { ...words, [mode === 'projects' ? 'project' : 'appointment']: choice } }, { words })
                }
              />
            )}
            {mode === 'classes' && modes.classes && (
              <div className="ms-6 mt-2">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={modes.families}
                    onChange={(e) => setMode({ families: e.target.checked })}
                    aria-describedby={`${id}-families-hint`}
                  />
                  <span>{t('settings.business.families_label')}</span>
                </label>
                <p id={`${id}-families-hint`} className="ms-6 text-xs text-muted-foreground">
                  {t('settings.business.families_hint')}
                </p>
                {sports !== undefined && (
                  <>
                    <label className="mt-2 flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={sports}
                        onChange={(e) => apply({ sportsFitness: e.target.checked }, { sportsFitness: sports })}
                        aria-describedby={`${id}-sports-hint`}
                      />
                      <span>{t('settings.business.sports_label')}</span>
                    </label>
                    <p id={`${id}-sports-hint`} className="ms-6 text-xs text-muted-foreground">
                      {t('settings.business.sports_hint')}
                    </p>
                  </>
                )}
              </div>
            )}
          </div>
        ))}
      </fieldset>

      {health !== undefined && (
        <details className="rounded-md border border-border p-3 text-sm">
          <summary className="cursor-pointer font-medium">{t('studio_setup.filled_for_you')}</summary>
          <div className="mt-2">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={health}
                onChange={(e) => apply({ healthDeclaration: e.target.checked }, { healthDeclaration: health })}
                aria-describedby={`${id}-health-hint`}
              />
              <span>{t('settings.business.health_label')}</span>
            </label>
            <p id={`${id}-health-hint`} className="ms-6 text-xs text-muted-foreground">
              {t('settings.business.health_hint')}
            </p>
          </div>
        </details>
      )}

      {notice !== null && notice > 0 && (
        <div role="status" className="flex items-start justify-between gap-3 rounded border border-gray-200 p-3 text-sm">
          <p>{t('settings.business.classes_off_notice', { count: notice })}</p>
          <Button type="button" variant="ghost" size="sm" onClick={() => setNotice(null)}>
            {t('settings.business.dismiss')}
          </Button>
        </div>
      )}

      {savedUndo.node}
      {save.isError && <p role="alert" className="text-sm text-destructive">{t('settings.business.error')}</p>}
    </section>
  );
}
