"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { reviewGcashPaymentAction } from "@/app/admin/(shell)/orders/actions";
import { reviewRegistrationAction } from "@/app/admin/(shell)/registrations/actions";
import styles from "./GcashRefundManager.module.css";

type RefundDetails = {
  gcashName: string;
  gcashNumber: string;
  qrUrl: string | null;
  receiptUrl: string | null;
  submittedAt: string;
  receiptUploadedAt: string | null;
};
type PaymentProof = {
  senderName: string | null;
  phoneNumber: string | null;
  referenceNumber: string | null;
  screenshotUrl: string | null;
  status: string;
  rejectionReason: string | null;
};
type RefundResponse = {
  customerName: string;
  paymentStatus: string;
  details: RefundDetails | null;
  paymentProof?: PaymentProof | null;
};

export default function GcashRefundManager({ type, resourceId, reference }: {
  type: "order" | "event";
  resourceId: string;
  reference: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [qrExpanded, setQrExpanded] = useState(false);
  const [data, setData] = useState<RefundResponse | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reviewingPayment, setReviewingPayment] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [error, setError] = useState("");
  const endpoint = type === "order"
    ? `/api/admin/orders/${encodeURIComponent(resourceId)}/gcash-refund`
    : `/api/admin/events/${encodeURIComponent(resourceId)}/gcash-refund`;

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(endpoint, { cache: "no-store" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Refund details could not be loaded.");
      setData(result as RefundResponse);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Refund details could not be loaded.");
    } finally {
      setLoading(false);
    }
  };

  const show = () => {
    setOpen(true);
    setFile(null);
    setRejectReason("");
    void load();
  };

  const reviewPayment = async (decision: "paid" | "rejected") => {
    if (reviewingPayment) return;
    setReviewingPayment(true);
    setError("");
    try {
      const result = type === "order"
        ? await reviewGcashPaymentAction(resourceId, decision, decision === "rejected" ? rejectReason || null : null)
        : await reviewRegistrationAction(resourceId, decision, decision === "rejected" ? rejectReason || null : null);
      if (result.error) throw new Error(result.error);
      if (decision === "rejected") {
        setOpen(false);
        setData(null);
        router.refresh();
        return;
      }
      await load();
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The payment review could not be saved.");
    } finally {
      setReviewingPayment(false);
    }
  };

  const uploadReceipt = async () => {
    if (!file || saving || data?.paymentStatus === "pending") return;
    setSaving(true);
    setError("");
    try {
      const form = new FormData();
      form.set("file", file);
      const response = await fetch(endpoint, { method: "POST", body: form });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Refund receipt could not be uploaded.");
      setFile(null);
      await load();
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Refund receipt could not be uploaded.");
    } finally {
      setSaving(false);
    }
  };

  const paymentPending = data?.paymentStatus === "pending";

  useEffect(() => {
    if (!qrExpanded) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setQrExpanded(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [qrExpanded]);

  return (
    <>
      <button type="button" className={styles.openButton} onClick={show}>GCash Refund</button>
      {open ? (
        <div className={styles.backdrop} role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !saving && !reviewingPayment) setOpen(false);
        }}>
          <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="refund-manager-title">
            <header className={styles.header}>
              <div>
                <span className={styles.eyebrow}>GCASH {type === "order" ? "ORDER" : "REGISTRATION"} · REFUND REQUEST · {reference}</span>
                <h2 id="refund-manager-title">GCash Refund</h2>
                <p>Verify the payment first, then record the completed refund transfer.</p>
              </div>
              <button type="button" className={styles.close} onClick={() => setOpen(false)} disabled={saving || reviewingPayment} aria-label="Close">×</button>
            </header>

            {loading ? <p className={styles.state}>Loading customer refund details…</p> : null}
            {error ? <p className={styles.error} role="alert">{error}</p> : null}

            {data && !loading ? (
              <>
                <div className={styles.summary}>
                  <div><span>Customer</span><strong>{data.customerName}</strong></div>
                  <div><span>Payment status</span><strong className={data.paymentStatus === "refunded" ? styles.refunded : styles.awaiting}>
                    {data.paymentStatus === "refunded" ? "Refunded" : paymentPending ? "Pending verification" : "Paid · Awaiting refund"}
                  </strong></div>
                </div>

                {paymentPending ? (
                  <div className={styles.paymentReview}>
                    <strong>Payment approval required before refund settlement</strong>
                    {data.paymentProof ? (
                      <>
                        <div className={styles.paymentFacts}>
                          <span>GCash sender: <b>{data.paymentProof.senderName || "—"}</b></span>
                          <span>Payment number: <b>{data.paymentProof.phoneNumber || "—"}</b></span>
                          <span>Reference: <b>{data.paymentProof.referenceNumber || "—"}</b></span>
                        </div>
                        {data.paymentProof.screenshotUrl ? (
                          <a href={data.paymentProof.screenshotUrl} target="_blank" rel="noreferrer">
                            <img className={styles.paymentProof} src={data.paymentProof.screenshotUrl} alt="Customer GCash payment proof" />
                          </a>
                        ) : <p className={styles.state}>No GCash payment screenshot was attached.</p>}
                        <label className={styles.rejectField}>
                          Rejection reason (optional)
                          <textarea value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} rows={2} maxLength={500} disabled={reviewingPayment} placeholder="Explain why the payment proof is rejected" />
                        </label>
                        <div className={styles.reviewActions}>
                          <button type="button" className={styles.uploadButton} onClick={() => void reviewPayment("paid")} disabled={reviewingPayment}>{reviewingPayment ? "Saving…" : "Approve payment"}</button>
                          <button type="button" className={styles.rejectButton} onClick={() => void reviewPayment("rejected")} disabled={reviewingPayment}>Reject payment</button>
                        </div>
                      </>
                    ) : (
                      <p className={styles.state}>{type === "event"
                        ? "No payment proof is available yet. The request stays in Refunds until the submitted payment can be reviewed."
                        : "No payment proof is available yet. The request stays in Returns / Refunds until the submitted payment can be reviewed."}</p>
                    )}
                  </div>
                ) : null}

                {!data.details ? (
                  <div className={styles.empty}><strong>Waiting for customer details</strong><p>The customer refund destination details have not been saved.</p></div>
                ) : (
                  <>
                    <div className={styles.details}>
                      <div><span>GCash account name</span><strong>{data.details.gcashName}</strong></div>
                      <div><span>GCash mobile number</span><strong>{data.details.gcashNumber}</strong></div>
                    </div>
                    {data.details.qrUrl ? (
                      <div className={styles.imageBlock}>
                        <span>Customer GCash QR code</span>
                        <button
                          type="button"
                          className={styles.qrImageButton}
                          onClick={() => setQrExpanded(true)}
                          aria-label="Enlarge customer GCash QR code"
                        >
                          <img src={data.details.qrUrl} alt="Customer GCash QR code" />
                          <small>Click to enlarge QR code</small>
                        </button>
                      </div>
                    ) : <p className={styles.noQr}>No QR code supplied. Use the GCash number above.</p>}

                    {data.details.receiptUrl ? (
                      <div className={styles.receipt}>
                        <span className={styles.receiptStatus}>Refund receipt uploaded · Payment marked refunded</span>
                        <a href={data.details.receiptUrl} target="_blank" rel="noreferrer">Open receipt</a>
                        <img src={data.details.receiptUrl} alt="Uploaded GCash refund receipt" />
                      </div>
                    ) : paymentPending ? (
                      <div className={styles.empty}><strong>Awaiting payment approval</strong><p>Approve the customer payment proof above before completing the refund transfer. This record remains in {type === "event" ? "Refunds" : "Returns / Refunds"} in the meantime.</p></div>
                    ) : (
                      <div className={styles.upload}>
                        <strong>Upload sent refund receipt</strong>
                        <p>After transferring the refund to the customer, attach the screenshot of the successful GCash transfer. This marks the refund complete and moves the order or registration to Cancelled.</p>
                        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => setFile(event.target.files?.[0] ?? null)} disabled={saving} />
                        <small>PNG, JPG or WebP · up to 10 MB</small>
                        <button type="button" className={styles.uploadButton} onClick={() => void uploadReceipt()} disabled={!file || saving}>{saving ? "Uploading…" : "Upload refund receipt"}</button>
                      </div>
                    )}
                  </>
                )}
              </>
            ) : null}

            <div className={styles.footer}><button type="button" className={styles.closeButton} onClick={() => setOpen(false)} disabled={saving || reviewingPayment}>Close</button></div>
          </section>
        </div>
      ) : null}
      {open && qrExpanded && data?.details?.qrUrl ? (
        <div
          className={styles.qrLightbox}
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setQrExpanded(false);
          }}
        >
          <section className={styles.qrLightboxDialog} role="dialog" aria-modal="true" aria-label="Enlarged customer GCash QR code">
            <button
              type="button"
              className={styles.qrLightboxClose}
              onClick={() => setQrExpanded(false)}
              aria-label="Close enlarged QR code"
            >
              ×
            </button>
            <img src={data.details.qrUrl} alt="Enlarged customer GCash QR code" />
            <p>Customer GCash QR code · Scan to verify the refund destination</p>
          </section>
        </div>
      ) : null}
    </>
  );
}
