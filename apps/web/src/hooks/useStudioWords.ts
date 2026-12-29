import { useMemo } from 'react';
import { resolveStudioWords, type StudioWords } from '@shared/config/studio-words';
import { useTenant } from './useTenant';

/**
 * What this studio calls its projects and appointments (packages/shared/src/config/studio-words.ts).
 * Screens don't need it: every t() text already has the words in it. For code that writes an email
 * preview or reads a sheet's column names.
 */
export function useStudioWords(): StudioWords {
  const tenant = useTenant();
  const choices = tenant?.word_choices;
  const skin = tenant?.skin ?? tenant?.vertical;
  return useMemo(() => resolveStudioWords(choices ?? {}, skin), [choices, skin]);
}
