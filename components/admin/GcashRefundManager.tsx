"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import styles from "./GcashRefundManager.module.css";

type RefundDetails = {
  gcashName: string; gcashNumber: string; qrUrl: string | null; receiptUrl: string | null;
  submittedAt: string; receiptUploadedAt: string | null;
};
type RefundResponse = { customerName: string; paymentStatus: string; details: RefundDetails | null };

export default function GcashRefundManager({ type, resourceId, reference }: {
  type: "order" | "event"; resourceId: string; reference: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<RefundResponse | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const endpoint = type === "order"
    ? `/api/admin/orders/${encodeURIComponent(resourceId)}/gcash-refund`
    : `/api/admin/events/${encodeURIComponent(resourceId)}/gcash-refund`;

  const load = async () => {
    setLoading(true); setError("");
    try {
      const response = await fetch(endpoint, { cache: "no-store" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Refund details could not be loaded.");
      setData(result as RefundResponse);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Refund details could not be loaded.");
    } finally { setLoading(false); }
  };
  const show = () => { setOpen(true); setFile(null); void load(); };
  const uploadReceipt = async () => {
    if (!file || saving) return;
    setSaving(true); setError("");
    try {
      const form = new FormData(); form.set("file", file);
      const response = await fetch(endpoint, { method: "POST", body: form });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Refund receipt could not be uploaded.");
      setFile(null); await load(); router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Refund receipt could not be uploaded.");
    } finally { setSaving(false); }
  };
  return (
    <>
      <button type="button" className={styles.openButton} onClick={show}>GCash Refund</button>
      {open ? <div className={styles.backdrop} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setOpen(false); }}>
        <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="refund-manager-title">
          <header className={styles.header}><div><span className={styles.eyebrow}>CANCELLED GCash {type === "order" ? "ORDER" : "REGISTRATION"} · {reference}</span><h2 id="refund-manager-title">GCash Refund</h2><p>Customer refund destination and receipt.</p></div><button type="button" className={styles.close} onClick={() => setOpen(false)} disabled={saving} aria-label="Close">×</button></header>
          {loading ? <p className={styles.state}>Loading customer refund details…</p> : null}
          {error ? <p className={styles.error} role="alert">{error}</p> : null}
          {data && !loading ? <>
            <div className={styles.summary}><div><span>Customer</span><strong>{data.customerName}</strong></div><div><span>Payment status</span><strong className={data.paymentStatus === "refunded" ? styles.refunded : styles.awaiting}>{data.paymentStatus === "refunded" ? "Refunded" : "Paid · Awaiting refund"}</strong></div></div>
            {!data.details ? <div className={styles.empty}><strong>Waiting for customer details</strong><p>The customer has cancelled this paid GCash transaction but has not submitted a refund name and number yet.</p></div> : <>
              <div className={styles.details}><div><span>GCash account name</span><strong>{data.details.gcashName}</strong></div><div><span>GCash mobile number</span><strong>{data.details.gcashNumber}</strong></div></div>
              {data.details.qrUrl ? <div className={styles.imageBlock}><span>Customer GCash QR code</span><img src={data.details.qrUrl} alt="Customer GCash QR code" /></div> : <p className={styles.noQr}>No QR code supplied. Use the GCash number above.</p>}
              {data.details.receiptUrl ? <div className={styles.receipt}><span className={styles.receiptStatus}>Refund receipt uploaded · Payment marked refunded</span><a href={data.details.receiptUrl} target="_blank" rel="noreferrer">Open receipt</a><img src={data.details.receiptUrl} alt="Uploaded GCash refund receipt" /></div> : <div className={styles.upload}><strong>Upload sent refund receipt</strong><p>After transferring the refund to the customer, attach the screenshot of the successful GCash transfer. This will mark the order/registration as Refunded and show the receipt to the customer.</p><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => setFile(event.target.files?.[0] ?? null)} disabled={saving} /><small>PNG, JPG or WebP · up to 10 MB</small><button type="button" className={styles.uploadButton} onClick={() => void uploadReceipt()} disabled={!file || saving}>{saving ? "Uploading…" : "Upload refund receipt"}</button></div>}
            </>}
          </> : null}
          <div className={styles.footer}><button type="button" className={styles.closeButton} onClick={() => setOpen(false)} disabled={saving}>Close</button></div>
        </section>
      </div> : null}
    </>
  );
}
