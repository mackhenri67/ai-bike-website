"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import styles from "./GcashRefundDetails.module.css";

type RefundDetails = {
  gcashName: string;
  gcashNumber: string;
  qrUrl: string | null;
  receiptUrl: string | null;
  submittedAt: string;
  receiptUploadedAt: string | null;
};
type RefundDetailsResponse = { details: RefundDetails | null; cancellationRequired?: boolean };

function formatSubmittedAt(value: string) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Submission date unavailable";
  return parsed.toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function CustomerGcashRefundDetails({
  type,
  resourceId,
  reference,
  autoOpen = false,
  paymentContinuationHref,
  onDismiss,
  onSubmitted,
}: {
  type: "order" | "event";
  resourceId: string;
  reference: string;
  autoOpen?: boolean;
  paymentContinuationHref?: string | null;
  onDismiss?: () => void;
  onSubmitted?: () => void;
}) {
  const [open, setOpen] = useState(autoOpen);
  const [details, setDetails] = useState<RefundDetails | null>(null);
  const [cancellationRequired, setCancellationRequired] = useState(false);
  const [name, setName] = useState("");
  const [number, setNumber] = useState("");
  const [qrFile, setQrFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const endpoint = type === "order"
    ? `/api/profile/orders/${encodeURIComponent(resourceId)}/gcash-refund`
    : `/api/profile/events/${encodeURIComponent(resourceId)}/gcash-refund`;

  useEffect(() => { if (autoOpen) setOpen(true); }, [autoOpen]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError("");
    fetch(endpoint, { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "GCash refund details could not be loaded.");
        if (!active) return;
        const payload = result as RefundDetailsResponse;
        const next = payload.details;
        setCancellationRequired(Boolean(payload.cancellationRequired));
        setDetails(next);
        if (!next) {
          setName("");
          setNumber("");
        }
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : "GCash refund details could not be loaded.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, endpoint]);

  const close = () => { setOpen(false); onDismiss?.(); };

  const saveDetails = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || details) return;
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const form = new FormData();
      form.set("gcashName", name.trim());
      form.set("gcashNumber", number.trim());
      if (qrFile) form.set("qrFile", qrFile);

      const response = await fetch(endpoint, { method: "POST", body: form });
      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        // A second tab or a concurrent request may already have submitted the
        // details. Refresh the saved record so this window switches to read-only.
        if (response.status === 409) {
          const current = await fetch(endpoint, { cache: "no-store" });
          const currentPayload = await current.json().catch(() => ({})) as RefundDetailsResponse;
          if (current.ok && currentPayload.details) {
            setDetails(currentPayload.details);
            setCancellationRequired(Boolean(currentPayload.cancellationRequired));
          }
        }
        throw new Error(result.error || "Your GCash details could not be saved.");
      }

      setQrFile(null);
      setSuccess(type === "event" ? "Your GCash refund request has been submitted. It will remain in Refunds while LNR verifies the payment and processes the transfer. It will move to Cancelled only after the refund receipt is recorded." : "Your GCash refund request has been submitted. It will remain in Returns / Refunds while LNR verifies the payment and processes the transfer. It will move to Cancelled only after the refund receipt is recorded.");

      // Lock the customer form immediately after the API accepts its one
      // permitted submission, even if the follow-up refresh is temporarily unavailable.
      setDetails({
        gcashName: name.trim(),
        gcashNumber: number.trim(),
        qrUrl: null,
        receiptUrl: null,
        submittedAt: new Date().toISOString(),
        receiptUploadedAt: null,
      });

      const refreshed = await fetch(endpoint, { cache: "no-store" });
      const data = await refreshed.json().catch(() => ({})) as RefundDetailsResponse;
      if (refreshed.ok && data.details) {
        setDetails(data.details);
        setCancellationRequired(Boolean(data.cancellationRequired));
      }
      onSubmitted?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Your GCash details could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className={styles.openButton}
        onClick={() => { setSuccess(""); setError(""); setOpen(true); }}
      >
        {details?.receiptUrl ? "View Refund Receipt" : details ? "View GCash Refund Details" : "GCash Refund Details"}
      </button>

      {open ? (
        <div
          className={styles.backdrop}
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) close();
          }}
        >
          <section
            className={styles.dialog}
            role="dialog"
            aria-modal="true"
            aria-labelledby="gcash-refund-title"
          >
            <header className={styles.header}>
              <div>
                <span className={styles.eyebrow}>
                  {type === "order" ? "ORDER" : "EVENT REGISTRATION"} · {reference}
                </span>
                <h2 id="gcash-refund-title">GCash Refund Details</h2>
                <p>
                  {type === "order" && cancellationRequired
                    ? "Provide the GCash account where LNR Cycle Center should send your refund. Your order will stay in Returns / Refunds until the transfer is completed."
                    : type === "event"
                      ? "Provide the GCash account where LNR Cycle Center should send your refund. Your event registration will stay in Refunds until the transfer is completed."
                      : "View the GCash account details saved for this refund."}
                </p>
              </div>
              <button
                type="button"
                className={styles.close}
                onClick={close}
                disabled={saving}
                aria-label="Close"
              >
                ×
              </button>
            </header>

            {loading ? <p className={styles.state}>Loading refund details…</p> : null}
            {error ? <p className={styles.error} role="alert">{error}</p> : null}

            {!loading ? (
              <>
                {details?.receiptUrl ? (
                  <div className={styles.completed}>
                    <span className={styles.status}>Refund receipt uploaded</span>
                    <p>
                      LNR Cycle Center has uploaded the transfer receipt. Your payment is now marked as refunded.
                    </p>
                    <div className={styles.receiptPreview}>
                      <a href={details.receiptUrl} target="_blank" rel="noreferrer">Open refund receipt</a>
                      <img src={details.receiptUrl} alt="Refund receipt from LNR Cycle Center" />
                    </div>
                    <div className={styles.actions}>
                      <button type="button" className={styles.secondaryButton} onClick={close}>Close</button>
                    </div>
                  </div>
                ) : details ? (
                  <div className={styles.submitted}>
                    <div className={styles.submittedHeading}>
                      <span className={styles.status}>Details submitted · locked</span>
                      <time dateTime={details.submittedAt}>{formatSubmittedAt(details.submittedAt)}</time>
                    </div>

                    <dl className={styles.readOnlyDetails}>
                      <div>
                        <dt>GCash account name</dt>
                        <dd>{details.gcashName}</dd>
                      </div>
                      <div>
                        <dt>GCash mobile number</dt>
                        <dd>{details.gcashNumber}</dd>
                      </div>
                    </dl>

                    {details.qrUrl ? (
                      <div className={styles.qrPreview}>
                        <span>Submitted GCash QR code</span>
                        <img src={details.qrUrl} alt="Submitted GCash QR code" />
                      </div>
                    ) : (
                      <p className={styles.noQr}>No QR code was included with your submission.</p>
                    )}

                    {success ? <p className={styles.success} role="status">{success}</p> : null}
                    <p className={styles.lockedNote}>
                      For security, GCash refund details can only be submitted once and cannot be edited here.
                      Please contact LNR Cycle Center through Messages if you entered something incorrectly.
                    </p>
                    <div className={styles.actions}>
                      <button type="button" className={styles.secondaryButton} onClick={close}>Close</button>
                    </div>
                  </div>
                ) : (
                  <form className={styles.form} onSubmit={saveDetails}>
                    <p className={styles.oneTimeNotice}>
                      <strong>Please double-check before submitting.</strong> For security, your GCash name,
                      mobile number and optional QR code can only be submitted once. They cannot be edited
                      after submission. Contact LNR through Messages if you need help.
                    </p>

                    {paymentContinuationHref ? (
                      <div className={styles.paymentContinuation}>
                        <div>
                          <strong>Haven&apos;t submitted your GCash payment yet?</strong>
                          <p>You can return to the payment step before completing this cancellation.</p>
                        </div>
                        <Link href={paymentContinuationHref} className={styles.continuePaymentButton}>
                          Continue GCash payment
                        </Link>
                      </div>
                    ) : null}

                    <label className={styles.field}>
                      <span>GCash account name <b>*</b></span>
                      <input
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        maxLength={120}
                        placeholder="Name registered to GCash"
                        required
                        disabled={saving}
                      />
                    </label>

                    <label className={styles.field}>
                      <span>GCash mobile number <b>*</b></span>
                      <input
                        type="tel"
                        inputMode="tel"
                        value={number}
                        onChange={(event) => setNumber(event.target.value)}
                        maxLength={24}
                        placeholder="09XXXXXXXXX or +639XXXXXXXXX"
                        required
                        disabled={saving}
                      />
                    </label>

                    <label className={styles.field}>
                      <span>GCash QR code <small>(optional)</small></span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(event) => setQrFile(event.target.files?.[0] ?? null)}
                        disabled={saving}
                      />
                      <small>PNG, JPG or WebP · up to 10 MB</small>
                    </label>

                    <p className={styles.note}>
                      {type === "order" && cancellationRequired
                        ? "Your order remains active while LNR verifies payment and processes the GCash transfer. It will move to Cancelled only after the refund is settled."
                        : "Your registration remains active while the GCash refund is being processed. It will move to Cancelled only after LNR uploads the transfer receipt."}
                    </p>

                    <div className={styles.actions}>
                      <button type="button" className={styles.secondaryButton} onClick={close} disabled={saving}>
                        Close
                      </button>
                      <button
                        type="submit"
                        className={styles.saveButton}
                        disabled={saving || !name.trim() || !number.trim()}
                      >
                        {saving ? "Submitting…" : "Submit Refund Request"}
                      </button>
                    </div>
                  </form>
                )}
              </>
            ) : null}
          </section>
        </div>
      ) : null}
    </>
  );
}
