import { handleOptions, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { rejectUnlessCron } from "../_shared/edge-runtime/cron-auth.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { runIdeaSteps } from "../_shared/ideas/flow.ts";

/**
 * run-idea-steps — hourly pg_cron job (CRON_SECRET) for studio ideas (_shared/ideas/flow.ts):
 * plans that failed are written again, plans a studio hasn't answered in 7 days go to the
 * owner, and ideas whose feature reached the studio are marked live and emailed.
 */
Deno.serve(withMonitoring("run-idea-steps", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
  const denied = rejectUnlessCron(req);
  if (denied) return denied;
  const counts = await runIdeaSteps(createServiceClient());
  return jsonResponse({ ok: true, ...counts });
}));
