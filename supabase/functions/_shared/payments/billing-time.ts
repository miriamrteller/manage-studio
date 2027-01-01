import { STUDIO_TIME_ZONE, studioMonth } from "../email-dist/studioTime.js";
/** Jerusalem calendar helpers for billing (Asia/Jerusalem). */
export function nowInJerusalem(): Date {
  return new Date(
    new Date().toLocaleString("en-US", { timeZone: STUDIO_TIME_ZONE }),
  );
}

export function firstOfNextMonthJerusalem(from = nowInJerusalem()): string {
  const next = new Date(from.getFullYear(), from.getMonth() + 1, 1);
  const y = next.getFullYear();
  const m = String(next.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}-01`;
}

export function renewalIdempotencyKey(engagementId: string, periodYm: string): string {
  return `renewal-${engagementId}-${periodYm}`;
}

/**
 * The month (YYYY-MM) a charge key names: a renewal (`renewal-<id>-YYYY-MM`, with `-a<n>` per
 * Takbull attempt) or a card link (`cardlink_<id>_YYYY-MM`). Null for any other key.
 */
export function chargeKeyPeriod(key: string | null | undefined): string | null {
  const match = /^(?:renewal-[0-9a-f-]{36}-|cardlink_[0-9a-f-]{36}_)(\d{4}-(?:0[1-9]|1[0-2]))(?:-a\d+)?$/.exec(key ?? "");
  return match ? match[1] : null;
}

export function currentPeriodYmJerusalem(): string {
  return studioMonth();
}

/** Dunning retry offsets from billing due date: Day 4 (+3d), Day 8 (+4d after Day 4). */
export function dunningNextAttemptAt(attemptCount: number, from = new Date()): string {
  const dayOffsets = [3, 4];
  const offset = dayOffsets[Math.min(attemptCount - 1, dayOffsets.length - 1)] ?? 4;
  return new Date(from.getTime() + offset * 24 * 60 * 60 * 1000).toISOString();
}
