import { handleOptions, jsonResponse, internalError } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { signWaiverToken } from "../_shared/waiver-token.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { ensureClientLogin } from "../_shared/client-login.ts";
import { rememberClientLanguage } from "../_shared/resolve-email-language.ts";
import { continueWithKnownEmail } from "../_shared/known-email-enrolment.ts";

interface GuardianInput {
  name: string;
  email: string;
  phone?: string;
}

interface StudentInput {
  name: string;
  dateOfBirth: string;
  gender?: "male" | "female" | "other";
}

interface CreateFamilyBody {
  action: "create_family";
  tenantSubdomain: string;
  guardian: GuardianInput;
  student: StudentInput;
}

interface CreateEngagementBody {
  action: "create_engagement";
  tenantSubdomain: string;
  studentPersonId: string;
  offeringId: string;
  seasonId: string;
  /** The language the client's browser was in; later emails to them use it. */
  clientLanguage?: string;
}

/**
 * A guest typed an email the studio already has: email that address its payment link
 * (see _shared/known-email-enrolment.ts). The answer is always the same, so it says
 * nothing about the studio's records.
 */
interface ContinueKnownEmailBody {
  action: "continue_known_email";
  tenantSubdomain: string;
  email: string;
  student?: { name: string; dateOfBirth: string } | null;
  offeringId: string;
  seasonId: string;
  clientLanguage?: string;
}

type IntakeBody = CreateFamilyBody | CreateEngagementBody | ContinueKnownEmailBody;

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isValidDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
}

Deno.serve(withMonitoring("create-enrolment-intake", async (req) => {
  const options = handleOptions(req);
  if (options) return options;

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const body = (await req.json()) as IntakeBody;
    const service = createServiceClient();

    const { data: tenant, error: tenantError } = await service
      .from("tenants")
      .select("id, business_preset")
      .eq("subdomain", body.tenantSubdomain)
      .single();

    if (tenantError || !tenant) {
      return jsonResponse({ error: "Tenant not found" }, 404);
    }

    const tenantId = tenant.id as string;

    if (body.action === "create_family") {
      const { guardian, student } = body;

      if (!guardian?.name?.trim() || !student?.name?.trim()) {
        return jsonResponse({ error: "Guardian and student names are required" }, 400);
      }
      if (!guardian.email?.trim() || !isValidEmail(guardian.email.trim())) {
        return jsonResponse({ error: "Valid guardian email is required" }, 400);
      }
      if (!student.dateOfBirth || !isValidDate(student.dateOfBirth)) {
        return jsonResponse({ error: "Valid student date of birth is required" }, 400);
      }

      const { data: guardianRow, error: guardianError } = await service
        .from("people")
        .insert({
          tenant_id: tenantId,
          name: guardian.name.trim(),
          email: guardian.email.trim().toLowerCase(),
          emergency_contact_phone: guardian.phone?.trim() || null,
          status: "active",
        })
        .select("id")
        .single();

      if (guardianError || !guardianRow) {
        return internalError("create-enrolment-intake", guardianError ?? "Failed to create guardian");
      }

      const { data: accountRow, error: accountError } = await service
        .from("accounts")
        .insert({
          tenant_id: tenantId,
          name: `${guardian.name.trim()} family`,
          person_id: guardianRow.id,
        })
        .select("id")
        .single();

      if (accountError || !accountRow) {
        return internalError("create-enrolment-intake", accountError ?? "Failed to create family account");
      }

      const { data: studentRow, error: studentError } = await service
        .from("people")
        .insert({
          tenant_id: tenantId,
          name: student.name.trim(),
          date_of_birth: student.dateOfBirth,
          gender: student.gender ?? null,
          account_id: accountRow.id,
          status: "active",
        })
        .select("id")
        .single();

      if (studentError || !studentRow) {
        return internalError("create-enrolment-intake", studentError ?? "Failed to create student");
      }

      const { error: memberError } = await service.from("account_members").insert({
        tenant_id: tenantId,
        account_id: accountRow.id,
        person_id: guardianRow.id,
        role: "account_holder",
        user_profile_id: null,
      });

      if (memberError) {
        return internalError("create-enrolment-intake", memberError);
      }

      return jsonResponse({
        accountId: accountRow.id,
        guardianPersonId: guardianRow.id,
        studentPersonId: studentRow.id,
        guardianEmail: guardian.email.trim().toLowerCase(),
      });
    }

    if (body.action === "continue_known_email") {
      if (!body.email?.trim() || !isValidEmail(body.email.trim())) {
        return jsonResponse({ error: "Valid email is required" }, 400);
      }
      if (body.student && (!body.student.name?.trim() || !isValidDate(body.student.dateOfBirth ?? ""))) {
        return jsonResponse({ error: "Student name and date of birth are required" }, 400);
      }
      try {
        const outcome = await continueWithKnownEmail(service, tenantId, {
          email: body.email,
          student: body.student ?? null,
          offeringId: body.offeringId,
          seasonId: body.seasonId,
          clientLanguage: body.clientLanguage,
        });
        console.log("[create-enrolment-intake] continue_known_email:", outcome);
      } catch (err) {
        console.error("[create-enrolment-intake] continue_known_email:", err instanceof Error ? err.message : err);
      }
      return jsonResponse({ ok: true });
    }

    if (body.action === "create_engagement") {
      const { studentPersonId, offeringId, seasonId } = body;

      if (!studentPersonId || !offeringId || !seasonId) {
        return jsonResponse({ error: "studentPersonId, offeringId, and seasonId are required" }, 400);
      }

      const { data: student, error: studentError } = await service
        .from("people")
        .select("id, tenant_id, account_id")
        .eq("id", studentPersonId)
        .eq("tenant_id", tenantId)
        .single();

      if (studentError || !student) {
        return jsonResponse({ error: "Student not found" }, 404);
      }

      const { data: existing } = await service
        .from("engagements")
        .select("id, person_id")
        .eq("tenant_id", tenantId)
        .eq("person_id", studentPersonId)
        .eq("offering_id", offeringId)
        .eq("season_id", seasonId)
        .maybeSingle();

      let tokenRecipientEmail: string | null = null;
      if (student.account_id) {
        const { data: holder } = await service
          .from("account_members")
          .select("person_id")
          .eq("tenant_id", tenantId)
          .eq("account_id", student.account_id)
          .eq("role", "account_holder")
          .limit(1)
          .maybeSingle();
        if (holder?.person_id) {
          const { data: guardian } = await service
            .from("people")
            .select("email")
            .eq("tenant_id", tenantId)
            .eq("id", holder.person_id)
            .maybeSingle();
          tokenRecipientEmail = (guardian?.email as string | null)?.toLowerCase() ?? null;
        }
      }
      if (!tokenRecipientEmail) {
        const { data: studentEmailRow } = await service
          .from("people")
          .select("email")
          .eq("tenant_id", tenantId)
          .eq("id", studentPersonId)
          .maybeSingle();
        tokenRecipientEmail = (studentEmailRow?.email as string | null)?.toLowerCase() ?? null;
      }
      if (!tokenRecipientEmail) {
        return jsonResponse({ error: "No email available for enrolment token" }, 400);
      }

      if (existing) {
        const enrolmentToken = await signWaiverToken(service, {
          eid: existing.id as string,
          tid: tenantId,
          em: tokenRecipientEmail,
          exp: Math.floor(Date.now() / 1000) + 24 * 3600,
        });
        return jsonResponse({ engagementId: existing.id, engagement: existing, enrolmentToken });
      }

      let payerPersonId = studentPersonId;
      if (student.account_id) {
        const { data: accountHolder } = await service
          .from("account_members")
          .select("person_id")
          .eq("account_id", student.account_id)
          .eq("role", "account_holder")
          .limit(1)
          .maybeSingle();
        if (accountHolder?.person_id) {
          payerPersonId = accountHolder.person_id as string;
        }
      }

      // Emails to this family go out in the language they enrolled in.
      await Promise.all([...new Set([studentPersonId, payerPersonId])].map((personId) =>
        rememberClientLanguage(service, { tenantId, personId, language: body.clientLanguage })
      ));

      let billingAccountId: string | null = null;
      const { data: existingBilling } = await service
        .from("billing_accounts")
        .select("id")
        .eq("tenant_id", tenantId)
        .eq("person_id", payerPersonId)
        .eq("status", "active")
        .limit(1)
        .maybeSingle();

      if (existingBilling?.id) {
        billingAccountId = existingBilling.id as string;
      } else {
        const { data: newBilling, error: billingError } = await service
          .from("billing_accounts")
          .insert({
            tenant_id: tenantId,
            person_id: payerPersonId,
            status: "active",
          })
          .select("id")
          .single();
        if (billingError || !newBilling) {
          return jsonResponse(
            { error: billingError?.message ?? "Failed to create billing account" },
            500,
          );
        }
        billingAccountId = newBilling.id as string;
      }

      const { data: engagement, error: engagementError } = await service
        .from("engagements")
        .insert({
          tenant_id: tenantId,
          person_id: studentPersonId,
          offering_id: offeringId,
          season_id: seasonId,
          billing_account_id: billingAccountId,
          status: "pending_payment",
        })
        .select("id, person_id, offering_id, season_id, status")
        .single();

      if (engagementError || !engagement) {
        return internalError("create-enrolment-intake", engagementError ?? "Failed to create engagement");
      }

      // Every booked client gets a login (the payer: the family's account holder, or the
      // adult themselves). Never in the way of enrolling: a failure just means no login yet.
      try {
        await ensureClientLogin(service, { tenantId, email: tokenRecipientEmail });
      } catch (err) {
        console.error("[create-enrolment-intake] client login:", err instanceof Error ? err.message : err);
      }

      const enrolmentToken = await signWaiverToken(service, {
        eid: engagement.id as string,
        tid: tenantId,
        em: tokenRecipientEmail,
        exp: Math.floor(Date.now() / 1000) + 24 * 3600,
      });

      return jsonResponse({ engagementId: engagement.id, engagement, enrolmentToken });
    }

    return jsonResponse({ error: "Invalid action" }, 400);
  } catch (error) {
    console.error("[create-enrolment-intake]", error);
    return jsonResponse(
      { error: error instanceof Error ? error.message : "Internal error" },
      500,
    );
  }
}));
