import "server-only";
import { paymentProofUrl } from "@/lib/storage/proofs";
import { createClient } from "@/lib/supabase/server";
import { getAdminClient } from "@/lib/supabase/admin";
import type { CustomerRow, OrderRow } from "@/lib/data/types";
import { getCustomerByAuthUserId } from "./customers";
import { getCustomerDefaultLocation } from "./locations";
import { listCustomerBuildReviews } from "./build-reviews";
import { listCustomerProductReviews } from "./product-reviews";
import type { CustomerLocation } from "./types";

const ORDER_SELECT = `
  id, order_number, customer_id, customer_name, customer_email, customer_phone,
  custom_build_id, completed_at, shipping_address, subtotal, shipping_fee, discount, total,
  payment_method, payment_status, status, fulfillment_stage, fulfillment_method, payment_reference, notes,
  created_at, updated_at,
  gcash_payments(screenshot_url,sender_name,reference_number,status),
  delivery_proof:order_delivery_proofs(note,photo_paths),
  fulfillment_history:order_fulfillment_history(id,order_id,stage,note,created_by,created_at),
  order_items(id, product_id, product_variant_id, product_name, size, color,
              unit_price, quantity, line_total, product:products(product_images(url,is_primary,sort_order)))
`;

const ORDER_SELECT_LEGACY = `
  id, order_number, customer_id, customer_name, customer_email, customer_phone,
  custom_build_id, completed_at, shipping_address, subtotal, shipping_fee, discount, total,
  payment_method, payment_status, status, payment_reference, notes,
  created_at, updated_at,
  gcash_payments(screenshot_url,sender_name,reference_number,status),
  delivery_proof:order_delivery_proofs(note,photo_paths),
  order_items(id, product_id, product_variant_id, product_name, size, color,
              unit_price, quantity, line_total, product:products(product_images(url,is_primary,sort_order)))
`;

export type CustomerProfile = {
  customer: CustomerRow;
  location: CustomerLocation | null;
  orders: OrderRow[];
};

/**
 * Loads everything the profile / checkout pages need for one customer:
 * directory row, saved location and their order history (RLS scoped reads).
 */
export async function getCustomerProfile(
  authUserId: string
): Promise<CustomerProfile | null> {
  const customer = await getCustomerByAuthUserId(authUserId);
  if (!customer) return null;

  const [location, orders] = await Promise.all([
    getCustomerDefaultLocation(customer.id),
    listCustomerOrders(customer.id),
  ]);

  return { customer, location, orders: orders ?? [] };
}

/** The customer's own orders, newest first. `null` when the DB is unreachable. */
export async function listCustomerOrders(
  customerId: string
): Promise<OrderRow[] | null> {
  const supabase = await createClient();
  if (!supabase) return null;

  let data: unknown[] | null = null;
  const primary = await supabase
    .from("orders")
    .select(ORDER_SELECT)
    .eq("customer_id", customerId)
    .order("created_at", { ascending: false });
  if (!primary.error && primary.data) {
    data = primary.data as unknown[];
  } else {
    // Allow the profile to keep working during rollout before migration 0035 is applied.
    const fallback = await supabase
      .from("orders")
      .select(ORDER_SELECT_LEGACY)
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false });
    if (fallback.error || !fallback.data) return null;
    data = fallback.data as unknown[];
  }
  if (!data) return null;
  const orderRows = data as unknown as OrderRow[];
  const refundPendingIds = new Set<string>();
  const admin = getAdminClient();
  if (admin && orderRows.length) {
    const { data: refundRows } = await admin.from("order_gcash_refund_details")
      .select("order_id,refund_receipt_path")
      .in("order_id", orderRows.map((order) => order.id));
    const eligibleIds = new Set(orderRows.filter((order) =>
      !["rejected", "failed"].includes(String(order.payment_status).toLowerCase())
    ).map((order) => order.id));
    for (const row of refundRows ?? []) {
      if (!row.refund_receipt_path && eligibleIds.has(row.order_id)) refundPendingIds.add(row.order_id);
    }
  }
  const [reviewsByOrder, reviewsByProduct] = await Promise.all([
    listCustomerBuildReviews(customerId),
    listCustomerProductReviews(customerId),
  ]);
  return Promise.all(orderRows.map(async (order) => {
    const payment = Array.isArray(order.gcash_payments) ? order.gcash_payments[0] : order.gcash_payments;
    const url = payment?.screenshot_url ? await paymentProofUrl(payment.screenshot_url) : null;
    return {
      ...order,
      gcash_refund_pending: refundPendingIds.has(order.id),
      custom_build_id: order.custom_build_id ?? null,
      fulfillment_stage: order.fulfillment_stage ?? (order.status === "shipping" ? (order.custom_build_id ? "parts_preparation" : "to_pack") : order.status === "completed" ? (order.fulfillment_method === "pickup" ? "picked_up" : "delivered") : order.status === "cancelled" ? "cancelled" : "order_placed"),
      fulfillment_method: order.fulfillment_method ?? "delivery",
      fulfillment_history: order.fulfillment_history ?? [],
      build_review: reviewsByOrder.get(order.id) ?? null,
      order_items: (order.order_items ?? []).map((item) => ({
        ...item,
        product_review: item.product_id ? reviewsByProduct.get(item.product_id) ?? null : null,
      })),
      gcash_payments: undefined,
      payment_status: payment?.status === "paid" && order.payment_status !== "refunded" ? "paid" : order.payment_status,
      payment_receipt: payment ? { url: url || null, sender: payment.sender_name, reference: payment.reference_number, status: payment.status } : null,
      delivery_proof: await (async () => {
        const raw = (order as OrderRow & { delivery_proof?: { note: string | null; photo_paths: string[] }[] | { note: string | null; photo_paths: string[] } | null }).delivery_proof;
        const proof = Array.isArray(raw) ? raw[0] : raw;
        if (!proof) return null;
        const photos = await Promise.all((proof.photo_paths ?? []).map((path) => paymentProofUrl(path)));
        return { note: proof.note, photo_paths: photos.filter(Boolean) };
      })(),
    };
  }));
}
