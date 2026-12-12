"use server";
import { revalidatePath } from "next/cache";
import { requireCustomer } from "@/lib/auth/guards";
import { getAdminClient } from "@/lib/supabase/admin";
import { toFriendlyDbError } from "@/lib/data/admin/errors";
import { getGcashCancellationEligibility } from "@/lib/account-orders";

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
    const { data: order, error: orderError } = await admin.from("orders")
      .select("id,order_number,total,payment_method,payment_status,status")
      .eq("id", id).eq("customer_id", customer.id).maybeSingle();
    if(orderError || !order)return {error:"The order could not be verified. It has not been cancelled. Please try again.",refundFollowUp:null};
    const { data: payment, error: paymentError } = await admin.from("gcash_payments")
      .select("status").eq("order_id", order.id).maybeSingle();
    if(paymentError)return {error:"We could not verify the GCash payment. Your order has not been cancelled. Please try again.",refundFollowUp:null};
    const eligibility=getGcashCancellationEligibility({
      paymentMethod:order.payment_method,
      orderPaymentStatus:order.payment_status,
      gcashPaymentStatus:payment?.status,
      total:Number(order.total),
    });
    if(eligibility==="refund_required"){
      if(order.status!=="pending")return {error:"This order can no longer be cancelled from your account because fulfillment has already started.",refundFollowUp:null};
      refundFollowUp={type:"order",id:order.id,reference:order.order_number};
      // Paid GCash orders never reach the direct cancellation RPC.
      return {error:null,refundFollowUp};
    }
    if(eligibility==="unverified"){
      return {error:"The GCash payment status is unclear. Your order has NOT been cancelled. Please contact LNR Cycle Center so the payment can be verified first.",refundFollowUp:null};
    }
  } else {
    const { data: registration, error: registrationError } = await admin.from("event_registrations")
      .select("id,registration_code,amount_paid,payment_method,payment_status,status,attendance_status,proof_screenshot_url")
      .eq("id", id).eq("customer_id", customer.id).maybeSingle();
    if (registrationError || !registration) {
      return { error: "The event registration could not be verified. It has not been cancelled. Please try again.", refundFollowUp: null };
    }
    if (registration.attendance_status === "completed") {
      return { error: "This ticket has already been completed at the event and can no longer be cancelled.", refundFollowUp: null };
    }
    if (registration.status === "cancelled") {
      return { error: "This event registration is already cancelled.", refundFollowUp: null };
    }
    const hasSubmittedGcashPayment = registration.payment_status === "paid" ||
      (registration.payment_status === "pending" && Boolean(registration.proof_screenshot_url));
    if (registration.payment_method === "gcash" && Number(registration.amount_paid) > 0 && hasSubmittedGcashPayment) {
      refundFollowUp = { type: "event", id: registration.id, reference: registration.registration_code };
      // Keep the registration active in Returns / Refunds until settlement.
      return { error: null, refundFollowUp };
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
