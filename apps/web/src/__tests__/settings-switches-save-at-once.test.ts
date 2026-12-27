/**
 * Prevention for bug classes-off-never-saved (24 Dec 2026, fix PR #1081): a studio switched
 * Classes off, the tick only changed a draft, and the Save button at the bottom was missed, so
 * nothing saved. Rule (owner, 27 Dec 2026): an on/off switch in Settings saves the moment it is
 * tapped, with "Saved. Undo" (useSavedUndo). A Save button is only for text being typed.
 *
 * A source guard for the whole kind: any Settings component that has both an on/off control
 * and a Save button must be listed below with the reason. A new page that mixes the two fails
 * here until someone checks that its switches save at once (or lists why not).
 * Run: pnpm -C apps/web test settings-switches-save-at-once.test.ts
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const DIR = resolve(__dirname, '../features/settings/components');

/** Pages with switches and a Save button, and why that is right (or still to fix). */
const CHECKED: Record<string, string> = {
  'ClassDiscountSettings.tsx': 'switches save at once (setEnabled); Save is for the amounts typed',
  'PayWaysSetting.tsx': 'switches save at once (toggleSwitch); Save is for the details typed',
  'OfflinePaymentsSettingsForm.tsx': 'the card tick saves at once (saveCardSwitch); Save is for the provider form',
  'LeadFormSettings.tsx': 'a form editor: the ticks are part of each question being written, saved with it',
  'LegalSettingsForm.tsx': 'the tick is a typed answer in the legal details form, saved with it',
  'SchoolProfileForm.tsx': '"same as login" only fills a field in the form being typed',
  'LeadThankYouSetting.tsx': 'the tick saves at once (setEnabled); Save is for the email wording',
  // Kept behind Save on purpose (coordinator, 27 Dec 2026):
  'InvoicingToggleForm.tsx':
    '"Issue tax documents automatically": an accidental tap could start issuing real tax documents (be very careful with financial data)',
  'TakbullReceiptSettings.tsx':
    '"Send me a copy of every receipt" goes with a typed address, and Save is what changes the setting at Takbull',
};

const ON_OFF = /type="checkbox"|<Switch\b|role="switch"/;
const SAVE_BUTTON = /t\('common\.save'\)|\b\w+\('save'\)|\.save'\)/;

describe('Settings switches save the moment they are tapped (bug classes-off-never-saved)', () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.tsx'));

  it('every page with switches and a Save button has been checked', () => {
    const unchecked = files.filter((f) => {
      const src = readFileSync(join(DIR, f), 'utf8');
      return ON_OFF.test(src) && SAVE_BUTTON.test(src) && !(f in CHECKED);
    });
    expect(unchecked, 'Make these switches save at once with useSavedUndo, or list the page in CHECKED with why').toEqual([]);
  });

  it('How you work and Extra features have no Save button at all', () => {
    for (const f of ['BusinessSettings.tsx', 'StudioFeatureSettings.tsx']) {
      expect(SAVE_BUTTON.test(readFileSync(join(DIR, f), 'utf8')), f).toBe(false);
    }
  });

  it('the list holds only pages that still exist and still mix the two', () => {
    for (const f of Object.keys(CHECKED)) {
      const src = readFileSync(join(DIR, f), 'utf8');
      expect(ON_OFF.test(src) && SAVE_BUTTON.test(src), f).toBe(true);
    }
  });
});
