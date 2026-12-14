"use server";

import { revalidatePath } from "next/cache";
import { requireAdminOrStaff } from "@/lib/auth/guards";
import { listNewOrderIds, updateOrderStatus } from "@/lib/data/admin/orders";
import { reviewGcashPayment } from "@/lib/data/admin/gcash";
import type { OrderStatus } from "@/lib/data/types";
import { recordStaffActivity } from "@/lib/admin/staff-activity";

const VALID_STATUSES: OrderStatus[] = [
  "pending",
  "shipping",
  "completed",
  "cancelled",
];

export async function updateOrderStatusAction(
  orderId: string,
  status: OrderStatus,
): Promise<{ error: string | null }> {
  const user = await requireAdminOrStaff();

  if (!VALID_STATUSES.includes(status)) {
    return { error: "Invalid order status." };
  }

  const result = await updateOrderStatus(orderId, status, user.id, null);
  if (result.error) return { error: result.error };
  await recordStaffActivity(user, {
    action: "order_status_changed",
    description: `Changed order status to ${status}`,
    entityType: "order",
    entityId: orderId,
    entityLabel: `Order ${orderId.slice(0, 8)}`,
    metadata: { status },
  });

  revalidatePath("/products");
  revalidatePath("/products/[slug]", "page");
  revalidatePath("/custom-bike-builder");
  revalidatePath("/profile");
  revalidatePath("/");
  revalidatePath("/admin/orders");
  revalidatePath("/admin/dashboard");

  return { error: null };
}

export async function updateFulfillmentStageAction(
  orderId: string,
  stage: string,
  note?: string | null,
): Promise<{ error: string | null }> {
  const user = await requireAdminOrStaff();
  const allowed = ["packing", "ready_for_dispatch", "out_for_delivery", "assembly", "quality_check", "ready_for_pickup", "picked_up"];
  if (!allowed.includes(stage)) return { error: "Invalid fulfillment stage." };
  const { getAdminClient } = await import("@/lib/supabase/admin");
  const admin = getAdminClient();
  if (!admin) return { error: "Order tracking is unavailable." };
  const { error } = await admin.rpc("lnr_advance_order_fulfillment", {
    p_order: orderId, p_stage: stage, p_admin: user.id, p_note: note?.trim() || null,
  });
  if (error) return { error: error.message || "The order stage could not be updated." };
  await recordStaffActivity(user, {
    action: "order_fulfillment_stage_changed",
    description: `Updated order fulfillment stage to ${stage.replaceAll("_", " ")}`,
    entityType: "order",
    entityId: orderId,
    entityLabel: `Order ${orderId.slice(0, 8)}`,
    metadata: { stage },
  });
  revalidatePath("/admin/orders");
  revalidatePath("/profile");
  return { error: null };
}

export type ReviewGcashDecision = "paid" | "rejected";

/**
 * Server Action: returns the ids of all current "new" (pending) orders so an
 * authenticated admin's browser can render the real-time new-orders badge.
 * Only order UUIDs are returned — never customer data — so this is safe to
 * expose to the client. The NewOrdersProvider polls this every few seconds
 * and the result is shared between the sidebar badge and the dashboard card.
 */
export async function getNewOrderIds(): Promise<{
  ids: string[];
  error: string | null;
}> {
  await requireAdminOrStaff();

  const result = await listNewOrderIds();
  if (result.error) return { ids: [], error: result.error };

  return { ids: result.data ?? [], error: null };
}

/**
 * Server Action: approves or rejects a submitted GCash payment. The decision
 * is persisted to the database (gcash_payments + orders + audit history), so
 * the customer sees the updated payment status immediately.
 */
export async function reviewGcashPaymentAction(
  orderId: string,
  decision: ReviewGcashDecision,
  reason?: string | null,
): Promise<{ error: string | null }> {
  const user = await requireAdminOrStaff();

  if (decision !== "paid" && decision !== "rejected") {
    return { error: "Invalid review decision." };
  }

  const result = await reviewGcashPayment({
    orderId,
    decision,
    reviewerId: user.id,
    reason: decision === "rejected" ? reason : null,
  });
  if (result.error) return { error: result.error };
  await recordStaffActivity(user, {
    action: decision === "paid" ? "gcash_payment_approved" : "gcash_payment_rejected",
    description: decision === "paid" ? "Approved a GCash payment" : "Rejected a GCash payment",
    entityType: "order",
    entityId: orderId,
    entityLabel: `Order ${orderId.slice(0, 8)}`,
    metadata: { decision },
  });

  revalidatePath("/admin/orders");
  revalidatePath("/admin/dashboard");

  return { error: null };
}


/**
 * Confirms that a Cash / Cash on Delivery order has actually been paid.
 * This is deliberately separate from approving the order for fulfillment.
 */
export async function confirmOrderPaymentAction(
  orderId: string,
): Promise<{ error: string | null }> {
  const user = await requireAdminOrStaff();
  const { getAdminClient } = await import("@/lib/supabase/admin");
  const admin = getAdminClient();
  if (!admin) return { error: "Order payment confirmation is unavailable." };

  const { error } = await admin.rpc("lnr_confirm_order_payment", {
    p_order: orderId,
    p_user: user.id,
  });
  if (error) return { error: error.message || "Payment could not be confirmed." };

  await recordStaffActivity(user, {
    action: "order_payment_confirmed",
    description: "Confirmed Cash / Cash on Delivery payment",
    entityType: "order",
    entityId: orderId,
    entityLabel: `Order ${orderId.slice(0, 8)}`,
    metadata: { paymentStatus: "paid" },
  });

  revalidatePath("/admin/orders");
  revalidatePath("/admin/dashboard");
  revalidatePath("/profile");
  return { error: null };
}
