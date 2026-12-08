"use client";

import type { OrderRow } from "@/lib/data/types";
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

export default function GcashCancellationRefundQueue({
  orders,
  canManageRefunds,
}: {
  orders: OrderRow[];
  canManageRefunds: boolean;
}) {
  const pending = orders
    .filter((order) => order.status === "cancelled" && order.gcash_refund_pending)
    .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));

  if (!pending.length) return null;

  return (
    <section className={styles.card}>
      <div className={styles.toolbar}>
        <div>
          <h2>GCash refunds awaiting settlement</h2>
          <p>
            These cancelled orders are waiting for LNR to send the GCash refund
            and upload its transfer receipt. They return to Cancelled after settlement.
          </p>
        </div>
      </div>
      {pending.length ? (
        <div className={styles.tableWrap}>
          <table>
            <thead>
              <tr>
                <th>Order / customer</th>
                <th>Items</th>
                <th>Order date</th>
                <th>Refund amount</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {pending.map((order) => (
                <tr key={order.id}>
                  <td>
                    <strong>{order.order_number}</strong>
                    <small>{order.customer_name}</small>
                    {order.customer_phone ? <small>{order.customer_phone}</small> : null}
                  </td>
                  <td>
                    {(order.order_items ?? []).map((item) => item.product_name).join(", ") || "Order items"}
                  </td>
                  <td>{date(order.created_at)}</td>
                  <td><strong>{money(Number(order.total))}</strong></td>
                  <td>
                    {canManageRefunds
                      ? <GcashRefundManager type="order" resourceId={order.id} reference={order.order_number} />
                      : <span className={styles.empty}>Admin access required</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={styles.empty}>There are no GCash cancellation refunds awaiting settlement.</p>
      )}
    </section>
  );
}
