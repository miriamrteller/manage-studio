import { corsHeaders, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { requireStudioAdmin } from "./access.ts";
import { readPastedMessage } from "./message.ts";
import { readExpenseReceipt } from "./receipt.ts";
import { translateEmailText } from "./translate.ts";

/**
 * The studio-admin AI helpers, in one function to stay within the Free plan's 100 Edge
 * Functions per project (https://supabase.com/docs/guides/functions/limits). The name is kept
 * from the first helper so the app that is already live keeps working.
 *
 *   { text, from }                                         writes the other language (translate.ts)
 *   { task: "read_receipt", file_base64, media_type, language }  reads a receipt (receipt.ts)
 *   { task: "read_message", text, form, language, choices? }    reads a pasted message (message.ts)
 *
 * Only a signed-in studio admin can call it. Each helper keeps its own daily limits, counted from
 * its own audit_log action, so one can't use up the other's.
 */

Deno.serve(withMonitoring("translate-email-text", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const service = createServiceClient();
  const admin = await requireStudioAdmin(req, service);
  if (admin instanceof Response) return admin;

  let input: unknown;
  try {
    input = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid payload" }, 400);
  }

  const task = input && typeof input === "object" ? (input as { task?: unknown }).task : undefined;
  if (task === "read_receipt") return readExpenseReceipt(service, admin, input);
  if (task === "read_message") return readPastedMessage(service, admin, input);
  if (task === undefined || task === "translate") return translateEmailText(service, admin, input);
  return jsonResponse({ error: "Invalid payload" }, 400);
}));
