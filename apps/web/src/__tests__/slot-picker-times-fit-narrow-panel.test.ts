/**
 * Bug (29 Dec 2026, daily tester): in Diary > Move, the time buttons spilled out of their
 * boxes ("09:00" wider than its button). The time grid chose its columns by the screen's
 * width (md:grid-cols-6), but on a desktop the picker sits in the narrow side panel, so six
 * columns were squeezed into it. The columns now follow the picker's own width.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const picker = readFileSync(resolve(__dirname, '../features/scheduling/components/SlotPicker.tsx'), 'utf8');

describe('SlotPicker times', () => {
  it('fit whatever box the picker is in', () => {
    const grid = picker.match(/aria-labelledby="slot-picker-times"[\s\S]*?<ul className="([^"]+)"/)?.[1] ?? '';
    expect(grid).toMatch(/grid-cols-\[repeat\(auto-fill,minmax\(/);
    expect(grid).not.toMatch(/\b(sm|md|lg|xl):grid-cols-/);
  });
});
