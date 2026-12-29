import { handleOptions, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { rejectUnlessCron } from "../_shared/edge-runtime/cron-auth.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { runIdeaSteps } from "../_shared/ideas/flow.ts";
import { runBugNotices } from "../_shared/bugs/notices.ts";
import { runStudioTips } from "../_shared/studio-tips.ts";

/**
 * run-idea-steps — hourly pg_cron job (CRON_SECRET) for studio ideas (_shared/ideas/flow.ts):
 * plans that failed are written again, plans a studio hasn't answered in 7 days go to the
 * owner, and ideas whose feature reached the studio are marked live and emailed. It also sends
 * bug emails that are due: "fixed" once the fix has been live an hour (_shared/bugs/notices.ts),
 * and OpalSwift's how-to emails to its studios (_shared/studio-tips.ts).
 */
Deno.serve(withMonitoring("run-idea-steps", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
  const denied = rejectUnlessCron(req);
  if (denied) return denied;
  const service = createServiceClient();
  // Three separate jobs: one that fails is reported, and never holds the others up.
  const [ideas, bugs, tips] = await Promise.allSettled([runIdeaSteps(service), runBugNotices(service), runStudioTips(service)]);
  const failed = [ideas, bugs, tips].filter((job) => job.status === "rejected");
  for (const job of failed) console.error("run-idea-steps: a job failed", job.reason instanceof Error ? job.reason.message : "unknown");
  if (failed.length > 0) throw failed[0].reason;
  return jsonResponse({
    ok: true,
    ...(ideas.status === "fulfilled" ? ideas.value : {}),
    bugs: bugs.status === "fulfilled" ? bugs.value : null,
    tips: tips.status === "fulfilled" ? tips.value : null,
  });
}));
