import { isDevStudioPickerOn } from '@/lib/devStudioPicker';
import { ALWAYS_EARLY_SUBDOMAINS } from '@shared/releases';

/** OpalSwift's own studio always gets new features early (owner, 16 Dec 2026). */
export { ALWAYS_EARLY_SUBDOMAINS };

/**
 * True when the studio gets new features the day they go live: its own switch, OpalSwift HQ,
 * or the dev website (nothing is ever held back on dev: owner, 15 Dec 2026).
 */
export function isEarlyStudio(input: { switchOn: boolean; subdomain?: string | null; devSite?: boolean }): boolean {
  const devSite = input.devSite ?? isDevStudioPickerOn();
  return devSite || input.switchOn || ALWAYS_EARLY_SUBDOMAINS.has((input.subdomain ?? '').toLowerCase());
}
