/* @ts-self-types="./ideas.d.ts" */
/**
 * Studio ideas (owner, 21 Dec 2026): a studio's idea gets a plan, the studio confirms it (or
 * suggests changes), the platform owner decides, and approved ideas are built.
 * Shared by the app and the Edge Functions (supabase/functions/_shared/ideas/).
 */
/** Where an idea stands (studio_feedback.idea_stage). */
export const IDEA_STAGES = ['drafting', 'with_studio', 'with_owner', 'building', 'live', 'declined'];
/** How many times a studio may suggest changes before the plan is final. */
export const MAX_CHANGE_ROUNDS = 2;
/** Longest text a studio may send as suggested changes. */
export const MAX_CHANGE_CHARS = 1000;
/** Days a plan waits for the studio before its latest version counts as final. */
export const STUDIO_ANSWER_DAYS = 7;
/** Longest line the owner may add when she says Not doing. */
export const MAX_OWNER_NOTE_CHARS = 500;
