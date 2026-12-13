import type {OrderRow,EventRegistrationRow,EventRow} from "./data/types";
export const ACCOUNT_ORDER_FILTERS=[
 ["all","All orders"],["pending","Processing"],["shipping","Shipping"],
 ["completed","Delivered"],["returns","Returns / refunds"],["cancelled","Cancelled"],
] as const;
export type AccountOrderFilter=typeof ACCOUNT_ORDER_FILTERS[number][0];

/** Return only line items whose own delivered purchase has not already been rated. */
export function getReturnableOrderItems<T extends { product_review?: { order_id: string } | null }>(
 orderId: string,
 isCustomBuild: boolean,
 buildReviewSubmitted: boolean,
 items: T[],
): T[] {
 if (isCustomBuild) return buildReviewSubmitted ? [] : items;
 return items.filter((item) => item.product_review?.order_id !== orderId);
}

export function filterAccountOrders(orders:OrderRow[],filter:AccountOrderFilter,returnOrderIds:string[],query=""){
 const returned=new Set(returnOrderIds);const term=query.trim().toLowerCase();
 return orders.filter(order=>{
  const matchesFilter=filter==="all"||
   (filter==="returns"?returned.has(order.id)||order.gcash_refund_pending===true:
    filter==="cancelled"?order.status==="cancelled"&&!order.gcash_refund_pending:
    !order.gcash_refund_pending && order.status===filter);
  const matchesQuery=!term||order.order_number.toLowerCase().includes(term)||order.order_items?.some(item=>item.product_name.toLowerCase().includes(term));
  return matchesFilter&&matchesQuery;
 });
}

export const ACCOUNT_EVENT_FILTERS=[["all","All"],["pending","Pending"],["paid","Paid"],["completed","Completed"],["returns","Refunds"],["cancelled","Cancelled"]] as const;
export type AccountEventFilter=typeof ACCOUNT_EVENT_FILTERS[number][0];
export function filterAccountEvents<T extends Pick<EventRegistrationRow,"status"|"payment_status"|"attendance_status"|"gcash_refund_pending">>(registrations:T[],filter:AccountEventFilter):T[]{
 return registrations.filter(reg=>{
  if(filter==="all")return true;
  if(filter==="returns")return reg.gcash_refund_pending===true;
  if(filter==="cancelled")return reg.status==="cancelled"&&!reg.gcash_refund_pending;
  if(reg.status==="cancelled"||reg.gcash_refund_pending)return false;
  if(filter==="completed")return reg.attendance_status==="completed";
  if(filter==="paid")return reg.payment_status==="paid" && reg.attendance_status!=="completed";
  return reg.payment_status!=="paid";
 });
}


export type GcashCancellationEligibility = "refund_required" | "unpaid" | "unverified" | "not_gcash";
export function getGcashCancellationEligibility(input: {
 paymentMethod: string | null | undefined;
 orderPaymentStatus: string | null | undefined;
 gcashPaymentStatus: string | null | undefined;
 total: number;
}): GcashCancellationEligibility {
 const method=String(input.paymentMethod??"").trim().toLowerCase();
 if(method!=="gcash" || !Number.isFinite(input.total) || input.total<=0)return "not_gcash";
 const orderStatus=String(input.orderPaymentStatus??"").trim().toLowerCase();
 const paymentStatus=String(input.gcashPaymentStatus??"").trim().toLowerCase();
 const paidStatuses=new Set(["paid","refunded","approved","verified","success","successful"]);
 const submittedStatuses=new Set(["pending","pending_verification","awaiting_verification","submitted","processing"]);
 const failedStatuses=new Set(["failed","rejected","unpaid"]);
 if(paidStatuses.has(orderStatus)||paidStatuses.has(paymentStatus))return "refund_required";
 // The linked payment row is the evidence that a GCash proof was submitted.
 // A generic pending order payment status alone is not enough to open a refund.
 if(failedStatuses.has(paymentStatus)||failedStatuses.has(orderStatus))return "unpaid";
 if(submittedStatuses.has(paymentStatus))return "refund_required";
 return "unverified";
}

/** In-progress return/refund requests block ratings; rejected or customer-cancelled requests unlock them. */
export function isReturnRequestBlockingRating(status: string): boolean {
 const normalized = status.trim().toLowerCase();
 return normalized.length > 0 && !["rejected", "cancelled"].includes(normalized);
}

/** Customers may cancel only a pending request while the original 72-hour return window is open. */
export function canCancelCustomerReturnRequest(status: string, returnWindowOpen: boolean): boolean {
 return status === "pending" && returnWindowOpen;
}

/** Product reviews are available after delivery or after a cancellation refund is fully settled. */
export function canReviewOrderProducts(order: Pick<OrderRow, "status" | "payment_status" | "gcash_refund_pending"> & { hasReturnRequest?: boolean }): boolean {
 // Ratings are available only after delivery/pickup. Active and successfully
 // refunded returns both block rating permanently for that purchase.
 return order.status === "completed" && order.payment_status !== "refunded" &&
  order.gcash_refund_pending !== true && order.hasReturnRequest !== true;
}

/** A customer may cancel only before fulfillment work has started. */
export function canCancelCustomerOrder(order: Pick<OrderRow, "status" | "fulfillment_stage" | "gcash_refund_pending">): boolean {
 const stage = order.fulfillment_stage ?? "order_placed";
 return order.status === "pending" && stage === "order_placed" && order.gcash_refund_pending !== true;
}


/** The customer return/refund deadline is exactly 72 hours after delivery or pickup completion. */
export function getOrderReturnDeadline(completedAt: string | null | undefined): Date | null {
 if (!completedAt) return null;
 const completedTimestamp = Date.parse(completedAt);
 if (!Number.isFinite(completedTimestamp)) return null;
 return new Date(completedTimestamp + 72 * 60 * 60 * 1000);
}

/** Return/refund requests are allowed only during the exact 72 hours after order completion. */
export function isOrderWithinReturnWindow(
 order: Pick<OrderRow, "status" | "completed_at">,
 now = Date.now(),
): boolean {
 if (order.status !== "completed" || !order.completed_at) return false;
 const completedAt = Date.parse(order.completed_at);
 const deadline = getOrderReturnDeadline(order.completed_at);
 return Number.isFinite(completedAt) && !!deadline && now >= completedAt && now < deadline.getTime();
}


/** Completed event attendance is final and cannot be cancelled by customers or staff. */
export function canCancelEventRegistration(
  registration: Pick<EventRegistrationRow, "status" | "attendance_status" | "gcash_refund_pending">,
): boolean {
  return registration.status === "registered" && registration.attendance_status !== "completed" && registration.gcash_refund_pending !== true;
}

/** A paid event ticket remains in Paid until admin QR or manual check-in is recorded. */
export function isPaidEventTicketAwaitingCheckIn(
  registration: Pick<EventRegistrationRow, "status" | "payment_status" | "attendance_status" | "gcash_refund_pending">,
): boolean {
  return registration.status === "registered"
    && registration.payment_status === "paid"
    && registration.attendance_status !== "completed"
    && registration.gcash_refund_pending !== true;
}

/** Event announcements are visible only to paid, active registrations while the event is still ongoing/upcoming. */
export function canViewEventAnnouncements(
  registration: Pick<EventRegistrationRow, "status" | "payment_status" | "gcash_refund_pending"> & {
    event?: Pick<EventRow, "status" | "event_date" | "end_date"> | null;
  },
  now = Date.now(),
): boolean {
  if (registration.status !== "registered" || registration.payment_status !== "paid" || registration.gcash_refund_pending === true) return false;
  const event = registration.event;
  if (!event || event.status === "cancelled") return false;

  // Date-only event dates are treated as running through the end of that day.
  const endValue = event.end_date || event.event_date;
  if (!endValue) return false;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(endValue);
  const parsedEnd = Date.parse(dateOnly ? `${endValue}T23:59:59+08:00` : endValue);
  if (!Number.isFinite(parsedEnd)) return false;
  const eventEnd = event.end_date || dateOnly ? parsedEnd : parsedEnd + 24 * 60 * 60 * 1000;
  return now <= eventEnd;
}
