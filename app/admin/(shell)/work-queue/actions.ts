"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin, requireAdminOrStaff } from "@/lib/auth/guards";
import { isStaff } from "@/lib/auth/roles";
import { getAdminClient } from "@/lib/supabase/admin";
import { recordStaffActivity } from "@/lib/admin/staff-activity";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function assignOrderToStaffAction(
  orderId: string,
  staffId: string,
): Promise<{ error: string | null }> {
  const adminUser = await requireAdmin();
  if (!UUID.test(orderId)) return { error: "Choose a valid order." };
  const admin = getAdminClient();
  if (!admin) return { error: "Staff assignment is unavailable." };

  if (!staffId) {
    const { error } = await admin.from("admin_order_assignments").delete().eq("order_id", orderId);
    if (error) return { error: "The order assignment could not be cleared. Apply migration 0050 first if it has not been installed." };
  } else {
    if (!UUID.test(staffId)) return { error: "Choose a valid staff account." };
    const result = await admin.auth.admin.getUserById(staffId);
    const target = result.data.user;
    if (result.error || !target || target.app_metadata?.role !== "staff" || target.app_metadata?.staff_disabled === true) {
      return { error: "Choose an active staff account." };
    }
    const { error } = await admin.from("admin_order_assignments").upsert({
      order_id: orderId,
      assigned_staff_id: staffId,
      assigned_by: adminUser.id,
      assigned_at: new Date().toISOString(),
    }, { onConflict: "order_id" });
    if (error) return { error: "The order could not be assigned. Apply migration 0050 first if it has not been installed." };
  }

  revalidatePath("/admin/work-queue");
  revalidatePath("/admin/dashboard");
  return { error: null };
}

export async function addOrderInternalNoteAction(
  orderId: string,
  note: string,
): Promise<{ error: string | null }> {
  const user = await requireAdminOrStaff();
  if (!UUID.test(orderId)) return { error: "Choose a valid order." };
  const value = typeof note === "string" ? note.trim() : "";
  if (!value || value.length > 1500) return { error: "Enter an internal note between 1 and 1,500 characters." };

  const admin = getAdminClient();
  if (!admin) return { error: "Internal notes are unavailable." };
  const { error } = await admin.from("admin_order_internal_notes").insert({
    order_id: orderId,
    author_id: user.id,
    author_name: String(user.user_metadata?.staff_display_name ?? user.user_metadata?.full_name ?? (isStaff(user) ? "Store Staff" : "Administrator")).slice(0, 120),
    author_email: user.email ?? null,
    author_role: isStaff(user) ? "staff" : "admin",
    note: value,
  });
  if (error) return { error: "The internal note could not be saved. Apply migration 0050 first if it has not been installed." };

  await recordStaffActivity(user, {
    action: "internal_note_added",
    description: "Added an internal note to an order",
    entityType: "order",
    entityId: orderId,
    entityLabel: "Order " + orderId.slice(0, 8),
  });
  revalidatePath("/admin/work-queue");
  return { error: null };
}
