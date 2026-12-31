import { isDatabaseFailure } from "../_shared/edge-runtime/must-read.ts";
import { handleOptions, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import {
  parsePrepareEnrolmentCheckoutBody,
  prepareEnrolmentCheckout,
} from "../_shared/prepare-enrolment-checkout.ts";
import { withMonitoring } from "../_shared/monitoring.ts";

Deno.serve(withMonitoring("prepare-enrolment-checkout", async (req) => {
  const options = handleOptions(req);
  if (options) return options;

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const parsed = parsePrepareEnrolmentCheckoutBody(await req.json());
    if (!parsed.ok) {
      return jsonResponse({ error: parsed.error }, 400);
    }

    const result = await prepareEnrolmentCheckout(req, parsed.body);
    if (!result.ok) {
      return jsonResponse({ error: result.error }, result.status);
    }

    return jsonResponse(result.response);
  } catch (error) {
    console.error("[prepare-enrolment-checkout]", error);
    // The database's own words mean nothing to a family.
    if (isDatabaseFailure(error)) return jsonResponse({ error: "Something went wrong. Please try again." }, 500);
    return jsonResponse(
      { error: error instanceof Error ? error.message : "Internal error" },
      500,
    );
  }
}));
