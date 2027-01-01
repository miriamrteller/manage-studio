import { createServiceClient, createUserClient } from "../_shared/edge-runtime/supabase.ts";
import { withMonitoring } from "../_shared/monitoring.ts";

interface VerifyOtpPayload {
  phone: string;
  code: string;
  personId?: string;
  familyMemberId?: string;
  tenantId?: string;
}

interface TwilioVerifyResponse {
  sid: string;
  account_sid: string;
  to: string;
  channel: string;
  status: string;
  valid: boolean;
}

Deno.serve(withMonitoring("verify-whatsapp-otp", async (req: Request) => {
  // CORS headers
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type,Authorization",
      },
    });
  }

  try {
    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers: { "Content-Type": "application/json" },
      });
    }

    const payload: VerifyOtpPayload = await req.json();

    // Validate required fields
    if (!payload.phone || !payload.code) {
      return new Response(
        JSON.stringify({ error: "Missing phone or code" }),
        {
          status: 400,
          headers: { "Content-Type": "application/json" },
        }
      );
    }

    // Validate phone format (E.164)
    if (!/^\+\d{1,15}$/.test(payload.phone)) {
      return new Response(
        JSON.stringify({ error: "Invalid phone format (E.164 required)" }),
        {
          status: 400,
          headers: { "Content-Type": "application/json" },
        }
      );
    }

    // Validate OTP format (6 digits)
    if (!/^\d{6}$/.test(payload.code)) {
      return new Response(
        JSON.stringify({ error: "OTP must be 6 digits" }),
        {
          status: 400,
          headers: { "Content-Type": "application/json" },
        }
      );
    }

    const twilioAccountSid = Deno.env.get("TWILIO_ACCOUNT_SID")!;
    const twilioAuthToken = Deno.env.get("TWILIO_AUTH_TOKEN")!;
    const supabase = createServiceClient();

    // Verify OTP via Twilio Verify
    let verificationValid = false;
    let verificationError: string | undefined;

    try {
      const authString = btoa(`${twilioAccountSid}:${twilioAuthToken}`);
      const verifyResponse = await fetch(
        `https://verify.twilio.com/v2/Services/VA${twilioAccountSid.substring(2)}/VerificationCheck`,
        {
          signal: AbortSignal.timeout(15_000), // No answer in time: not verified; the person can try again.
          method: "POST",
          headers: {
            "Authorization": `Basic ${authString}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({
            "To": payload.phone,
            "Code": payload.code,
          }).toString(),
        }
      );

      if (!verifyResponse.ok) {
        const error = await verifyResponse.json();
        verificationError = error.message || "Verification failed";
      } else {
        const result: TwilioVerifyResponse = await verifyResponse.json();
        verificationValid = result.status === "approved" && result.valid;
        if (!verificationValid) {
          verificationError = "Invalid code or code expired";
        }
      }
    } catch (error) {
      console.error("Twilio verify error:", error);
      verificationError = error instanceof Error ? error.message : "Verification service error";
    }

    // Save the verified number on the person's contact preferences (one row per person).
    // There is no people.contact_preferences_id or family_members table: the row is keyed by person_id.
    // The number is written as the caller, so RLS lets only that person (or their studio's admin) change
    // it: a verified phone must never be attached to somebody else's record. The "verified" mark is the
    // server's alone (a client's own write can't set it), so it is then set with the server key, on the
    // rows the caller's write reached and only while they still hold the number that was checked.
    const authHeader = req.headers.get("Authorization");
    if (verificationValid && payload.personId && authHeader) {
      try {
        const { data: own, error: saveError } = await createUserClient(authHeader)
          .from("contact_preferences")
          .update({
            whatsapp_number: payload.phone,
            updated_at: new Date().toISOString(),
          })
          .eq("person_id", payload.personId)
          .select("id, tenant_id");
        if (saveError) throw saveError;
        const ownIds = (own ?? []).map((row) => row.id as string);
        const ownStudios = [...new Set((own ?? []).map((row) => row.tenant_id as string))];
        if (ownIds.length > 0) {
          const { error: markError } = await supabase
            .from("contact_preferences")
            .update({ whatsapp_verified: true })
            .in("id", ownIds)
            .in("tenant_id", ownStudios)
            .eq("person_id", payload.personId)
            .eq("whatsapp_number", payload.phone);
          if (markError) throw markError;
        }
      } catch (error) {
        console.error("Failed to update contact preferences:", error);
        // Don't fail verification if update fails - at least verification happened
      }
    }

    // Log verification attempt
    if (payload.tenantId) {
      try {
        await supabase.from("audit_log").insert({
          tenant_id: payload.tenantId,
          actor_id: payload.personId || payload.familyMemberId,
          action: verificationValid ? "whatsapp.verified" : "whatsapp.verification_failed",
          entity_type: "contact_preferences",
          before_state: { phone: payload.phone, verified: false },
          after_state: { phone: payload.phone, verified: verificationValid },
          created_at: new Date().toISOString(),
        });
      } catch (error) {
        console.error("Failed to log verification:", error);
      }
    }

    return new Response(
      JSON.stringify({
        success: verificationValid,
        verified: verificationValid,
        phone: payload.phone,
        error: verificationError,
      }),
      {
        status: verificationValid ? 200 : 400,
        headers: { "Content-Type": "application/json" },
      }
    );
  } catch (error) {
    console.error("WhatsApp OTP verification error:", error);
    return new Response(
      JSON.stringify({
        success: false,
        verified: false,
        error: error instanceof Error ? error.message : "Unknown error",
      }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }
    );
  }
}));
