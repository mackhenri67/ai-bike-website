"use client";

import { Fragment } from "react";
import type { OrderRow } from "@/lib/data/types";
import { orderDay, orderDateLabel } from "@/lib/order-management";
import GcashRefundManager from "@/components/admin/GcashRefundManager";
import styles from "../returns/ReturnsManager.module.css";

function money(value: number) {
  return new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(Number(value) || 0);
}

function date(value: string) {
  return new Date(value).toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function submissionTimestamp(order: OrderRow) {
  const value = order.gcash_refund_submitted_at;
  if (!value) return 0;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

export default function GcashCancellationRefundQueue({
  orders,
  canManageRefunds,
}: {
  orders: OrderRow[];
  canManageRefunds: boolean;
}) {
  const pending = orders
    .filter((order) => order.gcash_refund_pending === true)
    .sort((a, b) => submissionTimestamp(b) - submissionTimestamp(a));

  const countsByDay = pending.reduce((counts, order) => {
    const day = order.gcash_refund_submitted_at ? orderDay(order.gcash_refund_submitted_at) : "unknown";
    counts.set(day, (counts.get(day) ?? 0) + 1);
    return counts;
  }, new Map<string, number>());

  return (
    <div className={styles.queueSection}>
      <div className={styles.queueHeading}>
        <div>
          <h3>GCash Cancellation Refunds</h3>
          <p>
            Customer-cancelled GCash orders remain here while payment verification or refund transfer is pending. An order moves to Cancelled only after the admin records the transfer receipt. <strong>{pending.length} awaiting settlement</strong>.
          </p>
        </div>
      </div>
      <div className={styles.tableWrap}>
        <table>
          <thead>
            <tr>
              <th>Order / customer</th>
              <th>Items</th>
              <th>Details submitted</th>
              <th>Refund amount</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {orders.some((order) => order.gcash_refund_queue_error) ? (
              <tr><td colSpan={5} className={styles.empty}>GCash refund details could not be loaded. Check migration 0052_gcash_cancellation_refunds.sql and refresh this page.</td></tr>
            ) : !pending.length ? (
              <tr><td colSpan={5} className={styles.empty}>No GCash refund requests are awaiting settlement. New requests appear here as soon as the customer submits details, including while payment verification is pending.</td></tr>
            ) : null}
            {pending.map((order, index) => {
              const submittedAt = order.gcash_refund_submitted_at ?? null;
              const day = submittedAt ? orderDay(submittedAt) : "unknown";
              const previous = pending[index - 1];
              const previousDay = previous?.gcash_refund_submitted_at
                ? orderDay(previous.gcash_refund_submitted_at)
                : "unknown";

              return (
                <Fragment key={order.id}>
                  {index === 0 || day !== previousDay ? (
                    <tr className={styles.dateSection}>
                      <th colSpan={5} scope="rowgroup">
                        <div className={styles.dateHeadingContent}>
                          <span>{submittedAt ? orderDateLabel(submittedAt) : "Submission date unavailable"}</span>
                          <span className={styles.dateHeadingCount}>{countsByDay.get(day) ?? 1} {(countsByDay.get(day) ?? 1) === 1 ? "refund" : "refunds"}</span>
                        </div>
                      </th>
                    </tr>
                  ) : null}
                  <tr>
                    <td>
                      <strong>{order.order_number}</strong>
                      <small>{order.customer_name}</small>
                      {order.customer_phone ? <small>{order.customer_phone}</small> : null}
                    </td>
                    <td>
                      {(order.order_items ?? []).map((item) => item.product_name).join(", ") || "Order items"}
                    </td>
                    <td>{submittedAt ? date(submittedAt) : "—"}</td>
                    <td><strong>{money(Number(order.total))}</strong></td>
                    <td>
                      {canManageRefunds
                        ? <GcashRefundManager type="order" resourceId={order.id} reference={order.order_number} />
                        : <span className={styles.empty}>Admin access required</span>}
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
