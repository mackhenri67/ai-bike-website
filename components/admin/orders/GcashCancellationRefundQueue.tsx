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

  return (
    <section className={styles.card}>
      <div className={styles.toolbar}>
        <div>
          <h2>GCash refunds awaiting settlement</h2>
          <p>
            This combined queue is independent of the All / Custom Bikes selector and the return-request status filter below. It lists customer-submitted GCash refund requests while payment verification or transfer settlement is pending. Orders move to Cancelled only after the transfer receipt is recorded. ({pending.length} awaiting settlement).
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
                        {submittedAt ? orderDateLabel(submittedAt) : "Submission date unavailable"}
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
    </section>
  );
}
