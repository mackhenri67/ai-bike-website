import { revalidatePath } from "next/cache";
import { returnAdminOrStaffActor, returnBody, returnClient, returnHttp, ReturnError } from "@/lib/returns/server";
import { recordStaffActivity } from "@/lib/admin/staff-activity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SETUP_MESSAGE = "QR ticket completion is not enabled yet. Apply Supabase migration 0046_event_registration_completion.sql.";

function isMissingAttendanceSchema(error: { code?: string }) {
  return error.code === "42703" || error.code === "PGRST204" || error.code === "PGRST200";
}

export async function POST(
  request: Request,
  context: { params: Promise<{ registrationCode: string }> },
) {
  return returnHttp(async () => {
    const { user } = await returnAdminOrStaffActor();
    await returnBody(request);
    const { registrationCode } = await context.params;
    if (!/^[A-Za-z0-9_-]{3,80}$/.test(registrationCode)) {
      throw new ReturnError("This QR ticket code is invalid.", 400);
    }

    const admin = returnClient();
    const { data: registration, error } = await admin
      .from("event_registrations")
      .select("id,registration_code,event_id,rider_name,payment_status,status,attendance_status,completed_at")
      .eq("registration_code", registrationCode)
      .maybeSingle();

    if (error) {
      if (isMissingAttendanceSchema(error)) throw new ReturnError(SETUP_MESSAGE, 503);
      throw new ReturnError("The ticket could not be verified. Please try again.", 503);
    }
    if (!registration) throw new ReturnError("No event registration matches this QR ticket.", 404);

    const { data: event, error: eventError } = await admin
      .from("events")
      .select("title,status")
      .eq("id", registration.event_id)
      .maybeSingle();

    if (eventError || !event) throw new ReturnError("The event linked to this ticket could not be verified.", 503);
    if (registration.status !== "registered") throw new ReturnError("This registration has been cancelled and cannot be completed.", 409);
    if (event.status === "cancelled") throw new ReturnError("This event has been cancelled. The ticket cannot be completed.", 409);
    const { data: refundRequest, error: refundError } = await admin.from("event_gcash_refund_details")
      .select("refund_receipt_path").eq("registration_id", registration.id).maybeSingle();
    if (refundError) throw new ReturnError("The ticket's GCash refund status could not be verified. Please contact an administrator.", 503);
    if (refundRequest && !refundRequest.refund_receipt_path) {
      throw new ReturnError("This ticket is temporarily on hold while its GCash refund is being processed. Check-in is unavailable until the request is settled.", 409);
    }
    if (registration.payment_status !== "paid") {
      throw new ReturnError("Payment must be approved before this ticket can be completed.", 409);
    }

    if (registration.attendance_status === "completed") {
      return {
        status: "already_completed",
        registrationCode,
        riderName: registration.rider_name,
        eventTitle: event.title,
        completedAt: registration.completed_at,
      };
    }

    const completedAt = new Date().toISOString();
    const { data: updated, error: updateError } = await admin
      .from("event_registrations")
      .update({
        attendance_status: "completed",
        completed_at: completedAt,
        completed_by: user.id,
      })
      .eq("id", registration.id)
      .eq("status", "registered")
      .eq("payment_status", "paid")
      .eq("attendance_status", "not_checked_in")
      .select("completed_at")
      .maybeSingle();

    if (updateError) {
      if (isMissingAttendanceSchema(updateError)) throw new ReturnError(SETUP_MESSAGE, 503);
      throw new ReturnError("The ticket could not be marked as completed. Please try again.", 503);
    }

    if (!updated) {
      const { data: current } = await admin
        .from("event_registrations")
        .select("attendance_status,completed_at,status,payment_status")
        .eq("id", registration.id)
        .maybeSingle();

      if (current?.attendance_status === "completed" && current.status === "registered" && current.payment_status === "paid") {
        return {
          status: "already_completed",
          registrationCode,
          riderName: registration.rider_name,
          eventTitle: event.title,
          completedAt: current.completed_at,
        };
      }
      throw new ReturnError("This ticket changed while it was being scanned. Refresh and verify its status.", 409);
    }

    await recordStaffActivity(user, {
      action: "event_ticket_checked_in",
      description: `Checked in ${registration.rider_name} for ${event.title}`,
      entityType: "registration",
      entityId: registration.id,
      entityLabel: registration.registration_code,
      metadata: { eventTitle: event.title },
    });

    revalidatePath("/admin/events");
    revalidatePath("/admin/registrations");
    revalidatePath("/profile");
    return {
      status: "completed",
      registrationCode,
      riderName: registration.rider_name,
      eventTitle: event.title,
      completedAt: updated.completed_at ?? completedAt,
    };
  });
}
