/**
 * Studio ideas (owner, 21 and 22 Dec 2026): the plan for each idea.
 *
 * The plan is written by the scheduled planning run, which reads OpalSwift's code (owner, 22 Dec:
 * "go through the code, verify it's a new feature, decide if it's a subfeature of another
 * feature, decide if it's safe ... full plan, and then write the summary according to the main
 * points the user will actually see"). It hands the plan to the idea-plan function, which checks
 * it here before anything is stored or emailed:
 *  - three short lines for the studio, in the studio's language: what it does, where it shows,
 *    and what the studio has to do (only what the studio will see);
 *  - the owner's check, in English: kinds of business it suits, sensible, breaking, where it
 *    already exists, what it is part of, concerns, a recommendation and a kind "not this time"
 *    line in the studio's language (prefilled for Not doing; she can change it);
 *  - the full plan (markdown) for the owner and the build.
 */
import { z } from "npm:zod@4.6.7";
import type { IdeaPlan } from "../email-dist/ideas.js";
import { MAX_FULL_PLAN_CHARS } from "../email-dist/ideas.js";

export { MAX_CHANGE_CHARS, MAX_CHANGE_ROUNDS, MAX_FULL_PLAN_CHARS, PLAN_WAIT_HOURS, STUDIO_ANSWER_DAYS } from "../email-dist/ideas.js";
export type { IdeaPlan, PlanFit } from "../email-dist/ideas.js";

/** One line of plan text: short, single line. */
const line = z.string().trim().min(1).max(240).refine((s) => !/[\r\n]/.test(s), "one line");
const optionalLine = z.string().trim().max(400).default("");

/** The plan as the planning run sends it: the stored plan without the studio counts. */
export const submittedPlanSchema = z.object({
  what: line,
  where: line,
  todo: line,
  fits: z.array(z.string().min(1).max(60)).max(20),
  sensible: z.boolean(),
  breaking: z.boolean(),
  breaking_note: z.string().trim().max(400),
  recommend: z.enum(["build", "not_doing"]),
  reason: z.string().trim().min(1).max(400),
  decline_line: line,
  already: optionalLine,
  part_of: optionalLine,
  concerns: optionalLine,
});
export type ModelPlan = Omit<IdeaPlan, "fit_counts">;

/** The whole hand-over from the planning run. */
export const submissionSchema = z.object({
  id: z.string().uuid(),
  plan: submittedPlanSchema,
  full_plan: z.string().trim().min(1).max(MAX_FULL_PLAN_CHARS),
});
export type Submission = z.infer<typeof submissionSchema>;

/** Checks the planning run's plan; unknown kinds of business are dropped. Null when unusable. */
export function parsePlan(raw: unknown, skinIds: readonly string[]): ModelPlan | null {
  const parsed = submittedPlanSchema.safeParse(raw);
  if (!parsed.success) return null;
  const known = new Set(skinIds);
  const plan = parsed.data;
  return { ...plan, fits: [...new Set(plan.fits.filter((s) => known.has(s)))], breaking_note: plan.breaking ? plan.breaking_note : "" };
}
