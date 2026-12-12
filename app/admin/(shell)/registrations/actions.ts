"use server";

import { revalidatePath } from "next/cache";
import { requireAdminOrStaff } from "@/lib/auth/guards";
import {
  listNewEventRegistrationIds,
  reviewRegistrationPayment,
  updateRegistrationStatus,
} from "@/lib/data/admin/events";
import type { RegistrationStatus } from "@/lib/data/types";
import { recordStaffActivity } from "@/lib/admin/staff-activity";

/** Return new event registration IDs for the admin Events badge; never exposes customer data. */
export async function getNewEventRegistrationIds(): Promise<{ ids: string[]; error: string | null }> {
  await requireAdminOrStaff();
  const result = await listNewEventRegistrationIds();
  return { ids: result.data ?? [], error: result.error };
}

export type RegistrationReviewDecision = "paid" | "rejected";

export async function reviewRegistrationAction(
  registrationId: string,
  decision: RegistrationReviewDecision,
  reason?: string | null,
): Promise<{ error: string | null }> {
  const user = await requireAdminOrStaff();

  if (decision !== "paid" && decision !== "rejected") {
    return { error: "Invalid review decision." };
  }

  const result = await reviewRegistrationPayment({
    registrationId,
    decision,
    reviewerId: user.id,
    reason: decision === "rejected" ? reason : null,
  });
  if (result.error) return { error: result.error };
  await recordStaffActivity(user, {
    action: decision === "paid" ? "registration_payment_approved" : "registration_payment_rejected",
    description: decision === "paid" ? "Approved an event registration payment" : "Rejected an event registration payment",
    entityType: "registration",
    entityId: registrationId,
    entityLabel: `Registration ${registrationId.slice(0, 8)}`,
    metadata: { decision },
  });

  revalidatePath("/admin/registrations");
  revalidatePath("/admin/events");
  revalidatePath("/admin/dashboard");
  revalidatePath("/my-events");

  return { error: null };
}

const VALID_STATUS: RegistrationStatus[] = ["registered", "cancelled"];

export async function updateRegistrationStatusAction(
  registrationId: string,
  status: RegistrationStatus,
): Promise<{ error: string | null }> {
  const admin = await requireAdminOrStaff();

  if (!VALID_STATUS.includes(status)) {
    return { error: "Invalid registration status." };
  }

  const result = await updateRegistrationStatus(
    registrationId,
    status,
    admin.id,
  );
  if (result.error) return { error: result.error };
  await recordStaffActivity(admin, {
    action: "registration_status_changed",
    description: status === "cancelled" ? "Cancelled an event registration" : "Restored an event registration",
    entityType: "registration",
    entityId: registrationId,
    entityLabel: `Registration ${registrationId.slice(0, 8)}`,
    metadata: { status },
  });

  revalidatePath("/admin/registrations");
  revalidatePath("/admin/events");
  revalidatePath("/my-events");

  return { error: null };
}
