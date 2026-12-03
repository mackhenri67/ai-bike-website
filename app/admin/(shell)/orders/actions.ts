"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/guards";
import { listNewOrderIds, updateOrderStatus } from "@/lib/data/admin/orders";
import { reviewGcashPayment } from "@/lib/data/admin/gcash";
import type { OrderStatus } from "@/lib/data/types";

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
  const user = await requireAdmin();

  if (!VALID_STATUSES.includes(status)) {
    return { error: "Invalid order status." };
  }

  const result = await updateOrderStatus(orderId, status, user.id, null);
  if (result.error) return { error: result.error };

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
  const user = await requireAdmin();
  const allowed = ["packing", "ready_for_dispatch", "out_for_delivery", "assembly", "quality_check"];
  if (!allowed.includes(stage)) return { error: "Invalid fulfillment stage." };
  const { getAdminClient } = await import("@/lib/supabase/admin");
  const admin = getAdminClient();
  if (!admin) return { error: "Order tracking is unavailable." };
  const { error } = await admin.rpc("lnr_advance_order_fulfillment", {
    p_order: orderId, p_stage: stage, p_admin: user.id, p_note: note?.trim() || null,
  });
  if (error) return { error: error.message || "The order stage could not be updated." };
  revalidatePath("/admin/orders");
  revalidatePath("/profile");
  return { error: null };
}



/** Soft-archive an order without deleting its transaction or reporting history. */
export async function setOrderArchivedAction(orderId: string, archived: boolean): Promise<{ error: string | null }> {
  await requireAdmin();
  if (!orderId || typeof archived !== "boolean") return { error: "Invalid archive request." };
  const { getAdminClient } = await import("@/lib/supabase/admin");
  const admin = getAdminClient();
  if (!admin) return { error: "Order archive is unavailable." };
  const { error } = await admin.from("orders").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", orderId);
  if (error) return { error: error.message || "The order could not be updated." };
  revalidatePath("/admin/orders");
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
  await requireAdmin();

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
  const user = await requireAdmin();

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

  revalidatePath("/admin/orders");
  revalidatePath("/admin/dashboard");

  return { error: null };
}
