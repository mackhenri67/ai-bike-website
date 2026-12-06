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

type CurrentProductInventory = {
  id: string;
  stock: number | null;
  product_variants?: { id: string; stock: number | null }[] | null;
};

/** Adds live stock for the exact catalog product or selected variant in each order line. */
async function attachCurrentInventoryStock(
  orders: OrderRow[],
  admin: NonNullable<ReturnType<typeof getAdminClient>>,
): Promise<OrderRow[]> {
  const productIds = Array.from(
    new Set(
      orders.flatMap((order) =>
        (order.order_items ?? [])
          .filter((item) => item.product_id && !item.is_custom_item)
          .map((item) => item.product_id as string),
      ),
    ),
  );

  if (productIds.length === 0) return orders;

  const { data, error } = await admin
    .from("products")
    .select("id, stock, product_variants(id, stock)")
    .in("id", productIds);

  // Stock is supplementary to order management. If inventory cannot be read,
  // leave the indicator unrendered rather than presenting a stale/false value.
  if (error || !data) return orders;

  const inventory = new Map(
    ((data as unknown as CurrentProductInventory[]) ?? []).map((product) => [
      product.id,
      product,
    ]),
  );

  return orders.map((order) => ({
    ...order,
    order_items: (order.order_items ?? []).map((item) => {
      if (!item.product_id || item.is_custom_item) {
        return { ...item, inventory_stock: null };
      }

      const product = inventory.get(item.product_id);
      if (!product) return { ...item, inventory_stock: null };

      const stock = item.product_variant_id
        ? product.product_variants?.find(
            (variant) => variant.id === item.product_variant_id,
          )?.stock
        : product.stock;

      return {
        ...item,
        inventory_stock:
          typeof stock === "number" && Number.isFinite(stock) ? stock : null,
      };
    }),
  }));
}

export async function listOrders(): Promise<QueryResult<OrderRow[]>> {
  const admin = getAdminClient();
  if (!admin) return { data: null, error: missingServiceRoleMessage() };

  const { data, error } = await admin
    .from("orders")
    .select(ORDER_SELECT)
    .order("created_at", { ascending: false });

  let orders: OrderRow[];

  if (error) {
    // The gcash_payments table is part of migration 0008. Until it is applied
    // to the connected project, fall back to the base query so the admin
    // Orders page keeps working (GCash verification is simply not shown).
    const { data: fallback, error: fallbackError } = await admin
      .from("orders")
      .select(ORDER_SELECT_BASE)
      .order("created_at", { ascending: false });

    if (!fallbackError) {
      orders = (fallback as OrderRow[]) ?? [];
    } else {
      // Keep the Orders page available until the fulfillment migration is applied.
      const { data: legacy, error: legacyError } = await admin
        .from("orders")
        .select(ORDER_SELECT_LEGACY)
        .order("created_at", { ascending: false });
      if (legacyError) return { data: null, error: toFriendlyDbError(legacyError) };
      orders = ((legacy as OrderRow[]) ?? []).map((order) => ({
        ...order,
        fulfillment_stage: order.status === "shipping"
          ? (order.custom_build_id ? "parts_preparation" : "to_pack")
          : order.status === "completed"
            ? "delivered"
            : order.status === "cancelled"
              ? "cancelled"
              : "order_placed",
      }));
    }
  } else {
    orders = await Promise.all(
      ((data as OrderRow[]) ?? []).map(async (order) => {
        const payments = order.gcash_payments;
        if (Array.isArray(payments))
          return {
            ...order,
            gcash_payments: await Promise.all(
              payments.map(async (payment) => ({
                ...payment,
                screenshot_url: await paymentProofUrl(payment.screenshot_url),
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
  }

  return {
    data: await attachCurrentInventoryStock(orders, admin),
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

  const { data, error } = await admin
    .from("orders")
    .select("id")
    .eq("status", "pending");

  if (error) return { data: null, error: toFriendlyDbError(error) };

  const ids = (data as { id: string }[] | null)
    ?.map((row) => row.id)
    .filter((id): id is string => typeof id === "string");

  return { data: ids ?? [], error: null };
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

  const { error } = await admin.rpc("lnr_set_order_status", {
    p_order: orderId,
    p_status: status,
    p_admin: createdBy,
    p_note: note,
  });
  return { data: null, error: error ? toFriendlyDbError(error) : null };
}
