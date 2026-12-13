"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { OrderRow } from "@/lib/data/types";
import CustomerGcashRefundDetails from "@/components/customer/GcashRefundDetails";
import styles from "./OrderGcashRefundPanel.module.css";

const submittedPaymentStatuses = new Set([
  "pending",
  "pending_verification",
  "awaiting_verification",
  "submitted",
  "processing",
  "paid",
  "refunded",
  "approved",
  "verified",
  "success",
  "successful",
]);

export default function OrderGcashRefundPanel({ order }: { order: OrderRow }) {
  const router = useRouter();
  const [autoOpen, setAutoOpen] = useState(false);

  const paymentStatus = String(order.payment_status ?? "").trim().toLowerCase();
  const proofStatus = String(order.payment_receipt?.status ?? "").trim().toLowerCase();
  const hasGcashPaymentSubmission =
    order.payment_method === "gcash" &&
    Number(order.total) > 0 &&
    (order.gcash_refund_pending === true ||
      submittedPaymentStatuses.has(paymentStatus) ||
      submittedPaymentStatuses.has(proofStatus));
  const shouldShowPanel =
    hasGcashPaymentSubmission &&
    (order.status === "cancelled" || order.gcash_refund_pending === true);

  const settledPaymentStatuses = new Set([
    "paid",
    "refunded",
    "approved",
    "verified",
    "success",
    "successful",
  ]);
  const canContinueGcashPayment =
    order.payment_method === "gcash" &&
    order.status === "pending" &&
    order.gcash_refund_pending !== true &&
    Number(order.total) > 0 &&
    !settledPaymentStatuses.has(paymentStatus) &&
    (!order.payment_receipt || proofStatus === "rejected");
  const paymentContinuationHref = canContinueGcashPayment
    ? "/gcash-payment/" + encodeURIComponent(order.order_number)
    : null;

  useEffect(() => {
    const handleRefundRequest = (event: Event) => {
      const detail = (event as CustomEvent<{ orderId?: string }>).detail;
      if (detail?.orderId !== order.id) return;
      setAutoOpen(true);
      router.refresh();
    };

    window.addEventListener("lnr:order-gcash-refund-open", handleRefundRequest);
    return () => window.removeEventListener("lnr:order-gcash-refund-open", handleRefundRequest);
  }, [order.id, router]);

  if (!shouldShowPanel && !autoOpen) return null;

  const inProgress = order.gcash_refund_pending === true;
  return (
    <section className={styles.panel} aria-label="GCash refund details">
      <p className={styles.eyebrow}>{inProgress ? "REFUND IN PROGRESS" : "ORDER CANCELLED"}</p>
      <h2>{inProgress ? "GCash refund in progress" : "Your order was cancelled"}</h2>
      <p>
        {inProgress
          ? "Your order remains in Returns / Refunds while LNR verifies the payment and processes the transfer. Use the GCash Refund Details button below to review your submitted account."
          : "Your order is no longer being processed. If you paid through GCash, use the GCash Refund Details button below to provide or review the account for your refund."}
      </p>
      <div className={styles.action}>
        <CustomerGcashRefundDetails
          type="order"
          resourceId={order.id}
          reference={order.order_number}
          autoOpen={autoOpen}
          paymentContinuationHref={paymentContinuationHref}
          onSubmitted={() => router.refresh()}
          onDismiss={() => {
            setAutoOpen(false);
            router.refresh();
          }}
        />
      </div>
    </section>
  );
}
