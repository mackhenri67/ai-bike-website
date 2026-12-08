"use server";
import { revalidatePath } from "next/cache";
import { requireCustomer } from "@/lib/auth/guards";
import { getAdminClient } from "@/lib/supabase/admin";
import { toFriendlyDbError } from "@/lib/data/admin/errors";

export type RefundFollowUp = { type: "order" | "event"; id: string; reference: string };
export type CancelAccountItemResult = { error: string | null; refundFollowUp?: RefundFollowUp | null };

export async function cancelAccountItem(kind: "order" | "event", id: string): Promise<CancelAccountItemResult> {
  const user = await requireCustomer();
  if ((kind !== "order" && kind !== "event") || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return { error: "Invalid cancellation reference.", refundFollowUp: null };
  const admin = getAdminClient();
  if (!admin) return { error: "The shop backend is not configured.", refundFollowUp: null };

  // Determine refund eligibility from the database before changing the status.
  // The customer list may contain stale payment fields; the linked GCash
  // verification row is the authoritative fallback.
  const { data: customer, error: customerError } = await admin.from("customers")
    .select("id").eq("auth_user_id", user.id).eq("status", "active").maybeSingle();
  if (customerError || !customer) return { error: "An active customer account is required.", refundFollowUp: null };

  let refundFollowUp: RefundFollowUp | null = null;
  if (kind === "order") {
    const { data: order } = await admin.from("orders")
      .select("id,order_number,total,payment_method,payment_status,status")
      .eq("id", id).eq("customer_id", customer.id).maybeSingle();
    const { data: payment } = order
      ? await admin.from("gcash_payments").select("status").eq("order_id", order.id).maybeSingle()
      : { data: null };
    const isPaid = order?.payment_status === "paid" || payment?.status === "paid";
    if (order && order.status === "pending" && order.payment_method === "gcash" && Number(order.total) > 0 && isPaid) {
      refundFollowUp = { type: "order", id: order.id, reference: order.order_number };
      // Keep the order active until the customer submits the refund destination.
      // The submission API performs the database cancellation transaction.
      return { error: null, refundFollowUp };
    }
  } else {
    const { data: registration } = await admin.from("event_registrations")
      .select("id,registration_code,amount_paid,payment_method,payment_status")
      .eq("id", id).eq("customer_id", customer.id).maybeSingle();
    if (registration && registration.payment_method === "gcash" && Number(registration.amount_paid) > 0 && registration.payment_status === "paid") {
      refundFollowUp = { type: "event", id: registration.id, reference: registration.registration_code };
    }
  }

  const { error } = kind === "order"
    ? await admin.rpc("lnr_cancel_customer_order", { p_order: id, p_user: user.id })
    : await admin.rpc("lnr_cancel_customer_registration", { p_registration: id, p_user: user.id });
  if (error) return { error: error.code === "PGRST202" ? "Apply migration 0014_customer_account_cancellation.sql before cancelling." : toFriendlyDbError(error), refundFollowUp: null };
  for (const path of ["/my-events", "/events", "/products", "/", "/admin/orders", "/admin/products", "/admin/registrations", "/admin/events"]) revalidatePath(path);
  revalidatePath("/my-events/[code]", "page");
  return { error: null, refundFollowUp };
}
