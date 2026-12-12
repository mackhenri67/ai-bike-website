import "server-only";
import { paymentProofUrl } from "@/lib/storage/proofs";
import { getAdminClient } from "@/lib/supabase/admin";
import {
  type OrderRow,
  type OrderStatus,
  type QueryResult,
} from "@/lib/data/types";
import { missingServiceRoleMessage, toFriendlyDbError } from "./errors";

const ORDER_SELECT = `
  id, order_number, customer_id, customer_name, customer_email, customer_phone,
  shipping_address, shipping_latitude, shipping_longitude,
  subtotal, shipping_fee, discount, total,
  payment_method, payment_status, status, fulfillment_stage, fulfillment_method, payment_reference, notes,
  created_at, updated_at, custom_build_id, sale_channel, recorded_by,
  order_items(id, product_id, product_variant_id, product_name, size, color,
              unit_price, quantity, line_total, is_custom_item),
  gcash_payments(id, order_id, sender_name, phone_number, reference_number,
                 screenshot_url, status, rejection_reason, created_at,
                 reviewed_at, reviewed_by)
`;

/** Base select without the GCash embed (fallback before migration 0008). */
const ORDER_SELECT_BASE = `
  id, order_number, customer_id, customer_name, customer_email, customer_phone,
  shipping_address, shipping_latitude, shipping_longitude,
  subtotal, shipping_fee, discount, total,
  payment_method, payment_status, status, fulfillment_stage, payment_reference, notes,
  created_at, updated_at, custom_build_id, sale_channel, recorded_by,
  order_items(id, product_id, product_variant_id, product_name, size, color,
              unit_price, quantity, line_total, is_custom_item)
`;

const ORDER_SELECT_LEGACY = `
  id, order_number, customer_id, customer_name, customer_email, customer_phone,
  shipping_address, shipping_latitude, shipping_longitude,
  subtotal, shipping_fee, discount, total,
  payment_method, payment_status, status, payment_reference, notes,
  created_at, updated_at, custom_build_id, sale_channel, recorded_by,
  order_items(id, product_id, product_variant_id, product_name, size, color,
              unit_price, quantity, line_total, is_custom_item)
`;

async function withPendingGcashRefunds(
  admin: NonNullable<ReturnType<typeof getAdminClient>>,
  orders: OrderRow[],
): Promise<OrderRow[]> {
  if (!orders.length) return orders;
  const { data, error } = await admin.from("order_gcash_refund_details")
    .select("order_id,refund_receipt_path,submitted_at")
    .in("order_id", orders.map((order) => order.id));
  if (error) return orders.map((order) => ({
    ...order,
    gcash_refund_pending: false,
    gcash_refund_submitted_at: null,
    gcash_refund_queue_error: true,
  }));
  const pendingRefundSubmissions = new Map((data ?? [])
    .filter((row) => !row.refund_receipt_path)
    .map((row) => [row.order_id, row.submitted_at] as const));

  return orders.map((order) => {
    const rawPayment = order.gcash_payments;
    const payments = Array.isArray(rawPayment)
      ? rawPayment
      : rawPayment
        ? [rawPayment]
        : [];
    return {
      ...order,
      // A submitted GCash refund stays in Returns / Refunds while payment
      // verification or transfer settlement is pending. Rejected proofs are
      // not refundable and therefore leave this temporary queue.
      gcash_refund_pending:
        (order.status === "pending" || order.status === "cancelled") &&
        order.payment_method === "gcash" && Number(order.total) > 0 &&
        !["rejected", "failed"].includes(String(order.payment_status).toLowerCase()) &&
        !payments.some((payment) => payment.status === "rejected") &&
        pendingRefundSubmissions.has(order.id),
      gcash_refund_submitted_at: pendingRefundSubmissions.get(order.id) ?? null,
    };
  });
}

export async function listOrders(): Promise<QueryResult<OrderRow[]>> {
  const admin = getAdminClient();
  if (!admin) return { data: null, error: missingServiceRoleMessage() };

  const { data, error } = await admin
    .from("orders")
    .select(ORDER_SELECT)
    .order("created_at", { ascending: false });

  if (error) {
    // The gcash_payments table is part of migration 0008. Until it is applied
    // to the connected project, fall back to the base query so the admin
    // Orders page keeps working (GCash verification is simply not shown).
    const { data: fallback, error: fallbackError } = await admin
      .from("orders")
      .select(ORDER_SELECT_BASE)
      .order("created_at", { ascending: false });

    if (!fallbackError) return {
      data: await withPendingGcashRefunds(admin, (fallback as OrderRow[]) ?? []),
      error: null,
    };
    // Keep the Orders page available until the fulfillment migration is applied.
    const { data: legacy, error: legacyError } = await admin
      .from("orders")
      .select(ORDER_SELECT_LEGACY)
      .order("created_at", { ascending: false });
    if (legacyError) return { data: null, error: toFriendlyDbError(legacyError) };
    const legacyOrders = ((legacy as OrderRow[]) ?? []).map((order) => ({
      ...order,
      fulfillment_stage: (order.status === "shipping" ? (order.custom_build_id ? "parts_preparation" : "to_pack") : order.status === "completed" ? "delivered" : order.status === "cancelled" ? "cancelled" : "order_placed") as OrderRow["fulfillment_stage"],
    }));
    return { data: await withPendingGcashRefunds(admin, legacyOrders), error: null };
  }

  const enrichedOrders = await Promise.all(
      ((data as OrderRow[]) ?? []).map(async (order) => {
        const payments = order.gcash_payments;
        if (Array.isArray(payments))
          return {
            ...order,
            gcash_payments: await Promise.all(
              payments.map(async (p) => ({
                ...p,
                screenshot_url: await paymentProofUrl(p.screenshot_url),
              })),
            ),
          };
        if (payments)
          return {
            ...order,
            gcash_payments: {
              ...payments,
              screenshot_url: await paymentProofUrl(payments.screenshot_url),
            },
          };
        return order;
      }),
    );
  return {
    data: await withPendingGcashRefunds(admin, enrichedOrders),
    error: null,
  };
}

/**
 * Returns the id of every "new" order — defined the same way as the
 * dashboard's New Orders card: orders still in the `pending` status.
 *
 * Only the UUIDs are returned (never customer/PII), so this is safe to
 * surface to an authenticated admin's browser. It powers the real-time
 * "new orders" badge that is synchronized between the Admin sidebar and the
 * dashboard New Orders card.
 */
export async function listNewOrderIds(): Promise<QueryResult<string[]>> {
  const admin = getAdminClient();
  if (!admin) return { data: null, error: missingServiceRoleMessage() };

  const [pendingResult, refundResult] = await Promise.all([
    admin.from("orders").select("id").eq("status", "pending"),
    admin.from("order_gcash_refund_details").select("order_id").is("refund_receipt_path", null),
  ]);
  if (pendingResult.error) return { data: null, error: toFriendlyDbError(pendingResult.error) };
  const refundIdSet = new Set<string>((refundResult.data ?? []).map((row) => row.order_id as string));
  const ids = new Set<string>((pendingResult.data ?? [])
    .map((row) => row.id as string)
    .filter((id) => !refundIdSet.has(id))
    .map((id) => "order:" + id));
  if (!refundResult.error) {
    const refundIds = [...refundIdSet];
    if (refundIds.length) {
      const related = await admin.from("orders").select("id,status,payment_method,payment_status")
        .in("id", refundIds).in("status", ["pending", "cancelled"]).eq("payment_method", "gcash");
      for (const order of related.data ?? []) {
        if (!["rejected", "failed"].includes(String(order.payment_status).toLowerCase())) ids.add("refund:" + String(order.id));
      }
    }
  }
  return { data: [...ids], error: null };
}

/**
 * Updates an order's status and records the change in the audit trail.
 * `createdBy` is the authenticated admin user id (auth.users), when available.
 */
export async function updateOrderStatus(
  orderId: string,
  status: OrderStatus,
  createdBy: string | null,
  note: string | null,
): Promise<QueryResult<null>> {
  const admin = getAdminClient();
  if (!admin) return { data: null, error: missingServiceRoleMessage() };
  if (status === "cancelled") {
    const { data: order, error: orderError } = await admin.from("orders")
      .select("payment_method").eq("id", orderId).maybeSingle();
    if (orderError) return { data: null, error: toFriendlyDbError(orderError) };
    if (order?.payment_method === "gcash") {
      const { data: refund, error: refundError } = await admin.from("order_gcash_refund_details")
        .select("id,refund_receipt_path").eq("order_id", orderId).maybeSingle();
      if (refundError) return { data: null, error: toFriendlyDbError(refundError) };
      if (refund && !refund.refund_receipt_path) {
        return { data: null, error: "This order has a pending GCash refund request. Complete the transfer and upload its receipt before marking the order Cancelled." };
      }
    }
  }

  const { error } = await admin.rpc("lnr_set_order_status", {
    p_order: orderId,
    p_status: status,
    p_admin: createdBy,
    p_note: note,
  });
  return { data: null, error: error ? toFriendlyDbError(error) : null };
}
