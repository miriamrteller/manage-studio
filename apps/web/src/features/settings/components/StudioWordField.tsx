import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  WORD_IDS,
  WORDS,
  defaultWord,
  resolveStudioWords,
  withStudioWords,
  type Word,
  type WordChoice,
  type WordId,
  type WorkKind,
} from '@shared/index';
import { SUPPORTED_LANGUAGES, directionOf, languageInfo, languageOf, type Language } from '@shared/i18n/languages';
import { WORD_GRAMMAR, type Gender, type WordForms } from '@shared/i18n/studio-word-grammar';
import { copy } from '@shared/i18n/copy';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';

const OWN = 'own';
const GENDERS: readonly Gender[] = ['m', 'f'];
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const emptyWord = () =>
  Object.fromEntries(SUPPORTED_LANGUAGES.map((l) => [l, WORD_GRAMMAR[l].guess('')])) as Word;
const complete = (word: Word) => SUPPORTED_LANGUAGES.every((l) => word[l].one.trim() && word[l].many.trim());

/**
 * "What do you call them?": the studio's word for one way of working, from the one list
 * (packages/shared/src/i18n/studio-word-grammar.ts) or typed. Used by the set-up and by
 * Settings > How you work, so the two always offer the same words.
 */
export function StudioWordField({
  kind,
  value,
  skin,
  taken,
  onChange,
  saveOwn = false,
}: {
  kind: WorkKind;
  value: WordChoice | undefined;
  skin: string | null | undefined;
  /** The word the other way of working uses: left out, so two menu lines never share a name. */
  taken?: WordId | null;
  onChange: (choice: WordChoice) => void;
  /** Each change is saved at once (Settings): a typed word waits for its own Save button. */
  saveOwn?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const language = languageOf(i18n.language);
  const savedOwn = value && 'own' in value ? value.own : null;
  const [typing, setTyping] = useState(savedOwn !== null);
  const [own, setOwn] = useState<Word>(savedOwn ?? emptyWord);
  // Undo, or a save that failed, gives back another choice: show that one.
  const given = JSON.stringify(value ?? null);
  const [shownFor, setShownFor] = useState(given);
  if (given !== shownFor) {
    setShownFor(given);
    setTyping(savedOwn !== null);
    if (savedOwn) setOwn(savedOwn);
  }
  const chosen = typing ? OWN : value && 'word' in value ? value.word : defaultWord(kind, skin);
  const saved = JSON.stringify(savedOwn) === JSON.stringify(own);

  const change = (l: Language, forms: WordForms) => {
    const next = { ...own, [l]: forms };
    setOwn(next);
    if (complete(next) && !saveOwn) onChange({ own: next });
  };

  /** What the menus, buttons and client pages will say, with the word shown now. */
  const shown: WordChoice = typing && complete(own) ? { own } : value ?? { word: defaultWord(kind, skin) };
  const words = resolveStudioWords({ [kind]: shown }, skin);
  const elsewhere = SUPPORTED_LANGUAGES.filter((l) => l !== language).map((l) => capital(words[kind][l].many)).join(', ');
  const preview = withStudioWords(
    // Read as written, so the places take this word and not the studio's saved one.
    t(`settings.business.words.preview_${kind}`, { other: elsewhere, postProcess: [] }),
    words,
    language,
  );

  return (
    <div className="ms-6 mt-2 max-w-md space-y-2 text-sm" data-tour="studio-word">
      <label htmlFor={`${id}-word`} className="block font-medium">{t(`settings.business.words.question_${kind}`)}</label>
      <Select
        id={`${id}-word`}
        value={chosen}
        aria-describedby={`${id}-word-preview`}
        onChange={(e) => {
          setTyping(e.target.value === OWN);
          if (e.target.value !== OWN) onChange({ word: e.target.value as WordId });
        }}
      >
        {WORD_IDS.filter((w) => w !== taken).map((w) => (
          <option key={w} value={w}>{capital(WORDS[w][language].many)}</option>
        ))}
        <option value={OWN}>{t('settings.business.words.own')}</option>
      </Select>
      {typing && (
        <div className="space-y-3 rounded-md border border-border p-3">
          {SUPPORTED_LANGUAGES.map((l) => (
            <div key={l} className="space-y-2">
              <div className="grid grid-cols-2 gap-3">
                {(['one', 'many'] as const).map((form) => (
                  <label key={form} className="block text-xs">
                    <span className="mb-1 block font-medium">
                      {t(`settings.business.words.${form}`, { language: languageInfo(l).nativeName })}
                    </span>
                    <Input
                      dir={directionOf(l)}
                      value={own[l][form]}
                      maxLength={30}
                      onChange={(e) =>
                        change(l, form === 'one' ? WORD_GRAMMAR[l].guess(e.target.value) : { ...own[l], many: e.target.value })
                      }
                    />
                  </label>
                ))}
              </div>
              {WORD_GRAMMAR[l].gendered && (
                <fieldset className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                  <legend className="mb-1 font-medium">{t('settings.business.words.gender')}</legend>
                  {GENDERS.map((gender) => (
                    <label key={gender} className="flex items-center gap-2">
                      <input
                        type="radio"
                        name={`${id}-${l}-gender`}
                        checked={own[l].gender === gender}
                        onChange={() => change(l, { ...own[l], gender })}
                      />
                      <span dir={directionOf(l)}>{copy(l, `own_word.new_${gender}`, { word: own[l].one.trim() || '…' })}</span>
                    </label>
                  ))}
                </fieldset>
              )}
            </div>
          ))}
          {!complete(own) && <p role="status" className="text-xs text-amber-800">{t('settings.business.words.unfinished')}</p>}
          {saveOwn && !saved && (
            <Button type="button" size="sm" disabled={!complete(own)} onClick={() => onChange({ own })}>
              {t('settings.business.words.save')}
            </Button>
          )}
        </div>
      )}
      <p id={`${id}-word-preview`} className="text-xs text-muted-foreground">{preview}</p>
    </div>
  );
}
