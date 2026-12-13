"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { OrderItemRow, OrderRow } from "@/lib/data/types";
import { RETURN_BUCKET, RETURN_MIME_TYPES, type ReturnContext, type ReturnRecord } from "@/lib/returns/types";
import { returnFetch } from "@/lib/returns/client";
import { getBrowserClient } from "@/lib/supabase/client";
import { PRODUCT_PLACEHOLDER_SRC } from "../data";
import { canCancelCustomerReturnRequest } from "@/lib/account-orders";
import ReturnDetails, { returnDate } from "./ReturnDetails";
import styles from "./Returns.module.css";

type SelectedFile = { id: string; file: File; mime: string };


function ProductImage({ item }: { item: OrderItemRow }) {
  const image = item.product?.product_images?.find((entry) => entry.is_primary)?.url
    ?? item.product?.product_images?.[0]?.url
    ?? PRODUCT_PLACEHOLDER_SRC;
  return <img src={image} alt="" className={styles.productImage} />;
}

function MethodForm({
  request,
  onSaved,
  busy,
  setBusy,
  defaultPickup,
}: {
  request: ReturnRecord;
  onSaved: () => Promise<unknown>;
  busy: boolean;
  setBusy: (value: boolean) => void;
  defaultPickup: string;
}) {
  const [method, setMethod] = useState<"rider_pickup" | "store_dropoff" | "">(request.return_method ?? "");
  const [details, setDetails] = useState(request.pickup_details ?? defaultPickup);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !method) return;
    setBusy(true);
    setError(null);
    try {
      await returnFetch("/api/returns", { operation: "method", id: request.id, method, details });
      await onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save your return method.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className={styles.form}>
      <div className={styles.sectionHeading}>
        <div>
          <h3>Choose your return method</h3>
          <p>Your request is approved. Choose how you will return the item to LNR.</p>
        </div>
      </div>
      <label className={styles.choice}>
        <input type="radio" name="return-method" checked={method === "rider_pickup"} onChange={() => setMethod("rider_pickup")} disabled={busy} required />
        <span>
          <strong>Rider pickup</strong>
          <small>The shop will contact you to confirm the schedule, availability, and any pickup charges. A rider is not booked automatically.</small>
        </span>
      </label>
      <label className={styles.choice}>
        <input type="radio" name="return-method" checked={method === "store_dropoff"} onChange={() => setMethod("store_dropoff")} disabled={busy} required />
        <span>
          <strong>Drop off at the store</strong>
          <small>LNR Cycle Center, Karangahan Boulevard, Tabaco City, Albay. Contact the shop before visiting to confirm the drop-off time.</small>
        </span>
      </label>
      {method === "rider_pickup" ? (
        <label className={styles.fieldLabel}>
          Pickup address and contact number
          <textarea value={details} onChange={(event) => setDetails(event.target.value)} minLength={10} maxLength={1000} required disabled={busy} rows={3} />
        </label>
      ) : null}
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      <button className={styles.primary} disabled={busy || !method}>{busy ? "Saving…" : "Confirm return method"}</button>
    </form>
  );
}

export function ReturnItemDialog({
  order,
  item,
  onClose,
}: {
  order: OrderRow;
  item: OrderItemRow;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [context, setContext] = useState<ReturnContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [files, setFiles] = useState<SelectedFile[]>([]);
  const [progress, setProgress] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [windowNow, setWindowNow] = useState(() => Date.now());
  const requestId = useRef<string | null>(null);

  async function load() {
    const result = await returnFetch<ReturnContext>("/api/returns?item=" + encodeURIComponent(item.id));
    setContext(result);
    window.dispatchEvent(new Event("lnr:returns-updated"));
    return result;
  }

  useEffect(() => {
    const timer = window.setInterval(() => setWindowNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const controller = new AbortController();
    returnFetch<ReturnContext>("/api/returns?item=" + encodeURIComponent(item.id), undefined, controller.signal)
      .then(setContext)
      .catch((cause) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load your return options.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
      document.body.style.overflow = previousOverflow;
    };
  }, [item.id]);

  function selectFiles(list: FileList | null) {
    if (!list) return;
    setError(null);
    if (files.length + list.length > 3) {
      setError("Attach no more than three evidence files.");
      return;
    }
    const mimeByExtension: Record<string, string> = {
      jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
      mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime",
    };
    const selected: SelectedFile[] = [];
    for (const file of Array.from(list)) {
      const mime = file.type || mimeByExtension[file.name.split(".").pop()?.toLowerCase() ?? ""] || "";
      if (!(RETURN_MIME_TYPES as readonly string[]).includes(mime)
        || file.size < 1
        || file.size > (mime.startsWith("image/") ? 5 : 20) * 1024 * 1024) {
        setError("Use JPG, PNG, or WebP photos up to 5 MB, or MP4, WebM, or MOV videos up to 20 MB.");
        return;
      }
      selected.push({ id: crypto.randomUUID(), file, mime });
    }
    setFiles((current) => [...current, ...selected]);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (!files.length) throw new Error("Attach at least one photo or video.");
      requestId.current ??= crypto.randomUUID();
      const assets: string[] = [];
      for (let index = 0; index < files.length; index++) {
        const selected = files[index];
        setProgress("Uploading evidence " + (index + 1) + " of " + files.length + "…");
        const upload = await returnFetch<{ id: string; path: string; token?: string; exists: boolean }>(
          "/api/returns/upload",
          { item: item.id, id: selected.id, name: selected.file.name, mime: selected.mime, size: selected.file.size },
        );
        if (!upload.exists) {
          if (!upload.token) throw new Error("Could not prepare the upload.");
          const uploaded = await getBrowserClient().storage.from(RETURN_BUCKET).uploadToSignedUrl(
            upload.path,
            upload.token,
            selected.file,
            { contentType: selected.mime, cacheControl: "0", upsert: false },
          );
          if (uploaded.error) throw new Error("An evidence upload failed. Keep this window open and try again.");
        }
        assets.push(upload.id);
      }
      setProgress("Submitting your request…");
      await returnFetch("/api/returns", { operation: "submit", id: requestId.current, item: item.id, reason, assets });
      await load();
      setFiles([]);
      setReason("");
      requestId.current = null;
      setNotice("Your return/refund request has been submitted to LNR for review.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not submit your request.");
    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  async function cancelRequest() {
    const latest = context?.requests[0];
    if (!latest || !canCancelCustomerReturnRequest(latest.status, returnWindowOpenNow) || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    setProgress("Cancelling your request…");
    try {
      await returnFetch("/api/returns", { operation: "cancel", id: latest.id });
      await load();
      setConfirmCancel(false);
      setNotice("Your return/refund request has been cancelled. Product ratings are available again for this order.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your request could not be cancelled.");
    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  async function refreshStatus() {
    setLoading(true);
    setError(null);
    try {
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not refresh the request.");
    } finally {
      setLoading(false);
    }
  }

  const latest = context?.requests[0];
  const latestWithAmounts: ReturnRecord | null = latest ? {
    ...latest,
    order: {
      ...latest.order,
      order_number: latest.order?.order_number ?? order.order_number,
      customer_name: latest.order?.customer_name ?? order.customer_name,
      customer_phone: latest.order?.customer_phone ?? order.customer_phone,
      shipping_address: latest.order?.shipping_address ?? order.shipping_address,
      completed_at: latest.order?.completed_at ?? order.completed_at ?? null,
      custom_build_id: latest.order?.custom_build_id ?? order.custom_build_id ?? null,
      subtotal: Number(order.subtotal),
      discount: Number(order.discount),
      order_items: order.custom_build_id
        ? (order.order_items ?? []).map((part) => ({ product_name: part.product_name, quantity: part.quantity }))
        : latest.order?.order_items,
    },
    item: {
      product_name: item.product_name,
      quantity: item.quantity,
      line_total: Number(item.line_total),
      size: item.size,
      color: item.color,
    },
  } : null;
  const completedTimestamp = context?.completed_at ? Date.parse(context.completed_at) : Number.NaN;
  const deadlineTimestamp = context?.deadline ? Date.parse(context.deadline) : Number.NaN;
  const returnWindowOpenNow = Boolean(
    context?.eligible === true &&
    context.order_status === "completed" &&
    Number.isFinite(completedTimestamp) &&
    Number.isFinite(deadlineTimestamp) &&
    windowNow >= completedTimestamp &&
    windowNow < deadlineTimestamp
  );
  const canCancel = Boolean(latest && canCancelCustomerReturnRequest(latest.status, returnWindowOpenNow));
  const canSubmit = Boolean(context?.eligible && (!latest || latest.status === "rejected" || latest.status === "cancelled"));
  const productName = order.custom_build_id ? "Custom bike build" : item.product_name;
  const delivered = context?.completed_at ? returnDate(context.completed_at) : null;
  const deadline = context?.deadline ? returnDate(context.deadline) : null;

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={"return-title-" + item.id}
      onCancel={(event) => { if (busy) event.preventDefault(); }}
      onClose={onClose}
    >
      <header className={styles.header}>
        <div className={styles.headerCopy}>
          <p className={styles.eyebrow}>RETURN / REFUND REQUEST · {order.order_number}</p>
          <h2 id={"return-title-" + item.id}>{productName}</h2>
          <p className={styles.headerSubtitle}>Review your request, follow its progress, or manage your next step.</p>
        </div>
        <button type="button" className={styles.close} disabled={busy} aria-label="Close return details" onClick={() => dialog.current?.close()}>×</button>
      </header>

      <div className={styles.body}>
        <section className={styles.summaryCard}>
          <ProductImage item={item} />
          <div className={styles.summaryCopy}>
            <strong>{productName}</strong>
            {order.custom_build_id ? (
              <span>Whole build · all components included</span>
            ) : (
              <span>Quantity: {item.quantity}{[item.size, item.color].filter(Boolean).length ? " · " + [item.size, item.color].filter(Boolean).join(" · ") : ""}</span>
            )}
            <span>Order placed {returnDate(order.created_at)}</span>
          </div>
        </section>

        {order.custom_build_id ? (
          <section className={styles.buildInfo}>
            <strong>This request covers the complete custom bike</strong>
            <ul>{order.order_items?.map((part) => <li key={part.id}>{part.product_name} × {part.quantity}</li>)}</ul>
          </section>
        ) : null}

        {loading ? <div className={styles.loadingPanel} role="status">Loading your return/refund details…</div> : null}

        {context ? (
          <>
            <section className={styles.deadlineCard}>
              <div>
                <strong>72-hour return window</strong>
                <p>{context.rating_submitted
                  ? "You have already submitted a rating for this purchase. Its return/refund option is now closed."
                  : context.eligible
                    ? "Your online return/refund request can still be submitted."
                    : context.completed_at
                      ? "The online request window has ended. Contact LNR for assistance."
                      : context.order_status === "completed"
                        ? "The delivery date has not been recorded. Contact LNR to verify it."
                        : "Return/refund requests become available after delivery."}</p>
              </div>
              <span className={styles.windowBadge + " " + (context.eligible ? styles.windowOpen : styles.windowClosed)}>
                {context.rating_submitted ? "Closed after rating" : context.eligible ? "Window open" : "Window closed"}
              </span>
              {delivered ? <small>Delivered: {delivered} · Deadline: {deadline}</small> : null}
            </section>

            {latest ? (
              <section className={styles.requestSection}>
                <div className={styles.sectionHeading}>
                  <div>
                    <h3>Your latest request</h3>
                    <p>Request history and the shop’s latest response are shown below.</p>
                  </div>
                </div>
                <ReturnDetails request={latestWithAmounts ?? latest} />

                {latest.status === "approved" ? (
                  <MethodForm
                    key={latest.id + latest.updated_at}
                    request={latest}
                    defaultPickup={[order.shipping_address, order.customer_phone].filter(Boolean).join(" · ")}
                    onSaved={load}
                    busy={busy}
                    setBusy={setBusy}
                  />
                ) : null}

                {latest.status === "return_selected" ? (
                  <div className={styles.nextStepPanel}>
                    <strong>Return method confirmed</strong>
                    <p>The shop will coordinate the return with you. Refund processing follows after the item is received and inspected.</p>
                    <span>Next step: wait for LNR to coordinate the return.</span>
                  </div>
                ) : null}

                {latest.status === "received" ? (
                  <div className={styles.nextStepPanel}>
                    <strong>Item received by LNR</strong>
                    <p>The shop can now inspect the returned item and record the refund once it has been completed.</p>
                  </div>
                ) : null}

                {latest.status === "refunded" ? (
                  <div className={styles.successPanel}>
                    <strong>Refund recorded</strong>
                    <p>LNR has marked the refund as completed. Keep this request for your records.</p>
                  </div>
                ) : null}

                {canCancel ? (
                  <div className={styles.cancelPanel}>
                    {!confirmCancel ? (
                      <>
                        <div>
                          <strong>Changed your mind?</strong>
                          <p>You can cancel only while this request is awaiting admin review and the original 72-hour return window is still open. This does not cancel your original order.</p>
                        </div>
                        <button type="button" className={styles.cancelRequestButton} disabled={busy} onClick={() => setConfirmCancel(true)}>Cancel request</button>
                      </>
                    ) : (
                      <div className={styles.cancelConfirm}>
                        <strong>Cancel this return/refund request?</strong>
                        <p>Cancellation is available only while this request is Pending and within the first 72 hours after delivery. LNR will stop processing it, and product ratings for this order will become available again.</p>
                        <div className={styles.cancelActions}>
                          <button type="button" className={styles.secondary} disabled={busy} onClick={() => setConfirmCancel(false)}>Keep request</button>
                          <button type="button" className={styles.cancelRequestButton} disabled={busy} onClick={() => void cancelRequest()}>{busy ? progress || "Cancelling…" : "Yes, cancel request"}</button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
              </section>
            ) : null}

            {canSubmit ? (
              <section className={styles.submitSection}>
                <div className={styles.sectionHeading}>
                  <div>
                    <h3>{latest ? "Submit a new request" : "Start a return/refund request"}</h3>
                    <p>{latest?.status === "rejected"
                      ? "The previous request was rejected. You may submit a new request while the return window remains open."
                      : latest?.status === "cancelled"
                        ? "Your previous request was cancelled. You may submit a new request while the return window remains open."
                        : "Explain the issue and attach evidence so the shop can review it."}</p>
                  </div>
                </div>

                <form className={styles.form} onSubmit={submit}>
                  <label className={styles.fieldLabel}>
                    Reason for return/refund
                    <textarea value={reason} onChange={(event) => setReason(event.target.value)} minLength={10} maxLength={2000} required disabled={busy} rows={4} placeholder="Describe the product issue and what happened." />
                  </label>
                  <label className={styles.fieldLabel}>
                    Photos or videos
                    <input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime,.mov" multiple disabled={busy || files.length >= 3} onChange={(event) => { selectFiles(event.target.files); event.target.value = ""; }} />
                  </label>
                  <p className={styles.helperText}>Attach 1–3 files. Photos: up to 5 MB each. Videos: up to 20 MB each. Evidence is private to you and authorized shop administrators.</p>
                  {files.length ? (
                    <ul className={styles.files}>
                      {files.map((file) => (
                        <li key={file.id}>
                          <span>{file.file.name} · {(file.file.size / 1024 / 1024).toFixed(1)} MB</span>
                          <button type="button" disabled={busy} aria-label={"Remove " + file.file.name} onClick={() => setFiles((current) => current.filter((entry) => entry.id !== file.id))}>×</button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className={styles.uploadHint}>＋ Add clear photos or a short video showing the issue</div>
                  )}
                  <p className={styles.helperText}>{order.custom_build_id
                    ? "This request covers the complete custom bike and all components in the order."
                    : "This request covers this product and its listed quantity."} Submission does not automatically approve a return or release a refund.</p>
                  <button type="submit" className={styles.primary} disabled={busy || !files.length}>{busy ? progress || "Submitting…" : "Submit for admin review"}</button>
                </form>
              </section>
            ) : null}
          </>
        ) : null}

        {notice ? <p className={styles.successPanel} role="status">{notice}</p> : null}
        {error ? <p className={styles.error} role="alert">{error}</p> : null}
        {!loading ? <div className={styles.footerActions}><button type="button" className={styles.secondary} disabled={busy} onClick={() => void refreshStatus()}>Refresh status</button></div> : null}
      </div>
    </dialog>
  );
}

export default function ReturnOrderItem({ item }: { order: OrderRow; item: OrderItemRow }) {
  return (
    <div className={styles.itemButton + " " + styles.itemSummary}>
      <ProductImage item={item} />
      <span>
        <strong>{item.product_name}</strong>
        <span>Quantity: {item.quantity}</span>
        <span>{[item.size, item.color].filter((value) => value && !["One Size", "Default", "Standard"].includes(value)).join(" · ")}</span>
      </span>
    </div>
  );
}
