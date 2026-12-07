import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { OrderFulfillmentStage, OrderRow } from "@/lib/data/types";
import { getUser } from "@/lib/supabase/server";
import { getCustomerByAuthUserId } from "@/lib/data/customer/customers";
import { listCustomerOrders } from "@/lib/data/customer/profile";
import CustomerHeader from "@/components/customer/CustomerHeader";
import CustomerFooter from "@/components/customer/CustomerFooter";
import { PRODUCT_PLACEHOLDER_SRC, STORE_INFO } from "@/components/customer/data";
import OrderDetailsActions from "@/components/customer/OrderDetailsActions";
import ProofOfPaymentViewer from "@/components/customer/ProofOfPaymentViewer";
import { getOrderReturnDeadline } from "@/lib/account-orders";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Order Details | LNR Cycle Center" };

type ProgressStep = { stage: OrderFulfillmentStage; label: string };

function money(value: number): string {
  return new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: 2 }).format(Number.isFinite(value) ? value : 0);
}
function dateTime(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" });
}
function compactDate(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
function methodLabel(method: OrderRow["payment_method"]): string {
  if (method === "gcash") return "GCash";
  if (method === "cash") return "Cash";
  return "Cash on Delivery";
}
function paymentLabel(status: OrderRow["payment_status"]): string {
  switch (status) {
    case "paid": return "Paid";
    case "failed": return "Payment failed";
    case "refunded": return "Refunded";
    case "rejected": return "Payment rejected";
    default: return "Pending";
  }
}
function statusLabel(order: OrderRow): string {
  switch (order.status) {
    case "shipping": return "In progress";
    case "completed": return order.fulfillment_method === "pickup" ? "Picked up" : "Delivered";
    case "cancelled": return "Cancelled";
    default: return "Processing";
  }
}
function progressSteps(order: OrderRow): ProgressStep[] {
  const placed: ProgressStep = { stage: "order_placed", label: "Order placed" };
  if (order.fulfillment_method === "pickup") {
    const prep: ProgressStep[] = order.custom_build_id
      ? [{ stage: "parts_preparation", label: "Parts ready" }, { stage: "assembly", label: "Assembly" }, { stage: "quality_check", label: "Quality check" }]
      : [{ stage: "to_pack", label: "Preparing" }, { stage: "packing", label: "Packing" }];
    return [placed, ...prep, { stage: "ready_for_pickup", label: "Ready for pickup" }, { stage: "picked_up", label: "Picked up" }];
  }
  if (order.custom_build_id) return [placed, { stage: "parts_preparation", label: "Parts ready" }, { stage: "assembly", label: "Assembly" }, { stage: "quality_check", label: "Quality check" }, { stage: "ready_for_dispatch", label: "Ready to dispatch" }, { stage: "out_for_delivery", label: "Out for delivery" }, { stage: "delivered", label: "Delivered" }];
  return [placed, { stage: "to_pack", label: "Preparing" }, { stage: "packing", label: "Packing" }, { stage: "ready_for_dispatch", label: "Ready to dispatch" }, { stage: "out_for_delivery", label: "Out for delivery" }, { stage: "delivered", label: "Delivered" }];
}
function stageLabel(stage: OrderFulfillmentStage): string {
  const labels: Record<OrderFulfillmentStage, string> = {
    order_placed: "Order placed", to_pack: "Preparing order", packing: "Packing", ready_for_dispatch: "Ready to dispatch",
    out_for_delivery: "Out for delivery", parts_preparation: "Preparing bike parts", assembly: "Bike assembly",
    quality_check: "Quality check", ready_for_pickup: "Ready for pickup", picked_up: "Picked up", delivered: "Delivered", cancelled: "Cancelled",
  };
  return labels[stage];
}

function OrderProgress({ order }: { order: OrderRow }) {
  const steps = progressSteps(order);
  const history = order.fulfillment_history ?? [];
  const historyByStage = new Map(history.map((entry) => [entry.stage, entry]));
  const fallbackStage: OrderFulfillmentStage = order.status === "completed"
    ? (order.fulfillment_method === "pickup" ? "picked_up" : "delivered")
    : order.status === "cancelled" ? "cancelled" : order.fulfillment_stage ?? (order.status === "shipping" ? (order.custom_build_id ? "parts_preparation" : "to_pack") : "order_placed");
  const currentIndex = steps.findIndex((step) => step.stage === fallbackStage);
  const latestHistoryIndex = steps.reduce((last, step, index) => historyByStage.has(step.stage) ? index : last, 0);
  const activeIndex = order.status === "completed" ? steps.length - 1 : order.status === "cancelled" ? latestHistoryIndex : Math.max(currentIndex, latestHistoryIndex, 0);
  const activeStep = steps[activeIndex];
  const cancelledEntry = historyByStage.get("cancelled");

  return (
    <section className={styles.progressPanel} aria-labelledby="progress-title">
      <div className={styles.progressHeader}>
        <div>
          <p className={styles.eyebrow}>ORDER STATUS</p>
          <h2 id="progress-title">
            {order.status === "completed" ? (order.fulfillment_method === "pickup" ? "Your order has been picked up" : "Your order has been delivered") : order.status === "cancelled" ? "This order was cancelled" : stageLabel(activeStep.stage)}
          </h2>
          <p className={styles.progressSubcopy}>
            {order.status === "completed" ? "All fulfillment steps have been completed" : order.status === "cancelled" ? "This order is no longer being processed" : "Follow the progress of your order below"}
          </p>
        </div>
        <span className={styles.progressCaption}>
          {order.status === "completed" ? "Completed" : order.status === "cancelled" ? (cancelledEntry ? dateTime(cancelledEntry.created_at) : "Cancelled") : "Updates appear as your order moves"}
        </span>
      </div>
      {order.status === "cancelled" ? <p className={styles.cancelNotice}>Cancelled{cancelledEntry ? ` · ${dateTime(cancelledEntry.created_at)}` : ""}.</p> : null}
      <ol className={styles.timeline} data-count={steps.length}>
        {steps.map((step, index) => {
          const entry = historyByStage.get(step.stage);
          const completed = order.status === "completed" || index < activeIndex || (index === activeIndex && order.status !== "cancelled" && (historyByStage.has(step.stage) || step.stage === "order_placed"));
          const current = order.status !== "completed" && order.status !== "cancelled" && index === activeIndex;
          const timestamp = entry?.created_at ?? (step.stage === "order_placed" ? order.created_at : null);
          return (
            <li key={step.stage} className={`${styles.timelineStep} ${completed ? styles.timelineCompleted : ""} ${current ? styles.timelineCurrent : ""}`}>
              <span className={styles.timelineMarker} aria-hidden="true">{completed ? "✓" : index + 1}</span>
              <div className={styles.timelineCopy}>
                <strong>{step.label}</strong>
                {timestamp ? <time dateTime={timestamp}>{compactDate(timestamp)}</time> : <small>Upcoming</small>}
                {current ? <span className={styles.currentLabel}>Current stage</span> : null}
              </div>
            </li>
          );
        })}
      </ol>
      {activeStep && order.status !== "completed" && order.status !== "cancelled" && historyByStage.get(activeStep.stage)?.note ? <p className={styles.progressNote}>{historyByStage.get(activeStep.stage)?.note}</p> : null}
      <div className={styles.progressFooter}>
        {order.status === "completed"
          ? <ReturnWindowNotice order={order} />
          : <p>{order.status === "cancelled" ? "Your order and payment records remain available below." : "Need to make a change? Review the available order actions here."}</p>}
        <OrderDetailsActions order={order} />
      </div>
    </section>
  );
}

function ReturnWindowNotice({ order }: { order: OrderRow }) {
  if (order.status !== "completed" || !order.completed_at) return null;
  const deadline = getOrderReturnDeadline(order.completed_at);
  if (!deadline) return null;

  const expired = Date.now() >= deadline.getTime();
  const formattedDeadline = deadline.toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    dateStyle: "medium",
    timeStyle: "short",
  });

  return (
    <div className={`${styles.returnWindowNotice} ${expired ? styles.returnWindowExpired : ""}`} role="note">
      <span className={styles.returnWindowIcon} aria-hidden="true">!</span>
      <p>
        {expired ? (
          <>The 3-day Return/Refund request period ended on <strong>{formattedDeadline}</strong>. Contact LNR Cycle Center if you need assistance.</>
        ) : (
          <>Please check your product(s) and file a Return/Refund request by <strong>{formattedDeadline}</strong> if needed. Requests must be filed within 3 days (72 hours) after delivery or pickup.</>
        )}
      </p>
    </div>
  );
}

function OrderItemImage({ item }: { item: NonNullable<OrderRow["order_items"]>[number] }) {
  const image = item.product?.product_images?.find((candidate) => candidate.is_primary)?.url ?? item.product?.product_images?.[0]?.url ?? PRODUCT_PLACEHOLDER_SRC;
  return <img src={image} alt="" className={styles.productImage} />;
}
function DetailRow({ label, value }: { label: string; value: string | null | undefined }) {
  return value ? <div className={styles.detailRow}><dt>{label}</dt><dd>{value}</dd></div> : null;
}

function FulfillmentPanel({ order }: { order: OrderRow }) {
  const history = [...(order.fulfillment_history ?? [])].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  const pickup = order.fulfillment_method === "pickup";
  const finalStage: OrderFulfillmentStage = pickup ? "picked_up" : "delivered";
  const hasFinalActivity = history.some((entry) => entry.stage === finalStage);
  const activity = order.status === "completed" && !hasFinalActivity
    ? [{ stage: finalStage, created_at: order.completed_at ?? order.updated_at, note: null }, ...history]
    : history.length ? history : [{ stage: "order_placed" as const, created_at: order.created_at, note: null }];
  const address = pickup ? [STORE_INFO.name, STORE_INFO.addressLine1, STORE_INFO.addressLine2].filter(Boolean).join(" ") : order.shipping_address || "Not provided";
  return (
    <section className={styles.fulfillmentPanel} aria-labelledby="fulfillment-title">
      <div className={styles.fulfillmentHeading}>
        <div><p className={styles.eyebrow}>FULFILLMENT</p><h2 id="fulfillment-title">{pickup ? "Store pickup details" : "Delivery details"}</h2></div>
        <span className={styles.fulfillmentType}>{pickup ? "Store pickup" : "Home delivery"}</span>
      </div>
      <div className={styles.fulfillmentGrid}>
        <div className={styles.addressBlock}>
          <p className={styles.addressLabel}>{pickup ? "PICKUP LOCATION" : "DELIVERY ADDRESS"}</p>
          <strong>{order.customer_name || "Customer"}</strong>
          <p className={styles.addressText}>{address}</p>
          {order.customer_phone ? <p className={styles.addressMeta}>{order.customer_phone}</p> : null}
          {order.customer_email ? <p className={styles.addressMeta}>{order.customer_email}</p> : null}
        </div>
        <div className={styles.trackingBlock}>
          <div className={styles.trackingHeading}><h3>Fulfillment updates</h3><span>{history.length ? `${history.length} update${history.length === 1 ? "" : "s"}` : "Order received"}</span></div>
          <ol className={styles.activityList}>
            {activity.slice(0, 6).map((entry, index) => (
              <li className={styles.activityItem} key={`${entry.stage}-${entry.created_at}-${index}`}>
                <span className={styles.activityMarker} aria-hidden="true" />
                <div><strong>{stageLabel(entry.stage)}</strong><time dateTime={entry.created_at}>{dateTime(entry.created_at)}</time>{entry.note ? <p>{entry.note}</p> : null}
                {entry.stage === finalStage && order.delivery_proof && order.status === "completed" ? (
                  <details className={styles.proofDisclosure}>
                    <summary className={styles.proofButton}>View Proof of Delivery</summary>
                    <div className={styles.proofContent}>
                      <p className={styles.proofProvided}>Provided by LNR Cycle Center</p>
                      {order.delivery_proof.note ? <p className={styles.proofNote}>{order.delivery_proof.note}</p> : null}
                      {order.delivery_proof.photo_paths.length ? (
                        <div className={styles.proofGrid}>
                          {order.delivery_proof.photo_paths.map((src, photoIndex) => <a href={src} target="_blank" rel="noreferrer" key={src} className={styles.proofImageLink}><img src={src} alt={`Proof of delivery ${photoIndex + 1}`} /><span>Photo {photoIndex + 1}</span></a>)}
                        </div>
                      ) : <p className={styles.muted}>No delivery photos were attached.</p>}
                    </div>
                  </details>
                ) : null}</div>
              </li>
            ))}
          </ol>

        </div>
      </div>
    </section>
  );
}

export default async function CustomerOrderDetailsPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  const next = `/profile/orders/${encodeURIComponent(orderId)}`;
  const user = await getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  const customer = await getCustomerByAuthUserId(user.id);
  if (!customer) notFound();
  const orders = await listCustomerOrders(customer.id);
  if (!orders) {
    return (
      <>
        <CustomerHeader />
        <main className={styles.page}><div className={styles.container}>
          <Link href="/profile?tab=orders" className={styles.backLink}>← Back to My Orders</Link>
          <section className={styles.mainPanel}><h1>Order details unavailable</h1><p>We couldn’t load this order right now. Please try again.</p></section>
        </div></main>
        <CustomerFooter />
      </>
    );
  }
  // Only orders belonging to the signed-in customer can be displayed.
  const order = orders.find((candidate) => candidate.id === orderId);
  if (!order) notFound();
  const items = order.order_items ?? [];
  const statusClass = order.status === "completed" ? styles.statusCompleted : order.status === "cancelled" ? styles.statusCancelled : order.status === "shipping" ? styles.statusShipping : styles.statusPending;
  const reference = order.payment_receipt?.reference || order.payment_reference || null;

  return (
    <>
      <CustomerHeader />
      <main className={styles.page}>
        <div className={styles.container}>
          <Link href="/profile?tab=orders" className={styles.backLink}><span aria-hidden="true">←</span> My Orders</Link>
          <header className={styles.pageHeading}>
            <div className={styles.headingCopy}><p className={styles.eyebrow}>ORDER DETAILS</p><h1>{order.order_number}</h1></div>
            <div className={styles.headingRight}>
              <span className={styles.statusPill + " " + statusClass}><span className={styles.statusDot} aria-hidden="true" />{statusLabel(order)}</span>
              <p className={styles.headingMeta}>Placed {dateTime(order.created_at)}</p>
            </div>
          </header>
          <OrderProgress order={order} />
          <FulfillmentPanel order={order} />
          <div className={styles.contentGrid}>
            <section className={styles.mainPanel} aria-labelledby="items-title">
              <div className={styles.sectionHeading}>
                <div><p className={styles.eyebrow}>PURCHASE</p><h2 id="items-title">Your purchase</h2></div>
                <span className={styles.itemCount}>{items.length} {items.length === 1 ? "item" : "items"}</span>
              </div>
              {order.custom_build_id ? <span className={styles.buildTag}>Custom bike build</span> : null}
              {items.length ? (
                <div className={styles.itemList}>
                  {items.map((item) => {
                    const options = [item.size, item.color].filter((value) => value && !["One Size", "Default", "Standard"].includes(value)).join(" · ");
                    return (
                      <div className={styles.productRow} key={item.id}>
                        <OrderItemImage item={item} />
                        <div className={styles.productCopy}><h3>{item.product_name}</h3>{options ? <p>{options}</p> : null}<span>Qty {item.quantity}</span></div>
                        <div className={styles.productAmounts}><span>{money(Number(item.unit_price))} each</span><strong>{money(Number(item.line_total))}</strong></div>
                      </div>
                    );
                  })}
                </div>
              ) : <p className={styles.muted}>No item details were saved for this order.</p>}
              {order.notes ? <div className={styles.orderNote}><span>Order note</span><p>{order.notes}</p></div> : null}
            </section>
            <aside className={styles.sideColumn}>
              <section className={styles.summaryPanel} aria-labelledby="summary-title">
                <p className={styles.eyebrow}>PAYMENT SUMMARY</p><h2 id="summary-title">Order total</h2>
                <strong className={styles.grandTotal}>{money(Number(order.total))}</strong><span className={styles.totalCaption}>Total paid / due</span>
                <dl className={styles.summaryRows}>
                  <div><dt>Subtotal</dt><dd>{money(Number(order.subtotal))}</dd></div>
                  <div><dt>{order.fulfillment_method === "pickup" ? "Store pickup" : "Shipping fee"}</dt><dd>{order.fulfillment_method === "pickup" ? "No shipping fee" : Number(order.shipping_fee) === 0 ? "Free" : money(Number(order.shipping_fee))}</dd></div>
                  {Number(order.discount) > 0 ? <div><dt>Discount</dt><dd className={styles.discountValue}>−{money(Number(order.discount))}</dd></div> : null}
                </dl>
                <div className={styles.paymentSection}>
                  <div className={styles.paymentHeading}><h3>Payment details</h3><span className={order.payment_status === "paid" ? styles.paidTag : styles.paymentTag}>{paymentLabel(order.payment_status)}</span></div>
                  <dl className={styles.paymentRows}>
                    <DetailRow label="Method" value={methodLabel(order.payment_method)} />
                    <DetailRow label="Reference" value={reference} />
                    <DetailRow label="GCash sender" value={order.payment_receipt?.sender ?? null} />
                  </dl>
                  {order.payment_receipt?.url ? <ProofOfPaymentViewer src={order.payment_receipt.url} /> : null}
                  {order.payment_status === "pending" && order.payment_method === "gcash" ? <Link href={`/gcash-payment/${encodeURIComponent(order.order_number)}`} className={styles.primaryLink}>Continue GCash payment</Link> : null}
                </div>
              </section>
            </aside>
          </div>
        </div>
      </main>
      <CustomerFooter />
    </>
  );
}
