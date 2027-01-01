import { z } from "npm:zod@4.6.7";
import { handleOptions, jsonResponse, internalError } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient, requireAuthUser } from "../_shared/edge-runtime/supabase.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { REQUEST_KEY_SHAPE } from "../_shared/payments/record-request-key.ts";
import { processRefundRequest } from "../_shared/payments/process-refund-request.ts";

const ProcessRefundBodySchema = z.object({
  payment_id: z.string().guid(),
  amount_minor: z.number().int().positive().optional(),
  reason: z.string().max(500).optional(),
  /**
   * Record a refund the admin already made outside the platform (YPay has no
   * refund API; cash handed back). Skips the provider call; still writes the
   * refund ledger row, audit_log (approved_by) and queues the credit note.
   */
  manual: z.boolean().optional(),
  ...REQUEST_KEY_SHAPE,
});

Deno.serve(withMonitoring("process-refund", async (req) => {
  const options = handleOptions(req);
  if (options) return options;

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const auth = await requireAuthUser(req);
  if ("error" in auth) {
    return jsonResponse({ error: auth.error }, auth.status);
  }

  let body: z.infer<typeof ProcessRefundBodySchema>;
  try {
    body = ProcessRefundBodySchema.parse(await req.json());
  } catch {
    return jsonResponse({ error: "Invalid request body" }, 400);
  }

  const service = createServiceClient();
  const { data: profile } = await service
    .from("user_profiles")
    .select("tenant_id, role")
    .eq("id", auth.user.id)
    .single();

  if (!profile?.tenant_id || !Array.isArray(profile.role) || !profile.role.includes("tenant_admin")) {
    return jsonResponse({ error: "tenant_admin role required" }, 403);
  }

  const tenantId = profile.tenant_id as string;

  const answer = await processRefundRequest(service, { tenantId, userId: auth.user.id }, body);
  if ("internal" in answer) return internalError("process-refund", answer.internal);
  return jsonResponse(answer.body, answer.status);
}));
