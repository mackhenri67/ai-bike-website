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
import CustomerGcashRefundDetails from "@/components/customer/GcashRefundDetails";
import ProofOfPaymentViewer from "@/components/customer/ProofOfPaymentViewer";
import ProofOfDeliveryViewer from "@/components/customer/ProofOfDeliveryViewer";
import { getOrderReturnDeadline, getReturnableOrderItems } from "@/lib/account-orders";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Order Details | LNR Cycle Center" };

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
  if (order.gcash_refund_pending) return "Refund Pending";
  switch (order.status) {
    case "shipping": return "In progress";
    case "completed": return order.fulfillment_method === "pickup" ? "Picked up" : "Delivered";
    case "cancelled": return "Cancelled";
    default: return "Processing";
  }
}

function stageLabel(stage: OrderFulfillmentStage): string {
  const labels: Record<OrderFulfillmentStage, string> = {
    order_placed: "Order placed", to_pack: "Preparing order", packing: "Packing", ready_for_dispatch: "Ready to dispatch",
    out_for_delivery: "Out for delivery", parts_preparation: "Preparing bike parts", assembly: "Bike assembly",
    quality_check: "Quality check", ready_for_pickup: "Ready for pickup", picked_up: "Picked up", delivered: "Delivered", cancelled: "Cancelled",
  };
  return labels[stage];
}

type OrderMilestone = {
  key: string;
  label: string;
  completed: boolean;
  timestamp: string | null;
};

function orderMilestones(order: OrderRow): OrderMilestone[] {
  const history = [...(order.fulfillment_history ?? [])].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  );
  const pickup = order.fulfillment_method === "pickup";
  const customBuild = Boolean(order.custom_build_id);

  // Custom bike builds include a dedicated assembly milestone. It is marked
  // complete once assembly is finished and the order reaches quality check.
  const assemblyStages: OrderFulfillmentStage[] = [
    "quality_check", "ready_for_dispatch", "out_for_delivery",
    "ready_for_pickup", "picked_up", "delivered",
  ];
  const assemblyEntry = history.find((entry) => assemblyStages.includes(entry.stage));
  const assembled =
    order.status === "completed" ||
    !!assemblyEntry ||
    assemblyStages.includes(order.fulfillment_stage as OrderFulfillmentStage);

  // Delivery orders are packed when ready for dispatch; pickup orders reach
  // the equivalent point when they are ready for collection.
  const packedStages: OrderFulfillmentStage[] = pickup
    ? ["ready_for_pickup", "picked_up", "delivered"]
    : ["ready_for_dispatch", "out_for_delivery", "delivered"];
  const packedEntry = history.find((entry) => packedStages.includes(entry.stage));
  const packed =
    order.status === "completed" ||
    !!packedEntry ||
    packedStages.includes(order.fulfillment_stage as OrderFulfillmentStage);

  const shippedStages: OrderFulfillmentStage[] = pickup
    ? ["ready_for_pickup", "picked_up", "delivered"]
    : ["out_for_delivery", "delivered"];
  const shippedEntry = history.find((entry) => shippedStages.includes(entry.stage));
  const shipped =
    order.status === "completed" ||
    !!shippedEntry ||
    shippedStages.includes(order.fulfillment_stage as OrderFulfillmentStage);

  const deliveredStages: OrderFulfillmentStage[] = pickup
    ? ["picked_up", "delivered"]
    : ["delivered"];
  const deliveredEntry = history.find((entry) => deliveredStages.includes(entry.stage));
  const delivered =
    order.status === "completed" ||
    !!deliveredEntry ||
    deliveredStages.includes(order.fulfillment_stage as OrderFulfillmentStage);
  const isCompleted = order.status === "completed";
  const completedAt = order.completed_at ?? null;

  const milestones: OrderMilestone[] = [
    { key: "placed", label: "Order Placed", completed: true, timestamp: order.created_at },
    ...(customBuild ? [{
      key: "assembly",
      label: "Order Assembled",
      completed: assembled,
      timestamp: assemblyEntry?.created_at ?? (assembled ? completedAt ?? order.updated_at : null),
    }] : []),
    {
      key: "packed",
      label: "Order Packed",
      completed: packed,
      timestamp: packedEntry?.created_at ?? (packed ? completedAt ?? order.updated_at : null),
    },
    {
      key: "shipped",
      label: pickup ? "Ready for Pickup" : "Order Shipped Out",
      completed: shipped,
      timestamp: shippedEntry?.created_at ?? (shipped ? completedAt ?? order.updated_at : null),
    },
    {
      key: "delivered",
      label: pickup ? "Picked Up" : "Order Delivered",
      completed: delivered,
      timestamp: deliveredEntry?.created_at ?? (delivered ? completedAt ?? order.updated_at : null),
    },
    {
      key: "completed",
      label: "Order Completed",
      completed: isCompleted,
      timestamp: isCompleted ? completedAt : null,
    },
  ];
  return milestones;
}
function OrderProgress({ order }: { order: OrderRow }) {
  const milestones = orderMilestones(order);
  const activeIndex = order.status === "completed"
    ? milestones.length - 1
    : order.status === "cancelled"
      ? milestones.reduce((last, step, index) => step.completed ? index : last, 0)
      : Math.max(0, milestones.findIndex((step) => !step.completed));
  const currentMilestone = milestones[Math.max(0, activeIndex)];
  const cancelledEntry = order.fulfillment_history?.find((entry) => entry.stage === "cancelled");

  return (
    <section className={styles.progressPanel} aria-labelledby="progress-title">
      <div className={styles.progressHeader}>
        <div>
          <p className={styles.eyebrow}>ORDER STATUS</p>
          <h2 id="progress-title">
            {order.gcash_refund_pending
              ? "GCash refund in progress"
              : order.status === "completed"
                ? "Order Completed"
                : order.status === "cancelled"
                  ? "This order was cancelled"
                  : currentMilestone.label}
          </h2>
          <p className={styles.progressSubcopy}>
            {order.gcash_refund_pending
              ? "Your cancellation has been submitted. LNR Cycle Center is processing your GCash refund."
              : order.status === "completed"
                ? "Your order journey is complete"
                : order.status === "cancelled"
                  ? "This order is no longer being processed"
                  : "Follow the main stages of your order below"}
          </p>
        </div>
        <span className={styles.progressCaption}>
          {order.gcash_refund_pending
            ? "Refund pending"
            : order.status === "completed"
              ? "Completed"
              : order.status === "cancelled"
                ? (cancelledEntry ? dateTime(cancelledEntry.created_at) : "Cancelled")
                : "Order progress"}
        </span>
      </div>
      {order.gcash_refund_pending ? (
        <p className={styles.cancelNotice}>Cancellation submitted · Awaiting GCash refund settlement.</p>
      ) : order.status === "cancelled" ? (
        <p className={styles.cancelNotice}>
          Cancelled{cancelledEntry ? ` · ${dateTime(cancelledEntry.created_at)}` : ""}.
        </p>
      ) : null}
      {order.gcash_refund_pending ? null : <ol className={styles.timeline} data-count={milestones.length}>
        {milestones.map((step, index) => {
          const isCurrent =
            order.status !== "completed" &&
            order.status !== "cancelled" &&
            index === activeIndex;
          return (
            <li
              key={step.key}
              className={`${styles.timelineStep} ${step.completed ? styles.timelineCompleted : ""} ${isCurrent ? styles.timelineCurrent : ""}`}
            >
              <span className={styles.timelineMarker} aria-hidden="true">
                {step.completed ? "✓" : index + 1}
              </span>
              <div className={styles.timelineCopy}>
                <strong>{step.label}</strong>
                {step.timestamp ? (
                  <time dateTime={step.timestamp}>{compactDate(step.timestamp)}</time>
                ) : step.completed ? (
                  <small>Completed</small>
                ) : (
                  <small>Upcoming</small>
                )}
                {isCurrent ? <span className={styles.currentLabel}>Current stage</span> : null}
              </div>
            </li>
          );
        })}
      </ol>}
      <div className={styles.progressFooter}>
        {order.status === "completed"
          ? <ReturnWindowNotice order={order} />
          : <p>{order.gcash_refund_pending ? "Your order is in Refunds and will move to Cancelled after LNR records the completed GCash transfer." : order.status === "cancelled" ? "Your order and payment records remain available below." : "Detailed progress updates are shown in Fulfillment Updates."}</p>}
        <OrderDetailsActions order={order} />
      </div>
    </section>
  );
}

function ReturnWindowNotice({ order }: { order: OrderRow }) {
  if (order.status !== "completed" || !order.completed_at) return null;
  const returnableItems = getReturnableOrderItems(
    order.id,
    Boolean(order.custom_build_id),
    Boolean(order.build_review),
    order.order_items ?? [],
  );
  const hasRatedPurchase = (order.order_items?.length ?? 0) > 0 && returnableItems.length === 0;
  if (hasRatedPurchase) {
    return (
      <div className={styles.returnWindowNotice} role="note">
        <span className={styles.returnWindowIcon} aria-hidden="true">✓</span>
        <p>You have submitted a rating for this purchase. Its Return / Refund option is now closed.</p>
      </div>
    );
  }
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
          <p className={styles.addressLabel}>{pickup ? "PICKUP LOCATION" : "STREET NAME, BUILDING, HOUSE NO."}</p>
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
                  <ProofOfDeliveryViewer
                    photos={order.delivery_proof.photo_paths}
                    note={order.delivery_proof.note}
                  />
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
  const statusClass = order.gcash_refund_pending ? styles.statusPending : order.status === "completed" ? styles.statusCompleted : order.status === "cancelled" ? styles.statusCancelled : order.status === "shipping" ? styles.statusShipping : styles.statusPending;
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
                <div><p className={styles.eyebrow}>PURCHASE</p><h2 id="items-title">Items in this order</h2></div>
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
                  {order.payment_method === "gcash" && (
                    order.gcash_refund_pending ||
                    (order.status === "cancelled" && (order.payment_status === "paid" || order.payment_status === "refunded"))
                  ) ? (
                    <CustomerGcashRefundDetails type="order" resourceId={order.id} reference={order.order_number} />
                  ) : null}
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
