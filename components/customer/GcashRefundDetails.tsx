"use client";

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

export default function CustomerGcashRefundDetails({
  type,
  resourceId,
  reference,
  autoOpen = false,
  onDismiss,
  onSubmitted,
}: {
  type: "order" | "event";
  resourceId: string;
  reference: string;
  autoOpen?: boolean;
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
        setName(next?.gcashName ?? "");
        setNumber(next?.gcashNumber ?? "");
      })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "GCash refund details could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, endpoint]);

  const close = () => { setOpen(false); onDismiss?.(); };
  const saveDetails = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true); setError(""); setSuccess("");
    try {
      const form = new FormData();
      form.set("gcashName", name.trim());
      form.set("gcashNumber", number.trim());
      if (qrFile) form.set("qrFile", qrFile);
      const response = await fetch(endpoint, { method: "POST", body: form });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Your GCash details could not be saved.");
      setQrFile(null);
      setSuccess(result.cancellationCompleted
        ? "Your order has been cancelled and moved to Refunds. LNR Cycle Center will process the GCash transfer."
        : "Your GCash refund details have been sent to LNR Cycle Center.");
      const refreshed = await fetch(endpoint, { cache: "no-store" });
      const data = await refreshed.json().catch(() => ({}));
      if (refreshed.ok) {
        const payload = data as RefundDetailsResponse;
        const next = payload.details;
        setCancellationRequired(Boolean(payload.cancellationRequired));
        setDetails(next); setName(next?.gcashName ?? ""); setNumber(next?.gcashNumber ?? "");
      }
      onSubmitted?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Your GCash details could not be saved.");
    } finally { setSaving(false); }
  };

  return (
    <>
      <button type="button" className={styles.openButton} onClick={() => { setSuccess(""); setError(""); setOpen(true); }}>
        {details?.receiptUrl ? "View Refund Receipt" : details ? "View GCash Refund Details" : "GCash Refund Details"}
      </button>
      {open ? (
        <div className={styles.backdrop} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) close(); }}>
          <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="gcash-refund-title">
            <header className={styles.header}>
              <div><span className={styles.eyebrow}>{type === "order" ? "ORDER" : "EVENT REGISTRATION"} {reference}</span><h2 id="gcash-refund-title">GCash Refund Details</h2><p>{type === "order" && cancellationRequired ? "Enter the GCash account where LNR Cycle Center should send your refund. Submitting these details will finalize your cancellation." : "Enter the GCash account where LNR Cycle Center should send your refund."}</p></div>
              <button type="button" className={styles.close} onClick={close} disabled={saving} aria-label="Close">×</button>
            </header>
            {loading ? <p className={styles.state}>Loading refund details…</p> : null}
            {error ? <p className={styles.error} role="alert">{error}</p> : null}
            {!loading ? (
              <>
                {details?.receiptUrl ? (
                  <div className={styles.completed}>
                    <span className={styles.status}>Refund receipt uploaded</span>
                    <p>LNR Cycle Center has uploaded your refund receipt. Your payment is now marked as refunded.</p>
                    <div className={styles.receiptPreview}><a href={details.receiptUrl} target="_blank" rel="noreferrer">Open refund receipt</a><img src={details.receiptUrl} alt="Refund receipt from LNR Cycle Center" /></div>
                  </div>
                ) : (
                  <form className={styles.form} onSubmit={saveDetails}>
                    {details ? <p className={styles.pending}>Your GCash details have been submitted. Your order is in Refunds while LNR processes the transfer. You can update these details until the refund receipt is uploaded.</p> : null}
                    <label className={styles.field}><span>GCash account name <b>*</b></span><input value={name} onChange={(event) => setName(event.target.value)} maxLength={120} placeholder="Name registered to GCash" required disabled={saving} /></label>
                    <label className={styles.field}><span>GCash mobile number <b>*</b></span><input type="tel" inputMode="tel" value={number} onChange={(event) => setNumber(event.target.value)} maxLength={24} placeholder="09XXXXXXXXX or +639XXXXXXXXX" required disabled={saving} /></label>
                    <label className={styles.field}><span>GCash QR code <small>(optional)</small></span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => setQrFile(event.target.files?.[0] ?? null)} disabled={saving} /><small>PNG, JPG or WebP · up to 10 MB</small></label>
                    {details?.qrUrl ? <div className={styles.qrPreview}><span>Currently saved GCash QR</span><img src={details.qrUrl} alt="Your saved GCash QR code" /></div> : null}
                    {success ? <p className={styles.success} role="status">{success}</p> : null}
                    <div className={styles.actions}><button type="button" className={styles.secondaryButton} onClick={close} disabled={saving}>Close</button><button type="submit" className={styles.saveButton} disabled={saving || !name.trim() || !number.trim()}>{saving ? "Submitting…" : details ? "Update GCash Details" : type === "order" && cancellationRequired ? "Submit Details & Cancel Order" : "Submit GCash Details"}</button></div>
                  </form>
                )}
                {details?.receiptUrl ? <div className={styles.actions}><button type="button" className={styles.secondaryButton} onClick={close}>Close</button></div> : null}
                {!details ? <p className={styles.note}>{type === "order" && cancellationRequired ? "Your order will remain active until you submit this form. After submission it will move to Refunds; it will return to Cancelled once LNR records the completed GCash transfer." : "Submitting these details lets the shop process the applicable GCash refund. A refund is not complete until LNR uploads the transfer receipt."}</p> : null}
              </>
            ) : null}
          </section>
        </div>
      ) : null}
    </>
  );
}
