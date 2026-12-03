import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { OrderFulfillmentStage, OrderRow } from "@/lib/data/types";
import { getUser } from "@/lib/supabase/server";
import { getCustomerByAuthUserId } from "@/lib/data/customer/customers";
import { listCustomerOrders } from "@/lib/data/customer/profile";
import CustomerHeader from "@/components/customer/CustomerHeader";
import CustomerFooter from "@/components/customer/CustomerFooter";
import AccountNav from "@/components/customer/AccountNav";
import { PRODUCT_PLACEHOLDER_SRC } from "@/components/customer/data";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Order Details | LNR Cycle Center",
};

type ProgressStep = {
  stage: OrderFulfillmentStage;
  label: string;
};

function money(value: number): string {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);
}

function dateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    dateStyle: "medium",
    timeStyle: "short",
  });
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

function statusLabel(status: OrderRow["status"]): string {
  switch (status) {
    case "shipping": return "In progress";
    case "completed": return "Delivered";
    case "cancelled": return "Cancelled";
    default: return "Processing";
  }
}

function progressSteps(order: OrderRow): ProgressStep[] {
  const placed: ProgressStep = { stage: "order_placed", label: "Order placed" };
  if (order.custom_build_id) {
    return [
      placed,
      { stage: "parts_preparation", label: "Parts preparation" },
      { stage: "assembly", label: "Bike assembly" },
      { stage: "quality_check", label: "Quality check" },
      { stage: "ready_for_dispatch", label: "Ready for dispatch" },
      { stage: "out_for_delivery", label: "Out for delivery" },
      { stage: "delivered", label: "Delivered" },
    ];
  }
  return [
    placed,
    { stage: "to_pack", label: "Preparing order" },
    { stage: "packing", label: "Packing" },
    { stage: "ready_for_dispatch", label: "Ready for dispatch" },
    { stage: "out_for_delivery", label: "Out for delivery" },
    { stage: "delivered", label: "Delivered" },
  ];
}

function OrderProgress({ order }: { order: OrderRow }) {
  const steps = progressSteps(order);
  const history = order.fulfillment_history ?? [];
  const historyByStage = new Map(history.map((entry) => [entry.stage, entry]));
  const fallbackStage: OrderFulfillmentStage =
    order.status === "completed"
      ? "delivered"
      : order.status === "cancelled"
        ? "cancelled"
        : order.status === "shipping"
          ? order.custom_build_id ? "parts_preparation" : "to_pack"
          : "order_placed";
  const currentStage = order.fulfillment_stage ?? fallbackStage;
  const currentIndex = steps.findIndex((step) => step.stage === currentStage);
  const lastRecordedIndex = steps.reduce(
    (last, step, index) => historyByStage.has(step.stage) ? index : last,
    0,
  );
  const reachedIndex =
    order.status === "completed"
      ? steps.length - 1
      : order.status === "cancelled"
        ? lastRecordedIndex
        : Math.max(currentIndex, lastRecordedIndex, 0);
  const cancelledEntry = historyByStage.get("cancelled");

  return (
    <section className={styles.panel} aria-labelledby="progress-title">
      <div className={styles.panelHeading}>
        <div>
          <p className={styles.eyebrow}>FULFILLMENT</p>
          <h2 id="progress-title">Order progress</h2>
        </div>
        <span className={styles.progressHint}>
          {order.status === "completed"
            ? "Your order has been delivered"
            : order.status === "cancelled"
              ? "This order was cancelled"
              : "Latest order updates"}
        </span>
      </div>
      {order.status === "cancelled" ? (
        <div className={styles.cancelNotice}>
          This order was cancelled{cancelledEntry ? ` on ${dateTime(cancelledEntry.created_at)}` : ""}.
        </div>
      ) : null}
      <ol className={styles.timeline} data-count={steps.length}>
        {steps.map((step, index) => {
          const entry = historyByStage.get(step.stage);
          const done =
            order.status === "completed" ||
            index < reachedIndex ||
            historyByStage.has(step.stage) ||
            step.stage === "order_placed";
          const current =
            order.status !== "completed" &&
            order.status !== "cancelled" &&
            index === reachedIndex;
          const timestamp =
            entry?.created_at ??
            (step.stage === "order_placed" ? order.created_at : null);
          return (
            <li
              key={step.stage}
              className={`${styles.timelineStep} ${done ? styles.timelineDone : ""} ${current ? styles.timelineCurrent : ""}`}
            >
              <span className={styles.timelineMarker} aria-hidden="true">
                {done ? "✓" : index + 1}
              </span>
              <div className={styles.timelineCopy}>
                <strong>{step.label}</strong>
                {timestamp ? <time dateTime={timestamp}>{dateTime(timestamp)}</time> : <small>Not yet updated</small>}
                {entry?.note ? <p>{entry.note}</p> : null}
                {current ? <span className={styles.currentLabel}>Current stage</span> : null}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function OrderItemImage({ item }: { item: NonNullable<OrderRow["order_items"]>[number] }) {
  const image =
    item.product?.product_images?.find((candidate) => candidate.is_primary)?.url ??
    item.product?.product_images?.[0]?.url ??
    PRODUCT_PLACEHOLDER_SRC;
  return <img src={image} alt="" className={styles.productImage} />;
}

function DetailRow({ label, value }: { label: string; value: string | null | undefined }) {
  return value ? (
    <div className={styles.detailRow}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  ) : null;
}

export default async function CustomerOrderDetailsPage({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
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
        <main className={styles.page}>
          <div className={styles.container}>
            <Link href="/profile?tab=orders" className={styles.backLink}>← Back to My Orders</Link>
            <section className={styles.panel}>
              <h1>Order details unavailable</h1>
              <p>We couldn&apos;t load this order right now. Please try again.</p>
            </section>
          </div>
        </main>
        <CustomerFooter />
      </>
    );
  }

  // Orders are scoped to the signed-in customer's customer_id. An order
  // belonging to another account is deliberately indistinguishable from a
  // missing order.
  const order = orders.find((candidate) => candidate.id === orderId);
  if (!order) notFound();

  const items = order.order_items ?? [];
  const statusClass =
    order.status === "completed"
      ? styles.statusCompleted
      : order.status === "cancelled"
        ? styles.statusCancelled
        : order.status === "shipping"
          ? styles.statusShipping
          : styles.statusPending;
  const reference =
    order.payment_receipt?.reference || order.payment_reference || null;

  return (
    <>
      <CustomerHeader />
      <main className={styles.page}>
        <div className={styles.container}>
          <Link href="/profile?tab=orders" className={styles.backLink}>
            <span aria-hidden="true">←</span> Back to My Orders
          </Link>

          <div className={styles.pageHeading}>
            <div>
              <p className={styles.eyebrow}>MY ACCOUNT / MY ORDERS</p>
              <h1>Order details</h1>
              <p className={styles.headingMeta}>
                Order <strong>{order.order_number}</strong>
                <span>Placed {dateTime(order.created_at)}</span>
              </p>
            </div>
            <span className={`${styles.statusPill} ${statusClass}`}>
              {statusLabel(order.status)}
            </span>
          </div>

          <AccountNav active="orders" />

          <OrderProgress order={order} />

          <div className={styles.contentGrid}>
            <div className={styles.mainColumn}>
              <section className={styles.panel} aria-labelledby="items-title">
                <div className={styles.panelHeading}>
                  <div>
                    <p className={styles.eyebrow}>PURCHASE</p>
                    <h2 id="items-title">Items in this order</h2>
                  </div>
                  <span className={styles.itemCount}>{items.length} {items.length === 1 ? "item" : "items"}</span>
                </div>
                {order.custom_build_id ? (
                  <div className={styles.buildTag}>Custom bike build</div>
                ) : null}
                {items.length ? (
                  <div className={styles.itemList}>
                    {items.map((item) => {
                      const options = [item.size, item.color]
                        .filter((value) => value && !["One Size", "Default", "Standard"].includes(value))
                        .join(" · ");
                      return (
                        <div className={styles.productRow} key={item.id}>
                          <OrderItemImage item={item} />
                          <div className={styles.productCopy}>
                            <h3>{item.product_name}</h3>
                            {options ? <p>{options}</p> : null}
                            <span>Quantity: {item.quantity}</span>
                          </div>
                          <div className={styles.productAmounts}>
                            <span>{money(Number(item.unit_price))} each</span>
                            <strong>{money(Number(item.line_total))}</strong>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className={styles.muted}>No item details were saved for this order.</p>
                )}
              </section>

              <section className={styles.panel} aria-labelledby="delivery-title">
                <div className={styles.panelHeading}>
                  <div>
                    <p className={styles.eyebrow}>SHIPPING</p>
                    <h2 id="delivery-title">Delivery information</h2>
                  </div>
                  <span className={styles.softTag}>Order recipient</span>
                </div>
                <dl className={styles.detailList}>
                  <DetailRow label="Recipient" value={order.customer_name} />
                  <DetailRow label="Phone number" value={order.customer_phone} />
                  <DetailRow label="Email address" value={order.customer_email} />
                  <DetailRow label="Delivery address" value={order.shipping_address || "Not provided"} />
                </dl>
              </section>

              {order.delivery_proof ? (
                <section className={styles.panel} aria-labelledby="proof-title">
                  <div className={styles.panelHeading}>
                    <div>
                      <p className={styles.eyebrow}>DELIVERY</p>
                      <h2 id="proof-title">Proof of delivery</h2>
                    </div>
                    <span className={styles.softTag}>Submitted by the shop</span>
                  </div>
                  {order.delivery_proof.note ? <p className={styles.proofNote}>{order.delivery_proof.note}</p> : null}
                  {order.delivery_proof.photo_paths.length ? (
                    <div className={styles.proofGrid}>
                      {order.delivery_proof.photo_paths.map((src, index) => (
                        <a href={src} target="_blank" rel="noreferrer" key={src} className={styles.proofImageLink}>
                          <img src={src} alt={`Proof of delivery ${index + 1}`} />
                          <span>Photo {index + 1}</span>
                        </a>
                      ))}
                    </div>
                  ) : (
                    <p className={styles.muted}>No delivery photos were attached.</p>
                  )}
                </section>
              ) : null}

              {order.notes ? (
                <section className={styles.panel}>
                  <p className={styles.eyebrow}>ORDER NOTE</p>
                  <p className={styles.noteText}>{order.notes}</p>
                </section>
              ) : null}
            </div>

            <aside className={styles.sideColumn}>
              <section className={styles.panel} aria-labelledby="summary-title">
                <p className={styles.eyebrow}>PAYMENT SUMMARY</p>
                <h2 id="summary-title">Order total</h2>
                <dl className={styles.summaryRows}>
                  <div><dt>Subtotal</dt><dd>{money(Number(order.subtotal))}</dd></div>
                  <div><dt>Shipping</dt><dd>{Number(order.shipping_fee) === 0 ? "Free" : money(Number(order.shipping_fee))}</dd></div>
                  {Number(order.discount) > 0 ? <div><dt>Discount</dt><dd className={styles.discountValue}>−{money(Number(order.discount))}</dd></div> : null}
                </dl>
                <div className={styles.totalRow}>
                  <span>Total paid / due</span>
                  <strong>{money(Number(order.total))}</strong>
                </div>
                <div className={styles.paymentStatusRow}>
                  <span>Payment status</span>
                  <strong>{paymentLabel(order.payment_status)}</strong>
                </div>
              </section>

              <section className={styles.panel} aria-labelledby="payment-title">
                <p className={styles.eyebrow}>PAYMENT</p>
                <h2 id="payment-title">Payment information</h2>
                <dl className={styles.detailList}>
                  <DetailRow label="Method" value={methodLabel(order.payment_method)} />
                  <DetailRow label="Reference number" value={reference} />
                  <DetailRow label="GCash sender" value={order.payment_receipt?.sender ?? null} />
                </dl>
                {order.payment_receipt?.url ? (
                  <a href={order.payment_receipt.url} target="_blank" rel="noreferrer" className={styles.receiptLink}>
                    View submitted payment receipt
                  </a>
                ) : null}
                {order.payment_status === "pending" && order.payment_method === "gcash" ? (
                  <Link href={`/gcash-payment/${encodeURIComponent(order.order_number)}`} className={styles.primaryLink}>
                    Continue GCash payment
                  </Link>
                ) : null}
              </section>
            </aside>
          </div>
        </div>
      </main>
      <CustomerFooter />
    </>
  );
}
